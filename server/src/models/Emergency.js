import mongoose, { Schema } from 'mongoose';
import {
  BED_TYPES,
  DISPATCH_OUTCOME,
  ETA_TARGET,
  HOSPITAL_ASSIGNMENT_STATUS,
  LIMITS,
  PHONE_E164_INDIA,
  PICKUP_SOURCE,
  ROUTING_METHOD,
} from '../config/constants.js';
import { CATEGORY_KEYS } from '../config/emergencyCategories.js';
import { EMERGENCY_STATUS, EMERGENCY_STATUS_VALUES } from '../config/emergencyStatus.js';
import { PUBLIC_ID_PATTERN } from '../utils/publicId.js';
import { pointSchema } from './shared/pointSchema.js';

const { ObjectId } = Schema.Types;

// Database-level rules are a second line of defence. HTTP request validation: CZ-3 (middleware/validate.js).

const pickupSchema = new Schema(
  {
    location: { type: pointSchema, required: true },
    address: { type: String, trim: true, maxlength: LIMITS.ADDRESS_MAX, default: '' },
    source: { type: String, enum: Object.values(PICKUP_SOURCE), required: true },
  },
  { _id: false },
);

// The single ambulance request that is currently waiting for a driver's answer.
const currentRequestSchema = new Schema(
  {
    attemptId: { type: ObjectId, required: true },
    ambulance: { type: ObjectId, ref: 'Ambulance', required: true },
    driver: { type: ObjectId, ref: 'User', required: true },
    round: { type: Number, required: true, min: 1 },
    rank: { type: Number, min: 1, default: null },
    etaSeconds: { type: Number, min: 0, default: null },
    requestedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true }, // requestedAt + DRIVER_RESPONSE_SECONDS; checked on accept
  },
  { _id: false },
);

// A finished request (accepted, declined, expired or cancelled), kept as history.
const dispatchAttemptSchema = new Schema(
  {
    attemptId: { type: ObjectId, required: true },
    ambulance: { type: ObjectId, ref: 'Ambulance', required: true },
    driver: { type: ObjectId, ref: 'User', required: true },
    round: { type: Number, required: true, min: 1 },
    rank: { type: Number, min: 1, default: null },
    etaSeconds: { type: Number, min: 0, default: null },
    requestedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    respondedAt: { type: Date, required: true },
    outcome: { type: String, enum: Object.values(DISPATCH_OUTCOME), required: true },
  },
  { _id: false },
);

const etaSchema = new Schema(
  {
    seconds: { type: Number, min: 0, required: true },
    method: { type: String, enum: [ROUTING_METHOD.OSRM, ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE], required: true },
    target: { type: String, enum: Object.values(ETA_TARGET), required: true },
    computedAt: { type: Date, required: true },
  },
  { _id: false },
);

const hospitalRecommendationsSchema = new Schema(
  {
    generatedAt: { type: Date, required: true },
    items: [
      new Schema(
        {
          hospital: { type: ObjectId, ref: 'Hospital', required: true },
          rank: { type: Number, min: 1, required: true },
        },
        { _id: false },
      ),
    ],
  },
  { _id: false },
);

const hospitalAssignmentSchema = new Schema(
  {
    hospital: { type: ObjectId, ref: 'Hospital', required: true },
    bedType: { type: String, enum: Object.values(BED_TYPES), required: true },
    status: { type: String, enum: Object.values(HOSPITAL_ASSIGNMENT_STATUS), required: true },
    requestedAt: { type: Date, required: true },
    respondedAt: { type: Date, default: null },
    respondedBy: { type: ObjectId, ref: 'User', default: null },
    rejectionReason: { type: String, trim: true, maxlength: LIMITS.NOTE_MAX, default: '' },
    bedReserved: { type: Boolean, default: false },
  },
  { _id: false },
);

const emergencySchema = new Schema(
  {
    publicId: { type: String, required: true, unique: true, match: [PUBLIC_ID_PATTERN, 'publicId is not valid'] },
    trackingTokenHash: { type: String, required: true, select: false, match: /^[a-f0-9]{64}$/ },

    patientName: {
      type: String,
      required: true,
      trim: true,
      minlength: LIMITS.PATIENT_NAME_MIN,
      maxlength: LIMITS.PATIENT_NAME_MAX,
    },
    phone: { type: String, required: true, trim: true, match: [PHONE_E164_INDIA, 'phone must look like +919876543210'] },
    pickup: { type: pickupSchema, required: true },
    category: { type: String, enum: CATEGORY_KEYS, required: true },
    patientCount: {
      type: Number,
      required: true,
      min: LIMITS.PATIENT_COUNT_MIN,
      max: LIMITS.PATIENT_COUNT_MAX,
      validate: { validator: Number.isInteger, message: 'patientCount must be a whole number' },
    },
    additionalInfo: { type: String, trim: true, maxlength: LIMITS.ADDITIONAL_INFO_MAX, default: '' },

    status: { type: String, enum: EMERGENCY_STATUS_VALUES, default: EMERGENCY_STATUS.SEARCHING, required: true },

    dispatchRound: { type: Number, min: 1, default: 1 },
    currentRequest: { type: currentRequestSchema, default: null },
    dispatchAttempts: { type: [dispatchAttemptSchema], default: [] },

    ambulance: { type: ObjectId, ref: 'Ambulance', default: null },
    driver: { type: ObjectId, ref: 'User', default: null },
    eta: { type: etaSchema, default: null },

    hospitalRecommendations: { type: hospitalRecommendationsSchema, default: null },
    hospitalAssignment: { type: hospitalAssignmentSchema, default: null },
    rejectedHospitals: { type: [{ type: ObjectId, ref: 'Hospital' }], default: [] },

    cancelReason: { type: String, trim: true, maxlength: LIMITS.NOTE_MAX, default: '' },
    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.trackingTokenHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

emergencySchema.index({ status: 1 });
emergencySchema.index({ 'currentRequest.expiresAt': 1 });
emergencySchema.index({ 'currentRequest.driver': 1 });
emergencySchema.index({ ambulance: 1 });
emergencySchema.index({ 'hospitalAssignment.hospital': 1 });

export const Emergency = mongoose.models.Emergency ?? mongoose.model('Emergency', emergencySchema);
export default Emergency;
