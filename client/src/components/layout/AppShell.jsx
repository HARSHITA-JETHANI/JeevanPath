import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AppShell() {
  const { profile, logout } = useAuth();
  const dashboardPath = profile?.user.role === 'DRIVER' ? '/driver' : '/hospital';

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-lg font-bold text-white">J</span>
            <span className="text-xl font-semibold tracking-tight">JeevanPath</span>
          </Link>
          <nav className="flex items-center gap-3 text-sm">
            {profile ? (
              <>
                <Link to={dashboardPath} className="font-medium text-slate-700 hover:text-red-700">
                  {profile.user.name}
                </Link>
                <button type="button" onClick={logout} className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-100">
                  Log out
                </button>
              </>
            ) : (
              <Link to="/staff/login" className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-100">
                Driver / hospital login
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <p className="mx-auto max-w-6xl px-4 py-3 text-xs text-slate-500">
          JeevanPath is a student demonstration project using fictional Jaipur data. It is NOT connected to India's 108/112
          emergency services. In a real emergency, call 112.
        </p>
      </footer>
    </div>
  );
}
