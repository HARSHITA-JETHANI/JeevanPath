import { useAuth } from '../../context/AuthContext.jsx';

// Stage 1 placeholder: proves driver login and the ambulance link. The real dashboard
// (request with 2-minute countdown, mission, GPS, top-3 hospitals) is built in Stages 4-6.
export default function DriverDashboardPage() {
  const { profile } = useAuth();
  const { user, ambulance } = profile;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Driver dashboard</h1>
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <p className="text-sm text-slate-500">Logged in as</p>
        <p className="font-medium">{user.name}</p>
        {ambulance ? (
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-slate-500">Ambulance</dt>
              <dd className="font-medium">{ambulance.registrationNumber}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Level</dt>
              <dd className="font-medium">{ambulance.vehicleLevel}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Status</dt>
              <dd className="font-medium">{ambulance.status}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Operator</dt>
              <dd className="font-medium">{ambulance.operatorName}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-4 text-sm text-amber-700">No ambulance is linked to this account.</p>
        )}
      </div>
      <p className="text-sm text-slate-500">Emergency requests, GPS sharing and hospital selection arrive in later stages.</p>
    </div>
  );
}
