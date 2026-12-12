import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, Tooltip } from 'react-leaflet';
import { Link, useParams } from 'react-router-dom';
import {
  cancelEmergency,
  fetchAmbulanceOptions,
  fetchEmergency,
  fetchTimeline,
  searchAgain,
  selectAmbulance,
} from '../../api/emergencies.js';
import { fetchServiceArea } from '../../api/meta.js';
import JaipurMap from '../../components/map/JaipurMap.jsx';
import AmbulanceOptionCard from '../../components/patient/AmbulanceOptionCard.jsx';
import {
  AssignedAmbulance,
  FinalState,
  FindingNext,
  NoAmbulance,
  WaitingForDriver,
} from '../../components/patient/StatusPanels.jsx';
import Timeline from '../../components/patient/Timeline.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useSocketEvents } from '../../realtime/socket.js';
import { readTrackingToken, trackingUrl } from '../../utils/trackingToken.js';

const MISSION_STATUSES = new Set(['ACCEPTED', 'EN_ROUTE_TO_PICKUP', 'AT_PICKUP', 'PATIENT_ONBOARD', 'EN_ROUTE_TO_HOSPITAL', 'AT_HOSPITAL']);
const CANCELLABLE = new Set(['SEARCHING', 'AMBULANCE_REQUESTED', 'NO_AMBULANCE_AVAILABLE', 'ACCEPTED', 'EN_ROUTE_TO_PICKUP', 'AT_PICKUP']);
const TERMINAL = new Set(['COMPLETED', 'CANCELLED']);
const POLL_MS = 15000; // safety net if a live update is missed

function TrackingLinkBox({ publicId, token }) {
  const [copied, setCopied] = useState(false);
  const url = trackingUrl(publicId, token);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
      <p className="font-medium text-amber-900">Keep this private link to follow your request</p>
      <p className="mt-1 text-amber-800">Anyone with this link can see the request, so share it only with family.</p>
      <div className="mt-2 flex gap-2">
        <input readOnly value={url} className="min-w-0 flex-1 rounded-md border border-amber-200 bg-white px-2 py-1 text-xs" onFocus={(e) => e.target.select()} />
        <button type="button" onClick={copy} className="rounded-md bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-700">
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

const marker = (color) => ({ color, fillColor: color, fillOpacity: 0.85 });

// Patient's private page for one emergency: choose an ambulance, then follow the request live.
export default function TrackPage() {
  const { publicId } = useParams();
  const token = useMemo(() => readTrackingToken(publicId), [publicId]);
  const [base, setBase] = useState({ loading: true, error: null, emergency: null, serviceArea: null, timeline: [] });
  const [opts, setOpts] = useState({ loading: false, error: null, data: null });
  const [action, setAction] = useState({ busy: null, error: null });
  const [hovered, setHovered] = useState(null);
  const serviceAreaRef = useRef(null);

  const loadOptions = useCallback(async () => {
    setOpts((o) => ({ ...o, loading: true, error: null }));
    try {
      setOpts({ loading: false, error: null, data: await fetchAmbulanceOptions(publicId, token) });
    } catch (error) {
      setOpts({ loading: false, error, data: null });
    }
  }, [publicId, token]);

  // Reloads everything from the API (REST is the source of truth; sockets only tell us to reload).
  const reload = useCallback(
    async ({ quiet = false } = {}) => {
      if (!token) return;
      if (!quiet) setBase((b) => ({ ...b, loading: !b.emergency, error: null }));
      try {
        serviceAreaRef.current ??= fetchServiceArea(); // loaded once
        const [emergency, timeline, serviceArea] = await Promise.all([
          fetchEmergency(publicId, token),
          fetchTimeline(publicId, token),
          serviceAreaRef.current,
        ]);
        setBase({ loading: false, error: null, emergency, serviceArea, timeline });
        if (emergency.status === 'SEARCHING' && emergency.attemptsThisRound === 0) loadOptions();
      } catch (error) {
        serviceAreaRef.current = null; // retry it next time
        setBase((b) => ({ ...b, loading: false, error }));
      }
    },
    [publicId, token, loadOptions],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  // Live updates: join this request's room (token checked by the server) and reload on every change.
  useSocketEvents(
    ['emergency:status', 'ambulance:location'],
    (name, payload) => {
      if (payload?.publicId !== publicId) return;
      if (name === 'emergency:status') {
        reload({ quiet: true });
        return;
      }
      // Live position: move the ambulance marker and update the ETA without reloading everything.
      setBase((b) => {
        const assigned = b.emergency?.assigned;
        if (!assigned?.ambulance) return b;
        return {
          ...b,
          emergency: {
            ...b.emergency,
            eta: payload.eta ?? b.emergency.eta,
            assigned: { ...assigned, ambulance: { ...assigned.ambulance, location: { lat: payload.lat, lng: payload.lng }, locationSource: payload.source } },
          },
        };
      });
    },
    (socket) => {
      if (!token) return;
      socket.emit('emergency:subscribe', { publicId, token });
      reload({ quiet: true });
    },
  );

  const status = base.emergency?.status;
  useEffect(() => {
    if (!status || TERMINAL.has(status)) return undefined;
    const id = setInterval(() => reload({ quiet: true }), POLL_MS);
    return () => clearInterval(id);
  }, [status, reload]);

  const run = async (name, fn) => {
    setAction({ busy: name, error: null });
    try {
      const emergency = await fn();
      setBase((b) => ({ ...b, emergency }));
      setAction({ busy: null, error: null });
      reload({ quiet: true });
    } catch (error) {
      setAction({ busy: null, error });
      if (error.code === 'AMBULANCE_UNAVAILABLE') loadOptions();
      reload({ quiet: true });
    }
  };

  const requestAmbulance = (option) => run(`select:${option.ambulanceId}`, () => selectAmbulance(publicId, token, option.ambulanceId));
  const retry = () => run('search', async () => {
    const emergency = await searchAgain(publicId, token);
    loadOptions();
    return emergency;
  });
  const cancel = () => {
    if (!window.confirm('Cancel this ambulance request?')) return;
    run('cancel', () => cancelEmergency(publicId, token, 'Cancelled by patient'));
  };

  if (!token) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold">Tracking link incomplete</h1>
        <p className="mt-2 text-slate-600">
          Open the full private link you received when you made the request (it ends with <code>#t=...</code>).
        </p>
        <Link to="/" className="mt-4 inline-block text-red-700 underline">
          Make a new request
        </Link>
      </div>
    );
  }

  if (base.loading) return <Spinner label="Loading your request..." />;
  if (!base.emergency) return <ErrorBanner error={base.error} onRetry={() => reload()} />;

  const { emergency, serviceArea } = base;
  const options = opts.data?.options ?? [];
  const choosing = emergency.status === 'SEARCHING' && emergency.attemptsThisRound === 0;
  const canCancel = CANCELLABLE.has(emergency.status);

  let panel;
  if (choosing) {
    panel = (
      <>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Nearby ambulances (fastest first)</h2>
          <button type="button" onClick={loadOptions} disabled={opts.loading} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-60">
            {opts.loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
        {opts.loading && !opts.data && <Spinner label="Finding nearby ambulances..." />}
        <ErrorBanner error={opts.error} onRetry={loadOptions} />
        {opts.data && options.length === 0 && <NoAmbulance reason={opts.data.meta.emptyReason} onRetry={loadOptions} busy={opts.loading} />}
        {options.length > 0 && (
          <>
            <p className="text-sm text-slate-600">Choose one. Its driver gets 2 minutes to accept; if not, we ask the next one for you.</p>
            <ul className="space-y-3">
              {options.map((option) => (
                <AmbulanceOptionCard
                  key={option.ambulanceId}
                  option={option}
                  highlighted={hovered === option.ambulanceId}
                  onHover={setHovered}
                  onRequest={requestAmbulance}
                  busy={action.busy === `select:${option.ambulanceId}`}
                  disabled={Boolean(action.busy)}
                />
              ))}
            </ul>
            <p className="text-xs text-slate-500">
              Travel times come from OpenStreetMap road routing (public OSRM demo server). When it is unavailable, times are
              estimated from straight-line distance and marked as an estimate.
            </p>
          </>
        )}
      </>
    );
  } else if (emergency.status === 'SEARCHING') {
    panel = <FindingNext />;
  } else if (emergency.status === 'AMBULANCE_REQUESTED' && emergency.request) {
    panel = <WaitingForDriver key={emergency.request.expiresAt} emergency={emergency} onCancel={cancel} busy={action.busy === 'cancel'} />;
  } else if (emergency.status === 'NO_AMBULANCE_AVAILABLE') {
    panel = <NoAmbulance reason={null} onRetry={retry} busy={action.busy === 'search'} onCancel={cancel} cancelBusy={action.busy === 'cancel'} />;
  } else if (MISSION_STATUSES.has(emergency.status)) {
    panel = <AssignedAmbulance emergency={emergency} onCancel={cancel} busy={action.busy === 'cancel'} canCancel={canCancel} />;
  } else {
    panel = <FinalState emergency={emergency} />;
  }

  const requested = emergency.request?.ambulance;
  const assigned = emergency.assigned?.ambulance;

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <p className="text-sm text-slate-500">Request {emergency.publicId}</p>
          <h1 className="text-2xl font-bold">{emergency.statusLabel}</h1>
          <p className="mt-1 text-slate-600">
            {emergency.categoryLabel} · {emergency.patientCount} patient{emergency.patientCount === 1 ? '' : 's'} · {emergency.patientName}
          </p>
          {emergency.pickup.address && <p className="text-sm text-slate-500">Pickup: {emergency.pickup.address}</p>}
        </div>
        <a href="tel:112" className="rounded-lg border border-red-300 px-4 py-2 font-medium text-red-700 hover:bg-red-50">
          Call 112
        </a>
      </section>

      {!TERMINAL.has(emergency.status) && <TrackingLinkBox publicId={emergency.publicId} token={token} />}

      <section className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-3 lg:col-span-3">
          <ErrorBanner error={action.error} />
          {panel}
        </div>

        <div className="space-y-4 lg:col-span-2">
          <JaipurMap serviceArea={{ ...serviceArea, center: { lat: emergency.pickup.lat, lng: emergency.pickup.lng } }} className="h-80 lg:h-[28rem]">
            <CircleMarker center={[emergency.pickup.lat, emergency.pickup.lng]} radius={10} pathOptions={marker('#dc2626')}>
              <Tooltip permanent direction="top" offset={[0, -10]}>
                You
              </Tooltip>
            </CircleMarker>
            {choosing &&
              options.map((o) => (
                <CircleMarker key={o.ambulanceId} center={[o.location.lat, o.location.lng]} radius={hovered === o.ambulanceId ? 11 : 8} pathOptions={marker('#2563eb')}>
                  <Tooltip direction="top" permanent={hovered === o.ambulanceId}>
                    #{o.rank} {o.registrationNumber} · ~{o.etaMinutes} min
                  </Tooltip>
                </CircleMarker>
              ))}
            {emergency.hospital?.location && MISSION_STATUSES.has(emergency.status) && (
              <CircleMarker center={[emergency.hospital.location.lat, emergency.hospital.location.lng]} radius={10} pathOptions={marker('#059669')}>
                <Tooltip permanent direction="top" offset={[0, -10]}>
                  Hospital
                </Tooltip>
              </CircleMarker>
            )}
            {[requested, assigned].filter(Boolean).map((a) => (
              <CircleMarker key={a.registrationNumber} center={[a.location.lat, a.location.lng]} radius={10} pathOptions={marker('#2563eb')}>
                <Tooltip permanent direction="top" offset={[0, -10]}>
                  {a.registrationNumber}
                </Tooltip>
              </CircleMarker>
            ))}
          </JaipurMap>
          <Timeline entries={base.timeline} />
        </div>
      </section>
    </div>
  );
}

