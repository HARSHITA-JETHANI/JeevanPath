import { useCallback, useEffect, useState } from 'react';
import { fetchCategories, fetchServiceArea } from '../../api/meta.js';
import JaipurMap from '../../components/map/JaipurMap.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import Spinner from '../../components/ui/Spinner.jsx';

// Stage 1 placeholder for the patient start page. It proves the client <-> API connection and the map.
// Stage 2 replaces the notice with the real emergency request form.
export default function HomePage() {
  const [state, setState] = useState({ loading: true, error: null, serviceArea: null, categories: [] });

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

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-red-600 p-6 text-white shadow">
        <h1 className="text-2xl font-bold sm:text-3xl">Need an ambulance in Jaipur?</h1>
        <p className="mt-2 max-w-2xl text-red-50">
          JeevanPath finds nearby available ambulances, lets you choose one, and helps the crew find a suitable hospital with a
          free bed. No account needed.
        </p>
        <p className="mt-4 inline-block rounded-lg bg-white/15 px-3 py-2 text-sm">
          The request form arrives in Stage 2 of development.
        </p>
      </section>

      {state.loading && <Spinner label="Loading Jaipur service area..." />}
      <ErrorBanner error={state.error} onRetry={load} />

      {state.serviceArea && (
        <section className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h2 className="mb-2 font-semibold">
              Service area: {state.serviceArea.city}, {state.serviceArea.state}
            </h2>
            <JaipurMap serviceArea={state.serviceArea} className="h-96" />
          </div>
          <div>
            <h2 className="mb-2 font-semibold">Emergency categories</h2>
            {state.categories.length === 0 ? (
              <p className="text-sm text-slate-500">No categories configured.</p>
            ) : (
              <ul className="space-y-2">
                {state.categories.map((c) => (
                  <li key={c.key} className="rounded-lg border border-slate-200 bg-white p-3">
                    <p className="font-medium">{c.label}</p>
                    <p className="text-sm text-slate-500">{c.description}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-slate-500">
              Categories are self-reported and only guide matching. They are not a medical diagnosis.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
