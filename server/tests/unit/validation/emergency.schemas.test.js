import { describe, expect, it } from 'vitest';
import {
  cancelEmergencySchema,
  emergencyCreateSchema,
  isServiceAreaIssue,
  publicIdParamSchema,
  selectAmbulanceSchema,
} from '../../../src/validators/emergency.schemas.js';

// A valid request from Jaipur (Malviya Nagar).
const validBody = () => ({
  patientName: 'Asha Sharma',
  phone: '+919812345678',
  category: 'CARDIAC',
  patientCount: 1,
  pickup: { lat: 26.8549, lng: 75.8243, source: 'GPS' },
});

const DELHI = { lat: 28.6139, lng: 77.209 };

const issuePaths = (result) => result.error.issues.map((issue) => issue.path.join('.'));

function expectInvalid(body, path) {
  const result = emergencyCreateSchema.safeParse(body);
  expect(result.success).toBe(false);
  expect(issuePaths(result)).toContain(path);
}

const withPickup = (pickup) => ({ ...validBody(), pickup: { ...validBody().pickup, ...pickup } });

describe('emergencyCreateSchema', () => {
  it('accepts a valid Jaipur request and normalises it', () => {
    const result = emergencyCreateSchema.safeParse({
      ...validBody(),
      patientName: '  Asha Sharma  ',
      phone: ' 98123 45678 ',
      pickup: { lat: 26.8549, lng: 75.8243, source: 'MANUAL' },
    });
    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      patientName: 'Asha Sharma',
      phone: '+919812345678',
      category: 'CARDIAC',
      patientCount: 1,
      additionalInfo: '',
      pickup: { lat: 26.8549, lng: 75.8243, address: '', source: 'MANUAL' },
    });
  });

  it('trims additionalInfo and address', () => {
    const result = emergencyCreateSchema.safeParse({
      ...withPickup({ address: '  12 Tonk Road  ' }),
      additionalInfo: '  Conscious, chest pain  ',
    });
    expect(result.success).toBe(true);
    expect(result.data.additionalInfo).toBe('Conscious, chest pain');
    expect(result.data.pickup.address).toBe('12 Tonk Road');
  });

  it.each(['+919812345678', '9812345678', '+91 98123-45678', '09812345678'])('normalises phone %s to E.164', (phone) => {
    const result = emergencyCreateSchema.safeParse({ ...validBody(), phone });
    expect(result.success).toBe(true);
    expect(result.data.phone).toBe('+919812345678');
  });

  it.each(['12345', '+15551234567', '5812345678', '', '+91981234567'])('rejects phone %j', (phone) => {
    expectInvalid({ ...validBody(), phone }, 'phone');
  });

  it('rejects names that are too short or too long', () => {
    expectInvalid({ ...validBody(), patientName: 'A' }, 'patientName');
    expectInvalid({ ...validBody(), patientName: '  A  ' }, 'patientName');
    expectInvalid({ ...validBody(), patientName: 'A'.repeat(81) }, 'patientName');
  });

  it('rejects names with control characters', () => {
    expectInvalid({ ...validBody(), patientName: 'Asha\u0000Sharma' }, 'patientName');
    expectInvalid({ ...validBody(), patientName: 'Asha\nSharma' }, 'patientName');
    expectInvalid({ ...validBody(), patientName: 'Asha\u0007' }, 'patientName');
  });

  it('rejects an unknown category', () => {
    expectInvalid({ ...validBody(), category: 'HEADACHE' }, 'category');
  });

  it.each([0, 11, 2.5, '2', null])('rejects patientCount %j', (patientCount) => {
    expectInvalid({ ...validBody(), patientCount }, 'patientCount');
  });

  it('rejects a missing pickup', () => {
    const { pickup: _omit, ...body } = validBody();
    expectInvalid(body, 'pickup');
  });

  it('rejects out-of-range and non-numeric coordinates', () => {
    expectInvalid(withPickup({ lat: 91 }), 'pickup.lat');
    expectInvalid(withPickup({ lng: -181 }), 'pickup.lng');
    expectInvalid(withPickup({ lng: '75.7' }), 'pickup.lng');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, null, 'NaN'])('rejects NaN-like latitude %j', (lat) => {
    expectInvalid(withPickup({ lat }), 'pickup.lat');
  });

  it('rejects an unknown pickup source', () => {
    expectInvalid(withPickup({ source: 'SATELLITE' }), 'pickup.source');
  });

  it('rejects an address over 200 characters and additionalInfo over 500', () => {
    expectInvalid(withPickup({ address: 'x'.repeat(201) }), 'pickup.address');
    expectInvalid({ ...validBody(), additionalInfo: 'x'.repeat(501) }, 'additionalInfo');
    expect(emergencyCreateSchema.safeParse(withPickup({ address: 'x'.repeat(200) })).success).toBe(true);
  });

  it('rejects objects and arrays where text is expected', () => {
    expectInvalid({ ...validBody(), patientName: { $gt: '' } }, 'patientName');
    expectInvalid({ ...validBody(), phone: { $gt: '' } }, 'phone');
    expectInvalid({ ...validBody(), category: { $ne: null } }, 'category');
    expectInvalid({ ...validBody(), additionalInfo: ['a'] }, 'additionalInfo');
    expectInvalid(withPickup({ address: { $gt: '' } }), 'pickup.address');
  });

  it.each([undefined, null, [], 'text', 42])('rejects a non-object body %j on the root path', (body) => {
    expectInvalid(body, '');
  });

  it('strips unknown keys such as status, ambulance and publicId', () => {
    const result = emergencyCreateSchema.safeParse({
      ...validBody(),
      status: 'COMPLETED',
      ambulance: '507f1f77bcf86cd799439011',
      publicId: 'JVP-ABCDEF',
      pickup: { ...validBody().pickup, extra: true },
    });
    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty('status');
    expect(result.data).not.toHaveProperty('ambulance');
    expect(result.data).not.toHaveProperty('publicId');
    expect(result.data.pickup).not.toHaveProperty('extra');
  });

  it('marks a Delhi pickup with the service-area issue on path "pickup"', () => {
    const result = emergencyCreateSchema.safeParse(withPickup(DELHI));
    expect(result.success).toBe(false);
    expect(result.error.issues).toHaveLength(1);
    const [issue] = result.error.issues;
    expect(isServiceAreaIssue(issue)).toBe(true);
    expect(issue.path).toEqual(['pickup']);
  });

  it('reports the service-area issue alongside other field issues', () => {
    const result = emergencyCreateSchema.safeParse({ ...withPickup(DELHI), phone: '12345' });
    expect(result.success).toBe(false);
    expect(issuePaths(result).sort()).toEqual(['phone', 'pickup']);
    expect(result.error.issues.filter(isServiceAreaIssue)).toHaveLength(1);
  });

  it('does not add a service-area issue for invalid coordinates', () => {
    const result = emergencyCreateSchema.safeParse(withPickup({ lat: 91 }));
    expect(result.error.issues.some(isServiceAreaIssue)).toBe(false);
  });
});

describe('selectAmbulanceSchema', () => {
  it('accepts a 24-character hex id', () => {
    expect(selectAmbulanceSchema.safeParse({ ambulanceId: '507f1f77bcf86cd799439011' }).success).toBe(true);
  });

  it.each([undefined, '507f1f77bcf86cd79943901', '507f1f77bcf86cd79943901z', { $gt: '' }, 12])(
    'rejects ambulanceId %j',
    (ambulanceId) => {
      const result = selectAmbulanceSchema.safeParse({ ambulanceId });
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain('ambulanceId');
    },
  );
});

describe('cancelEmergencySchema', () => {
  it('allows a missing, null or empty body and defaults reason to ""', () => {
    for (const body of [undefined, null, {}]) {
      const result = cancelEmergencySchema.safeParse(body);
      expect(result.success).toBe(true);
      expect(result.data).toEqual({ reason: '' });
    }
  });

  it('trims the reason', () => {
    expect(cancelEmergencySchema.parse({ reason: '  Arranged a private car  ' })).toEqual({ reason: 'Arranged a private car' });
  });

  it('rejects a reason over 300 characters or a non-string reason', () => {
    expect(cancelEmergencySchema.safeParse({ reason: 'x'.repeat(301) }).success).toBe(false);
    expect(cancelEmergencySchema.safeParse({ reason: { $gt: '' } }).success).toBe(false);
    expect(cancelEmergencySchema.safeParse('text').success).toBe(false);
  });
});

describe('publicIdParamSchema', () => {
  it('accepts a valid JVP- id', () => {
    expect(publicIdParamSchema.safeParse({ publicId: 'JVP-7K3QX9' }).success).toBe(true);
  });

  it.each(['abc', 'JVP-7K3QX', 'JVP-7K3QX0', 'jvp-7k3qx9', 'JVP-7K3QX9X'])('rejects %j', (publicId) => {
    expect(publicIdParamSchema.safeParse({ publicId }).success).toBe(false);
  });
});
