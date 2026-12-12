import mongoose, { Schema } from 'mongoose';
import { BED_TYPES, FACILITIES, PHONE_E164_INDIA, SPECIALTIES } from '../config/constants.js';
import { pointSchema } from './shared/pointSchema.js';

const wholeNumber = { validator: Number.isInteger, message: '{PATH} must be a whole number' };

// One bed category. Rule: 0 <= available <= total.
// Bed reservations change `available` with atomic conditional updates (capacityService), never with save().
const bedSchema = new Schema(
  {
    total: { type: Number, required: true, min: 0, validate: wholeNumber },
    available: {
      type: Number,
      required: true,
      min: 0,
      validate: [
        wholeNumber,
        {
          validator(value) {
            return typeof this.total !== 'number' || value <= this.total;
          },
          message: 'available beds cannot exceed total beds',
        },
      ],
    },
  },
  { _id: false },
);

const emptyBeds = () => ({ total: 0, available: 0 });

const hospitalSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    address: { type: String, required: true, trim: true, maxlength: 200 },
    phone: { type: String, required: true, trim: true, match: [PHONE_E164_INDIA, 'phone must look like +919876543210'] },
    location: { type: pointSchema, required: true },
    acceptingEmergencies: { type: Boolean, default: true },
    specialties: { type: [{ type: String, enum: Object.values(SPECIALTIES) }], default: [] },
    facilities: { type: [{ type: String, enum: Object.values(FACILITIES) }], default: [] },
    beds: {
      [BED_TYPES.EMERGENCY]: { type: bedSchema, default: emptyBeds },
      [BED_TYPES.GENERAL]: { type: bedSchema, default: emptyBeds },
      [BED_TYPES.ICU]: { type: bedSchema, default: emptyBeds },
      [BED_TYPES.NICU]: { type: bedSchema, default: emptyBeds },
    },
    capacityUpdatedAt: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  },
);

hospitalSchema.index({ location: '2dsphere' });
hospitalSchema.index({ acceptingEmergencies: 1 });

export const Hospital = mongoose.models.Hospital ?? mongoose.model('Hospital', hospitalSchema);
export default Hospital;
