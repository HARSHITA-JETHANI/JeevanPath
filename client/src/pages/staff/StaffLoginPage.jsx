import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const dashboardFor = (role) => (role === 'DRIVER' ? '/driver' : '/hospital');

export default function StaffLoginPage() {
  const { profile, login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  if (profile) return <Navigate to={dashboardFor(profile.user.role)} replace />;

  const onSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const data = await login(form.email, form.password);
      navigate(dashboardFor(data.user.role), { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const update = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  return (
    <div className="mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-xl font-semibold">Driver and hospital login</h1>
      <p className="mt-1 text-sm text-slate-500">Patients do not need an account.</p>

      <form onSubmit={onSubmit} className="mt-5 space-y-4" noValidate>
        <label className="block">
          <span className="text-sm font-medium">Email</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={form.email}
            onChange={update('email')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-red-500 focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={form.password}
            onChange={update('password')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-red-500 focus:outline-none"
          />
        </label>
        <ErrorBanner error={error} />
        <button
          type="submit"
          disabled={submitting || !form.email || !form.password}
          className="w-full rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? 'Logging in...' : 'Log in'}
        </button>
      </form>
    </div>
  );
}
