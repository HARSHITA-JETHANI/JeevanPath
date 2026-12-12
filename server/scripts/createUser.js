// Creates a driver or hospital staff account (JeevanPath has no self-registration and no admin dashboard).
//
// Driver (takes over an existing ambulance):
//   npm run user:create -- --role DRIVER --name "Asha Verma" --email asha@jeevanpath.test --phone +919000000999 --ambulance RJ14-JP-0012
// Hospital staff:
//   npm run user:create -- --role HOSPITAL_STAFF --name "Dev Patel" --email dev@jeevanpath.test --phone +919000000998 --hospital "Hawa Heart Institute (Demo)"
//
// The password is typed at the prompt (not passed on the command line, so it is not saved in shell history).

import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import bcrypt from 'bcrypt';
import { env } from '../src/config/env.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { ROLES } from '../src/config/constants.js';
import { Ambulance, Hospital, User } from '../src/models/index.js';

const { values: args } = parseArgs({
  options: {
    role: { type: 'string' },
    name: { type: 'string' },
    email: { type: 'string' },
    phone: { type: 'string' },
    ambulance: { type: 'string' },
    hospital: { type: 'string' },
  },
});

async function main() {
  if (!Object.values(ROLES).includes(args.role)) throw new Error('--role must be DRIVER or HOSPITAL_STAFF');
  if (!args.name || !args.email || !args.phone) throw new Error('--name, --email and --phone are required');
  if (args.role === ROLES.DRIVER && !args.ambulance) throw new Error('--ambulance <registration number> is required for drivers');
  if (args.role === ROLES.HOSPITAL_STAFF && !args.hospital) throw new Error('--hospital "<exact hospital name>" is required for staff');

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const password = (await rl.question('Password for the new account (min 8 characters): ')).trim();
  rl.close();
  if (password.length < 8) throw new Error('Password must be at least 8 characters');

  await connectDb(env.MONGODB_URI);
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

  if (args.role === ROLES.HOSPITAL_STAFF) {
    const hospital = await Hospital.findOne({ name: args.hospital });
    if (!hospital) throw new Error(`No hospital named "${args.hospital}"`);
    const user = await User.create({ name: args.name, email: args.email, phone: args.phone, role: args.role, passwordHash, hospital: hospital._id });
    console.log(`Created hospital staff ${user.email} for ${hospital.name}.`);
    return;
  }

  const ambulance = await Ambulance.findOne({ registrationNumber: args.ambulance.toUpperCase() });
  if (!ambulance) throw new Error(`No ambulance with registration ${args.ambulance}`);
  if (ambulance.currentEmergency) throw new Error('That ambulance is on an active emergency; try again later');
  const user = await User.create({ name: args.name, email: args.email, phone: args.phone, role: args.role, passwordHash });
  const previousDriver = ambulance.driver;
  ambulance.driver = user._id;
  await ambulance.save();
  await User.updateOne({ _id: previousDriver }, { $set: { isActive: false } });
  console.log(`Created driver ${user.email} for ${ambulance.registrationNumber}. The previous driver account was deactivated.`);
}

main()
  .catch((err) => {
    console.error(`Could not create user: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
