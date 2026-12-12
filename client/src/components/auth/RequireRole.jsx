import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import Spinner from '../ui/Spinner.jsx';

// Front-end guard for staff pages. It only improves UX - the server enforces roles on every API call.
export default function RequireRole({ role, children }) {
  const { profile, checking } = useAuth();
  const location = useLocation();

  if (checking) return <Spinner label="Checking your session..." />;
  if (!profile) return <Navigate to="/staff/login" replace state={{ from: location.pathname }} />;
  if (profile.user.role !== role) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        This page is for {role === 'DRIVER' ? 'ambulance drivers' : 'hospital staff'} only.
      </div>
    );
  }
  return children;
}
