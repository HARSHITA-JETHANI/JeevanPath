import mongoose, { Schema } from 'mongoose';
import { PHONE_E164_INDIA, ROLES } from '../config/constants.js';

// Only drivers and hospital staff have accounts. Patients never register.
// A driver's ambulance is found with Ambulance.findOne({ driver: user._id }) - Ambulance.driver is the
// single source of truth for that link (no duplicate reference stored here).
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'email is not valid'],
    },
    passwordHash: { type: String, required: true, select: false },
    phone: { type: String, required: true, trim: true, match: [PHONE_E164_INDIA, 'phone must look like +919876543210'] },
    role: { type: String, enum: Object.values(ROLES), required: true },
    hospital: {
      type: Schema.Types.ObjectId,
      ref: 'Hospital',
      default: undefined,
      required: [
        function requiredForStaff() {
          return this.role === ROLES.HOSPITAL_STAFF;
        },
        'hospital staff must be linked to a hospital',
      ],
    },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

userSchema.pre('validate', function onlyStaffHaveHospital() {
  if (this.role !== ROLES.HOSPITAL_STAFF && this.hospital) {
    this.invalidate('hospital', 'only hospital staff can be linked to a hospital');
  }
});

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
export default User;
