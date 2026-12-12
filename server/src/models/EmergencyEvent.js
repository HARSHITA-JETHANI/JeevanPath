// Append-only status history of an emergency (CZ-4). Written only by services/timeline/timelineService.js.
// Events are never updated: update/replace queries and re-saving an existing event throw.

import mongoose, { Schema } from 'mongoose';
import { ACTOR_TYPES, LIMITS } from '../config/constants.js';
import { EMERGENCY_STATUS_VALUES } from '../config/emergencyStatus.js';

export const EVENT_TYPES = Object.freeze({
  CREATED: 'CREATED',
  STATUS_CHANGED: 'STATUS_CHANGED',
  HOSPITAL_SELECTED: 'HOSPITAL_SELECTED',
  HOSPITAL_ACKNOWLEDGED: 'HOSPITAL_ACKNOWLEDGED',
  HOSPITAL_REJECTED: 'HOSPITAL_REJECTED',
  HOSPITAL_WITHDRAWN: 'HOSPITAL_WITHDRAWN',
  BED_RELEASED: 'BED_RELEASED',
});

export const ACTOR_DISPLAY_NAME_MAX = 80;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const actorSchema = new Schema(
  {
    type: { type: String, enum: Object.values(ACTOR_TYPES), required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    displayName: { type: String, trim: true, maxlength: ACTOR_DISPLAY_NAME_MAX, default: '' },
  },
  { _id: false },
);

const emergencyEventSchema = new Schema(
  {
    emergency: { type: Schema.Types.ObjectId, ref: 'Emergency', required: true },
    type: { type: String, enum: Object.values(EVENT_TYPES), required: true },
    fromStatus: { type: String, enum: EMERGENCY_STATUS_VALUES, default: null },
    toStatus: { type: String, enum: EMERGENCY_STATUS_VALUES, default: null },
    actor: { type: actorSchema, required: true },
    note: { type: String, trim: true, maxlength: LIMITS.NOTE_MAX, default: '' },
    data: {
      type: Schema.Types.Mixed,
      default: () => ({}),
      validate: { validator: isPlainObject, message: 'data must be a plain object' },
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    minimize: false, // keep `data: {}` instead of dropping it
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  },
);

emergencyEventSchema.index({ emergency: 1, createdAt: 1, _id: 1 });

const appendOnly = () => {
  throw new Error('EmergencyEvent is append-only: events cannot be updated');
};
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace']) {
  emergencyEventSchema.pre(op, appendOnly);
}
emergencyEventSchema.pre('save', function rejectResave() {
  if (!this.isNew) appendOnly();
});

export const EmergencyEvent = mongoose.models.EmergencyEvent ?? mongoose.model('EmergencyEvent', emergencyEventSchema);
export default EmergencyEvent;
