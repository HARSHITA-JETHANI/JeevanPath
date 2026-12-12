import { useCallback, useEffect, useState } from 'react';
import { CircleMarker, Tooltip } from 'react-leaflet';
import * as hospitalApi from '../../api/hospital.js';
import { fetchServiceArea } from '../../api/meta.js';
import JaipurMap from '../../components/map/JaipurMap.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useSocketEvents } from '../../realtime/socket.js';

const POLL_MS = 15000; // safety net if a live update is missed
const BED_LABELS = { emergency: 'Emergency', general: 'General', icu: 'ICU', nicu: 'NICU' };
const time = (date) => new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function CapacityCard({ hospital, onSave, busy }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(Object.keys(BED_LABELS).map((k) => [k, hospital.beds[k].available])));
  // Show fresh numbers when the server changes them (e.g. a bed was reserved), unless the user is editing.
  const serverKey = Object.keys(BED_LABELS).map((k) => hospital.beds[k].available).join(',');
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(Object.fromEntries(Object.keys(BED_LABELS).map((k) => [k, hospital.beds[k].available])));
  }, [serverKey, editing, hospital.beds]);

  const save = async () => {
    const beds = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, Number(v)]));
    if (await onSave({ beds })) setEditing(false);
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">Your hospital</p>
          <p className="text-xl font-bold">{hospital.name}</p>
          <p className="text-sm text-slate-600">{hospital.address}</p>
          <p className="mt-1 text-xs text-slate-500">Beds last updated {time(hospital.capacityUpdatedAt)}</p>
        </div>
        <button
          type="button"
          onClick={() => onSave({ acceptingEmergencies: !hospital.acceptingEmergencies })}
          disabled={busy}
          className={`rounded-full px-4 py-1.5 text-sm font-semibold disabled:opacity-60 ${
            hospital.acceptingEmergencies ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-red-100 text-red-800 hover:bg-red-200'
          }`}
          title="Click to switch"
        >
          {hospital.acceptingEmergencies ? 'Accepting emergencies' : 'Not accepting emergencies'}
        </button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.entries(BED_LABELS).map(([key, label]) => (
          <label key={key} className="rounded-lg border border-slate-200 p-3 text-sm">
            <span className="text-slate-500">{label} beds free</span>
            <div className="mt-1 flex items-baseline gap-1">
              <input
                type="number"
                min={0}
                max={hospital.beds[key].total}
                value={draft[key]}
                onChange={(e) => {
                  setEditing(true);
                  setDraft((d) => ({ ...d, [key]: e.target.value }));
                }}
                className="w-16 rounded border border-slate-300 px-2 py-1 text-lg font-bold"
              />
              <span className="text-slate-500">/ {hospital.beds[key].total}</span>
            </div>
          </label>
        ))}
      </div>
      {editing && (
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={save} disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? 'Saving...' : 'Save bed numbers'}
          </button>
          <button type="button" onClick={() => setEditing(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}

function CaseCard({ item, children, highlight }) {
  return (
    <li className={`rounded-xl border p-4 ${highlight ? 'border-2 border-red-500 bg-red-50' : 'border-slate-200 bg-white'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {item.publicId} · requested {time(item.requestedAt)}
          </p>
          <p className="text-lg font-bold">{item.categoryLabel}</p>
          <p className="text-sm text-slate-700">
            {item.patientCount} patient{item.patientCount === 1 ? '' : 's'} · needs {item.patientCount} {BED_LABELS[item.bedType]} bed
            {item.patientCount === 1 ? '' : 's'}
          </p>
          {item.additionalInfo && <p className="text-sm text-slate-600">Note: {item.additionalInfo}</p>}
          {item.patientName && (
            <p className="mt-1 text-sm">
              Patient: <span className="font-medium">{item.patientName}</span> ·{' '}
              <a className="underline" href={`tel:${item.patientPhone}`}>
                {item.patientPhone}
              </a>
            </p>
          )}
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{item.statusLabel}</span>
      </div>
      {item.ambulance && (
        <p className="mt-2 text-sm text-slate-600">
          Ambulance {item.ambulance.registrationNumber} ({item.ambulance.vehicleLevel})
          {item.eta
            ? ` · arriving in about ${item.eta.minutes} min${item.eta.method === 'STRAIGHT_LINE_ESTIMATE' ? ' (estimate)' : ''}`
            : item.ambulance.straightLineKm != null && ` · about ${item.ambulance.straightLineKm} km away (straight line)`}
          {item.ambulance.locationSource === 'SIMULATED' && ' · simulated position'}
          {item.driver && (
            <>
              {' '}
              · Driver {item.driver.name}{' '}
              <a className="underline" href={`tel:${item.driver.phone}`}>
                {item.driver.phone}
              </a>
            </>
          )}
        </p>
      )}
      {children}
    </li>
  );
}

// Hospital dashboard: incoming patients (accept = reserve bed, or reject), patients on the way, beds, handover.
export default function HospitalDashboardPage() {
  const [state, setState] = useState({ loading: true, error: null, data: null, serviceArea: null });
  const [action, setAction] = useState({ busy: null, error: null, notice: null });

  const load = useCallback(async () => {
    try {
      const [data, serviceArea] = await Promise.all([hospitalApi.fetchHospitalDashboard(), fetchServiceArea()]);
      setState({ loading: false, error: null, data, serviceArea });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  useSocketEvents(
    ['hospital:incoming', 'hospital:update', 'ambulance:location'],
    (name, payload) => {
      if (name === 'ambulance:location') {
        // Move that ambulance on the map and update its ETA, without reloading the dashboard.
        const move = (item) =>
          item.emergencyId === payload.emergencyId && item.ambulance
            ? { ...item, eta: payload.eta ?? item.eta, ambulance: { ...item.ambulance, location: { lat: payload.lat, lng: payload.lng }, locationSource: payload.source } }
            : item;
        setState((s) => (s.data ? { ...s, data: { ...s.data, incoming: s.data.incoming.map(move), active: s.data.active.map(move) } } : s));
        return;
      }
      if (name === 'hospital:incoming') setAction((a) => ({ ...a, notice: 'New incoming patient - please accept or reject.' }));
      load();
    },
    () => load(),
  );

  const run = async (name, fn) => {
    setAction({ busy: name, error: null, notice: null });
    try {
      const data = await fn();
      setState((s) => ({ ...s, data }));
      setAction({ busy: null, error: null, notice: null });
      return true;
    } catch (error) {
      setAction({ busy: null, error, notice: null });
      load();
      return false;
    }
  };

  const reject = (item) => {
    const reason = window.prompt('Why can you not take this patient? (shown to the driver)', 'No bed available right now');
    if (reason === null) return;
    run(`reject:${item.emergencyId}`, () => hospitalApi.rejectCase(item.emergencyId, reason));
  };

  if (state.loading) return <Spinner label="Loading your dashboard..." />;
  if (!state.data) return <ErrorBanner error={state.error} onRetry={load} />;

  const { hospital, incoming, active, recent } = state.data;
  const busy = Boolean(action.busy);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Hospital dashboard</h1>
      <CapacityCard hospital={hospital} busy={action.busy === 'capacity'} onSave={(data) => run('capacity', () => hospitalApi.updateCapacity(data))} />
      <ErrorBanner error={action.error} />
      {action.notice && <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{action.notice}</p>}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <section>
            <h2 className="mb-2 text-lg font-semibold">Incoming - waiting for your answer ({incoming.length})</h2>
            {incoming.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">No patients waiting. This page updates by itself.</p>}
            <ul className="space-y-3">
              {incoming.map((item) => (
                <CaseCard key={item.emergencyId} item={item} highlight>
                  <p className="mt-2 text-xs text-slate-500">Patient name and phone are shown after you accept.</p>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => run(`ack:${item.emergencyId}`, () => hospitalApi.acknowledgeCase(item.emergencyId))}
                      disabled={busy}
                      className="rounded-lg bg-emerald-600 px-4 py-2.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {action.busy === `ack:${item.emergencyId}` ? 'Reserving bed...' : 'Accept & reserve bed'}
                    </button>
                    <button
                      type="button"
                      onClick={() => reject(item)}
                      disabled={busy}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 font-semibold hover:bg-slate-100 disabled:opacity-50"
                    >
                      {action.busy === `reject:${item.emergencyId}` ? 'Rejecting...' : 'Reject'}
                    </button>
                  </div>
                </CaseCard>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="mb-2 text-lg font-semibold">Accepted - bed reserved ({active.length})</h2>
            {active.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">No accepted patients on the way.</p>}
            <ul className="space-y-3">
              {active.map((item) => (
                <CaseCard key={item.emergencyId} item={item}>
                  {item.canComplete ? (
                    <button
                      type="button"
                      onClick={() => run(`done:${item.emergencyId}`, () => hospitalApi.completeCase(item.emergencyId))}
                      disabled={busy}
                      className="mt-3 w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {action.busy === `done:${item.emergencyId}` ? 'Confirming...' : 'Confirm patient handover'}
                    </button>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500">You can confirm the handover when the ambulance marks "At the hospital".</p>
                  )}
                </CaseCard>
              ))}
            </ul>
          </section>

          {recent.length > 0 && (
            <section>
              <h2 className="mb-2 text-lg font-semibold">Recently finished</h2>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
                {recent.map((r) => (
                  <li key={r.publicId} className="flex justify-between px-4 py-2">
                    <span>
                      {r.publicId} · {r.categoryLabel}
                    </span>
                    <span className="text-slate-500">
                      {r.statusLabel} · {time(r.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="lg:col-span-2">
          {state.serviceArea && (
            <JaipurMap serviceArea={{ ...state.serviceArea, center: hospital.location }} className="h-80">
              <CircleMarker center={[hospital.location.lat, hospital.location.lng]} radius={10} pathOptions={{ color: '#047857', fillColor: '#10b981', fillOpacity: 0.9 }}>
                <Tooltip permanent direction="top" offset={[0, -10]}>
                  {hospital.name}
                </Tooltip>
              </CircleMarker>
              {[...incoming, ...active]
                .filter((item) => item.ambulance?.location)
                .map((item) => (
                  <CircleMarker
                    key={item.emergencyId}
                    center={[item.ambulance.location.lat, item.ambulance.location.lng]}
                    radius={8}
                    pathOptions={{ color: '#1e40af', fillColor: '#2563eb', fillOpacity: 0.9 }}
                  >
                    <Tooltip direction="top">{item.ambulance.registrationNumber}</Tooltip>
                  </CircleMarker>
                ))}
            </JaipurMap>
          )}
        </div>
      </div>
    </div>
  );
}
