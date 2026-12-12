import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { validate } from '../../../src/middleware/validate.js';
import { ApiError } from '../../../src/utils/ApiError.js';
import { emergencyCreateSchema, publicIdParamSchema } from '../../../src/validators/emergency.schemas.js';

const validBody = () => ({
  patientName: '  Asha Sharma ',
  phone: '98123 45678',
  category: 'CARDIAC',
  patientCount: 1,
  pickup: { lat: 26.9124, lng: 75.7873, source: 'GPS' },
  status: 'COMPLETED',
});
const DELHI = { lat: 28.6139, lng: 77.209 };

/** Runs a middleware with fake req/res/next and returns { req, next, error }. */
async function run(middleware, req) {
  const next = vi.fn();
  await middleware(req, {}, next);
  expect(next).toHaveBeenCalledTimes(1);
  return { req, next, error: next.mock.calls[0][0] };
}

const fields = (error) => error.details.map((d) => d.field);

describe('validate()', () => {
  it('replaces req.body with the parsed body and sets req.validated', async () => {
    const query = Object.freeze({ page: '1' });
    const req = { body: validBody(), params: { publicId: 'JVP-7K3QX9' }, query };
    const { error } = await run(
      validate({ body: emergencyCreateSchema, params: publicIdParamSchema, query: z.object({ page: z.string() }) }),
      req,
    );

    expect(error).toBeUndefined();
    expect(req.body).toEqual({
      patientName: 'Asha Sharma',
      phone: '+919812345678',
      category: 'CARDIAC',
      patientCount: 1,
      additionalInfo: '',
      pickup: { lat: 26.9124, lng: 75.7873, address: '', source: 'GPS' },
    });
    expect(req.validated).toEqual({ body: req.body, params: { publicId: 'JVP-7K3QX9' }, query: { page: '1' } });
    expect(req.query).toBe(query); // never reassigned
  });

  it('only validates the parts it was given', async () => {
    const body = { anything: true };
    const req = { body, params: { publicId: 'JVP-7K3QX9' }, query: {} };
    const { error } = await run(validate({ params: publicIdParamSchema }), req);
    expect(error).toBeUndefined();
    expect(req.body).toBe(body);
    expect(req.validated).toEqual({ params: { publicId: 'JVP-7K3QX9' } });
  });

  it('passes a 400 VALIDATION_ERROR with dotted field paths for every issue', async () => {
    const req = {
      body: { ...validBody(), phone: '12345', pickup: { lat: 91, lng: '75.7', source: 'GPS' } },
      params: { publicId: 'abc' },
      query: { page: 5 },
    };
    const { error } = await run(
      validate({ body: emergencyCreateSchema, params: publicIdParamSchema, query: z.object({ page: z.string() }) }),
      req,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Some fields are invalid' });
    expect(fields(error)).toEqual(expect.arrayContaining(['phone', 'pickup.lat', 'pickup.lng', 'params.publicId', 'query.page']));
    for (const detail of error.details) expect(typeof detail.message).toBe('string');
    expect(req.validated).toBeUndefined();
  });

  it('uses "body" for an issue on the whole body and prefixes whole params/query issues', async () => {
    const { error } = await run(validate({ body: emergencyCreateSchema }), { body: undefined, params: {}, query: {} });
    expect(error).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(fields(error)).toEqual(['body']);

    const { error: partError } = await run(validate({ params: publicIdParamSchema, query: z.object({}) }), {
      params: null,
      query: 'x',
    });
    expect(fields(partError)).toEqual(['params', 'query']);
  });

  it('gives 422 OUT_OF_SERVICE_AREA when the only problem is a pickup outside Jaipur', async () => {
    const { error } = await run(validate({ body: emergencyCreateSchema }), {
      body: { ...validBody(), pickup: { ...DELHI, source: 'GPS' } },
    });
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      statusCode: 422,
      code: 'OUT_OF_SERVICE_AREA',
      message: 'JeevanPath currently serves only Jaipur. For emergencies elsewhere, call 112.',
    });
    expect(fields(error)).toEqual(['pickup']);
  });

  it('gives 400 VALIDATION_ERROR listing both a Delhi pickup and a bad phone', async () => {
    const { error } = await run(validate({ body: emergencyCreateSchema }), {
      body: { ...validBody(), phone: '12345', pickup: { ...DELHI, source: 'GPS' } },
    });
    expect(error).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(fields(error).sort()).toEqual(['phone', 'pickup']);
  });

  it('works with asynchronous schemas', async () => {
    const asyncSchema = z.object({ name: z.string().refine(async (value) => value === 'ok', { error: 'must be ok' }) });

    const good = await run(validate({ body: asyncSchema }), { body: { name: 'ok' } });
    expect(good.error).toBeUndefined();
    expect(good.req.body).toEqual({ name: 'ok' });

    const bad = await run(validate({ body: asyncSchema }), { body: { name: 'no' } });
    expect(bad.error).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR', details: [{ field: 'name', message: 'must be ok' }] });
  });

  it('formats a ZodError thrown inside a schema instead of letting it escape', async () => {
    const throwing = z.object({
      code: z.string().transform(() => {
        throw new z.ZodError([{ code: 'custom', path: ['code'], message: 'boom', input: 'x' }]);
      }),
    });
    const { error } = await run(validate({ body: throwing }), { body: { code: 'x' } });
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(fields(error)).toContain('code');
  });

  it('passes unexpected non-Zod errors through to next', async () => {
    const failure = new Error('database down');
    const throwing = z.string().transform(() => { throw failure; });
    const { error } = await run(validate({ body: throwing }), { body: 'x' });
    expect(error).toBe(failure);
  });
});
