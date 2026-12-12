import { useCallback, useEffect, useState } from 'react';
import { CircleMarker, Tooltip } from 'react-leaflet';
import * as driverApi from '../../api/driver.js';
import { fetchServiceArea } from '../../api/meta.js';
import HospitalChoice from '../../components/driver/HospitalChoice.jsx';
import JaipurMap from '../../components/map/JaipurMap.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { formatCountdown, useCountdown } from '../../hooks/useCountdown.js';
import { useLocationSharing } from '../../hooks/useLocationSharing.js';
import { useSocketEvents } from '../../realtime/socket.js';

const POLL_MS = 10000; // safety net if a live update is missed
const STALE_MINUTES = 10;

const STATUS_STYLES = {
  AVAILABLE: 'bg-emerald-100 text-emerald-800',
  OFFLINE: 'bg-slate-200 text-slate-700',
  REQUESTED: 'bg-blue-100 text-blue-800',
  ON_MISSION: 'bg-red-100 text-red-800',
  MAINTENANCE: 'bg-amber-100 text-amber-800',
};

function minutesAgo(date) {
  return Math.round((Date.now() - new Date(date).getTime()) / 60000);
}

function AmbulanceCard({ ambulance, onToggle, busy }) {
  const canToggle = ambulance.status === 'AVAILABLE' || ambulance.status === 'OFFLINE';
  const age = minutesAgo(ambulance.lastLocationAt);
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <p className="text-sm text-slate-500">Your ambulance</p>
        <p className="text-xl font-bold">{ambulance.registrationNumber}</p>
        <p className="text-sm text-slate-600">
          {ambulance.vehicleLevel} · {ambulance.operatorName}
        </p>
        <p className={`mt-1 text-xs ${age > STALE_MINUTES ? 'text-amber-700' : 'text-slate-500'}`}>
          Location updated {age <= 0 ? 'just now' : `${age} min ago`} ({ambulance.locationSource.toLowerCase()})
          {age > STALE_MINUTES && ' - too old to receive requests. Turn on location sharing below.'}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${STATUS_STYLES[ambulance.status] ?? ''}`}>{ambulance.status}</span>
        {canToggle && (
          <button
            type="button"
            onClick={() => onToggle(ambulance.status !== 'AVAILABLE')}
            disabled={busy}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-60"
          >
            {ambulance.status === 'AVAILABLE' ? 'Go offline' : 'Go online'}
          </button>
        )}
      </div>
    </section>
  );
}

function IncomingRequest({ request, serverNow, onAccept, onDecline, busy }) {
  const secondsLeft = useCountdown(request.expiresAt, serverNow);
  const expired = secondsLeft === 0;
  return (
    <section className="rounded-xl border-2 border-red-500 bg-red-50 p-5 shadow">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-red-700">New emergency request</p>
          <p className="mt-1 text-2xl font-bold">{request.categoryLabel}</p>
          <p className="text-slate-700">
            {request.patientCount} patient{request.patientCount === 1 ? '' : 's'}
            {request.etaMinutes != null && ` · about ${request.etaMinutes} min from you`}
          </p>
          {request.pickup.address && <p className="text-sm text-slate-600">Pickup: {request.pickup.address}</p>}
          {request.additionalInfo && <p className="mt-1 text-sm text-slate-600">Note: {request.additionalInfo}</p>}
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500">Time left to answer</p>
          <p className={`font-mono text-4xl font-bold ${secondsLeft != null && secondsLeft <= 30 ? 'text-red-700' : 'text-slate-900'}`} aria-live="polite">
            {secondsLeft == null ? '--:--' : formatCountdown(secondsLeft)}
          </p>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">Patient name and phone are shown after you accept.</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onAccept}
          disabled={busy || expired}
          className="rounded-lg bg-emerald-600 px-4 py-3 text-lg font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {busy === 'accept' ? 'Accepting...' : 'Accept'}
        </button>
        <button
          type="button"
          onClick={onDecline}
          disabled={busy || expired}
          className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-lg font-semibold hover:bg-slate-100 disabled:opacity-50"
        >
          {busy === 'decline' ? 'Declining...' : 'Decline'}
        </button>
      </div>
      {expired && <p className="mt-2 text-sm text-red-700">Time is up - the request is being passed to another ambulance.</p>}
    </section>
  );
}

function Mission({ mission, onStep, busy, onDashboard }) {
  return (
    <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-5">
      <p className="text-sm font-semibold uppercase tracking-wide text-emerald-800">Current mission · {mission.publicId}</p>
      <p className="mt-1 text-2xl font-bold">{mission.statusLabel}</p>
      <p className="text-slate-700">
        {mission.categoryLabel} · {mission.patientCount} patient{mission.patientCount === 1 ? '' : 's'}
      </p>
      <p className="mt-2">
        Patient: <span className="font-medium">{mission.patientName}</span> ·{' '}
        <a className="text-emerald-800 underline" href={`tel:${mission.patientPhone}`}>
          {mission.patientPhone}
        </a>
      </p>
      {mission.pickup.address && <p className="text-sm text-slate-600">Pickup: {mission.pickup.address}</p>}
      {mission.additionalInfo && <p className="text-sm text-slate-600">Note: {mission.additionalInfo}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        {mission.nextSteps.map((step) => (
          <button
            key={step.status}
            type="button"
            onClick={() => onStep(step.status)}
            disabled={Boolean(busy)}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy === step.status ? 'Updating...' : `Mark: ${step.label}`}
          </button>
        ))}
      </div>
      {mission.status === 'PATIENT_ONBOARD' && mission.hospitalAssignment?.status !== 'ACKNOWLEDGED' && (
        <p className="mt-3 text-sm text-slate-600">You can leave for the hospital once a hospital has confirmed.</p>
      )}
      <HospitalChoice mission={mission} onDashboard={onDashboard} />
    </section>
  );
}

const LOCATION_MODE_KEY = 'jeevanpath_location_mode';
const MODES = [
  ['off', 'Off'],
  ['gps', 'Real GPS'],
  ['sim', 'Simulated driving (demo)'],
];

function LocationCard({ mode, onMode, sharing, onMission, eta }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">Share ambulance location</p>
          <p className="text-xs text-slate-500">
            Every {onMission ? '5 seconds (on a mission)' : '60 seconds (waiting for requests)'}. Patients and hospitals see it only during their own mission.
          </p>
        </div>
        <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm">
          {MODES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => onMode(value)}
              className={`px-3 py-1.5 ${mode === value ? 'bg-slate-900 font-semibold text-white' : 'bg-white hover:bg-slate-100'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        {mode === 'off' && 'Location sharing is off. Without fresh locations you stop receiving requests after 10 minutes.'}
        {mode === 'sim' && 'SIMULATED: the ambulance drives in a straight line to the pickup, then to the confirmed hospital (sped up for the demo). Not real GPS.'}
        {mode === 'gps' && (sharing.waitingForFix ? 'Waiting for the first GPS fix...' : 'Using this device\'s GPS (works only inside the Jaipur demo area).')}
        {sharing.lastSentAt && ` Last sent ${sharing.lastSentAt.toLocaleTimeString()}.`}
        {eta && ` ETA to ${eta.target === 'PICKUP' ? 'pickup' : 'hospital'}: about ${eta.minutes} min${eta.method === 'STRAIGHT_LINE_ESTIMATE' ? ' (estimate)' : ''}.`}
      </p>
      <ErrorBanner error={sharing.error} />
    </section>
  );
}

// Driver dashboard: availability, location sharing, incoming request (2-minute countdown) and the current mission.
export default function DriverDashboardPage() {
  const [state, setState] = useState({ loading: true, error: null, data: null, serviceArea: null });
  const [action, setAction] = useState({ busy: null, error: null, notice: null });

  const load = useCallback(async () => {
    try {
      const [data, serviceArea] = await Promise.all([driverApi.fetchDashboard(), fetchServiceArea()]);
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
    ['driver:request', 'driver:request-withdrawn', 'driver:mission-cancelled', 'driver:mission-completed', 'driver:hospital-update', 'emergency:status'],
    (name) => {
      if (name === 'driver:request-withdrawn') setAction((a) => ({ ...a, notice: 'The request was withdrawn (time ran out or the patient cancelled).' }));
      if (name === 'driver:mission-cancelled') setAction((a) => ({ ...a, notice: 'The patient cancelled your mission. You are available again.' }));
      if (name === 'driver:mission-completed') setAction((a) => ({ ...a, notice: 'The hospital confirmed the handover. Mission complete - you are available again.' }));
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
    } catch (error) {
      setAction({ busy: null, error, notice: null });
      load();
    }
  };

  const [locationMode, setLocationMode] = useState(() => localStorage.getItem(LOCATION_MODE_KEY) ?? 'off');
  const chooseMode = (mode) => {
    localStorage.setItem(LOCATION_MODE_KEY, mode);
    setLocationMode(mode);
  };
  // Each accepted update moves "You" on the map and refreshes the ETA without reloading the whole dashboard.
  const sharing = useLocationSharing({
    mode: locationMode,
    ambulance: state.data?.ambulance,
    mission: state.data?.mission,
    onUpdate: (result) =>
      setState((s) =>
        s.data?.ambulance
          ? {
              ...s,
              data: {
                ...s.data,
                ambulance: { ...s.data.ambulance, location: result.location, lastLocationAt: result.lastLocationAt, locationSource: result.locationSource },
                mission: s.data.mission && result.eta ? { ...s.data.mission, eta: result.eta } : s.data.mission,
              },
            }
          : s,
      ),
  });

  if (state.loading) return <Spinner label="Loading your dashboard..." />;
  if (!state.data) return <ErrorBanner error={state.error} onRetry={load} />;

  const { ambulance, request, mission, serverNow } = state.data;
  const focus = mission?.pickup ?? request?.pickup ?? ambulance?.location;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Driver dashboard</h1>
      {!ambulance ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-800">No ambulance is linked to this account.</p>
      ) : (
        <AmbulanceCard ambulance={ambulance} busy={action.busy === 'availability'} onToggle={(available) => run('availability', () => driverApi.setAvailability(available))} />
      )}

      {ambulance && <LocationCard mode={locationMode} onMode={chooseMode} sharing={sharing} onMission={Boolean(mission)} eta={mission?.eta} />}
      <ErrorBanner error={action.error} />
      {action.notice && <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{action.notice}</p>}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          {request && (
            <IncomingRequest
              key={request.expiresAt}
              request={request}
              serverNow={serverNow}
              busy={action.busy === 'accept' || action.busy === 'decline' ? action.busy : null}
              onAccept={() => run('accept', () => driverApi.acceptRequest(request.emergencyId))}
              onDecline={() => run('decline', () => driverApi.declineRequest(request.emergencyId))}
            />
          )}
          {mission && (
            <Mission
              mission={mission}
              busy={action.busy}
              onDashboard={(data) => setState((s) => ({ ...s, data }))}
              onStep={(status) => run(status, () => driverApi.updateMissionStatus(mission.emergencyId, status))}
            />
          )}
          {!request && !mission && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 text-slate-600">
              {ambulance?.status === 'AVAILABLE'
                ? 'Waiting for emergency requests. This page updates by itself when one arrives.'
                : 'You are offline. Go online to receive emergency requests.'}
            </section>
          )}
        </div>
        <div className="lg:col-span-2">
          {state.serviceArea && focus && (
            <JaipurMap serviceArea={{ ...state.serviceArea, center: focus }} className="h-80">
              {ambulance && (
                <CircleMarker center={[ambulance.location.lat, ambulance.location.lng]} radius={9} pathOptions={{ color: '#1e40af', fillColor: '#2563eb', fillOpacity: 0.9 }}>
                  <Tooltip permanent direction="top" offset={[0, -9]}>
                    You
                  </Tooltip>
                </CircleMarker>
              )}
              {(mission ?? request) && (
                <CircleMarker
                  center={[(mission ?? request).pickup.lat, (mission ?? request).pickup.lng]}
                  radius={10}
                  pathOptions={{ color: '#b91c1c', fillColor: '#dc2626', fillOpacity: 0.9 }}
                >
                  <Tooltip permanent direction="top" offset={[0, -10]}>
                    Pickup
                  </Tooltip>
                </CircleMarker>
              )}
              {mission?.hospitalAssignment?.location && ['AWAITING_ACK', 'ACKNOWLEDGED'].includes(mission.hospitalAssignment.status) && (
                <CircleMarker
                  center={[mission.hospitalAssignment.location.lat, mission.hospitalAssignment.location.lng]}
                  radius={10}
                  pathOptions={{ color: '#047857', fillColor: '#10b981', fillOpacity: 0.9 }}
                >
                  <Tooltip permanent direction="top" offset={[0, -10]}>
                    Hospital
                  </Tooltip>
                </CircleMarker>
              )}
            </JaipurMap>
          )}
        </div>
      </div>
    </div>
  );
}
