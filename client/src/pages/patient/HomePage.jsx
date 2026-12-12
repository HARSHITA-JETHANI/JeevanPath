import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createEmergency } from '../../api/emergencies.js';
import { fetchCategories, fetchServiceArea } from '../../api/meta.js';
import EmergencyRequestForm from '../../components/patient/EmergencyRequestForm.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { saveTrackingToken } from '../../utils/trackingToken.js';

// Patient start page: the emergency request form. After submitting, the patient goes to their private
// tracking page (/track/<publicId>#t=<token>) where nearby ambulances are listed.
export default function HomePage() {
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, error: null, serviceArea: null, categories: [] });
  const [submit, setSubmit] = useState({ busy: false, error: null });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const [serviceArea, categories] = await Promise.all([fetchServiceArea(), fetchCategories()]);
      setState({ loading: false, error: null, serviceArea, categories });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmit = async (payload) => {
    setSubmit({ busy: true, error: null });
    try {
      const { emergency, trackingToken } = await createEmergency(payload);
      saveTrackingToken(emergency.publicId, trackingToken);
      navigate(`/track/${emergency.publicId}#t=${trackingToken}`);
    } catch (error) {
      setSubmit({ busy: false, error });
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-red-600 p-6 text-white shadow">
        <h1 className="text-2xl font-bold sm:text-3xl">Need an ambulance in Jaipur?</h1>
        <p className="mt-2 max-w-2xl text-red-50">
          Tell us what happened and where you are. JeevanPath shows nearby available ambulances ranked by travel time, and
          helps the crew find a suitable hospital with a free bed. No account needed.
        </p>
        <p className="mt-3 text-sm text-red-100">Demo project with fictional data - for a real emergency call 112.</p>
      </section>

      {state.loading && <Spinner label="Loading Jaipur service area..." />}
      <ErrorBanner error={state.error} onRetry={load} />

      {state.serviceArea && (
        <EmergencyRequestForm
          serviceArea={state.serviceArea}
          categories={state.categories}
          onSubmit={handleSubmit}
          submitting={submit.busy}
          submitError={submit.error}
        />
      )}
    </div>
  );
}
