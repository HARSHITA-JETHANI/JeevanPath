import { useAuth } from '../../context/AuthContext.jsx';

// Stage 1 placeholder: proves hospital staff login and the hospital link. Incoming emergencies,
// acknowledge/reject, live ambulance tracking and bed management arrive in Stages 5-6.
export default function HospitalDashboardPage() {
  const { profile } = useAuth();
  const { user, hospital } = profile;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Hospital dashboard</h1>
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <p className="text-sm text-slate-500">Logged in as</p>
        <p className="font-medium">{user.name}</p>
        {hospital ? (
          <div className="mt-4 text-sm">
            <p className="font-medium">{hospital.name}</p>
            <p className="text-slate-500">{hospital.address}</p>
            <p className="mt-2">
              Accepting emergencies:{' '}
              <span className={hospital.acceptingEmergencies ? 'font-medium text-green-700' : 'font-medium text-red-700'}>
                {hospital.acceptingEmergencies ? 'Yes' : 'No'}
              </span>
            </p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-amber-700">No hospital is linked to this account.</p>
        )}
      </div>
    </div>
  );
}
