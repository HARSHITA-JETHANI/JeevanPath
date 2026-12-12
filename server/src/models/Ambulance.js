import mongoose, { Schema } from 'mongoose';
import { AMBULANCE_STATUS, EQUIPMENT, LOCATION_SOURCE, VEHICLE_LEVELS } from '../config/constants.js';
import { pointSchema } from './shared/pointSchema.js';

const ambulanceSchema = new Schema(
  {
    registrationNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: [/^[A-Z]{2}\d{2}-[A-Z]{1,3}-\d{4}$/, 'registrationNumber must look like RJ14-JP-0001'],
    },
    vehicleLevel: { type: String, enum: VEHICLE_LEVELS, required: true },
    equipment: {
      type: [{ type: String, enum: Object.values(EQUIPMENT) }],
      default: [],
      validate: { validator: (list) => new Set(list).size === list.length, message: 'equipment must not contain duplicates' },
    },
    patientCapacity: {
      type: Number,
      required: true,
      min: 1,
      max: 4,
      validate: { validator: Number.isInteger, message: 'patientCapacity must be a whole number' },
    },
    operatorName: { type: String, required: true, trim: true, maxlength: 120 },
    driver: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    status: { type: String, enum: Object.values(AMBULANCE_STATUS), default: AMBULANCE_STATUS.OFFLINE, required: true },
    location: { type: pointSchema, required: true },
    lastLocationAt: { type: Date, required: true },
    locationSource: { type: String, enum: Object.values(LOCATION_SOURCE), default: LOCATION_SOURCE.SEED },
    currentEmergency: { type: Schema.Types.ObjectId, ref: 'Emergency', default: null },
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

ambulanceSchema.index({ location: '2dsphere' });
ambulanceSchema.index({ status: 1, lastLocationAt: -1 });

export const Ambulance = mongoose.models.Ambulance ?? mongoose.model('Ambulance', ambulanceSchema);
export default Ambulance;
