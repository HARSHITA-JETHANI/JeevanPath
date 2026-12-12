import { Route, Routes } from 'react-router-dom';
import RequireRole from './components/auth/RequireRole.jsx';
import AppShell from './components/layout/AppShell.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import DriverDashboardPage from './pages/driver/DriverDashboardPage.jsx';
import HospitalDashboardPage from './pages/hospital/HospitalDashboardPage.jsx';
import HomePage from './pages/patient/HomePage.jsx';
import TrackPage from './pages/patient/TrackPage.jsx';
import StaffLoginPage from './pages/staff/StaffLoginPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="track/:publicId" element={<TrackPage />} />
        <Route path="staff/login" element={<StaffLoginPage />} />
        <Route
          path="driver"
          element={
            <RequireRole role="DRIVER">
              <DriverDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="hospital"
          element={
            <RequireRole role="HOSPITAL_STAFF">
              <HospitalDashboardPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
