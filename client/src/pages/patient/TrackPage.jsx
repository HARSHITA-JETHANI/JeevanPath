import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleMarker, Tooltip } from 'react-leaflet';
import { Link, useParams } from 'react-router-dom';
import { fetchAmbulanceOptions, fetchEmergency, fetchTimeline } from '../../api/emergencies.js';
import { fetchServiceArea } from '../../api/meta.js';
import JaipurMap from '../../components/map/JaipurMap.jsx';
import AmbulanceOptionCard from '../../components/patient/AmbulanceOptionCard.jsx';
import Timeline from '../../components/patient/Timeline.jsx';
import ErrorBanner from '../../components/ui/ErrorBanner.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { EMPTY_REASON_TEXT } from '../../utils/format.js';
import { readTrackingToken, trackingUrl } from '../../utils/trackingToken.js';

const OPTION_STATUSES = new Set(['SEARCHING', 'NO_AMBULANCE_AVAILABLE']);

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

function NoAmbulance({ reason, onRetry }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-5">
      <p className="text-lg font-semibold text-red-800">{EMPTY_REASON_TEXT[reason] ?? 'No suitable ambulance is available right now.'}</p>
      <p className="mt-1 text-red-700">Please call the national emergency number now. You can also search again in a moment.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <a href="tel:112" className="rounded-lg bg-red-600 px-5 py-2.5 text-lg font-bold text-white hover:bg-red-700">
          Call 112
        </a>
        <button type="button" onClick={onRetry} className="rounded-lg border border-red-300 bg-white px-4 py-2.5 font-medium text-red-700 hover:bg-red-100">
          Search again
        </button>
      </div>
    </div>
  );
}

// Patient's private page for one emergency. Stage 2: request summary + ranked ambulance options.
// Stage 4 adds choosing an ambulance and the live status; Stage 6 adds live tracking on the map.
export default function TrackPage() {
  const { publicId } = useParams();
  const token = useMemo(() => readTrackingToken(publicId), [publicId]);
  const [base, setBase] = useState({ loading: true, error: null, emergency: null, serviceArea: null, timeline: [] });
  const [opts, setOpts] = useState({ loading: false, error: null, data: null });
  const [hovered, setHovered] = useState(null);

  const loadOptions = useCallback(async () => {
    setOpts((o) => ({ ...o, loading: true, error: null }));
    try {
      setOpts({ loading: false, error: null, data: await fetchAmbulanceOptions(publicId, token) });
    } catch (error) {
      setOpts({ loading: false, error, data: null });
    }
  }, [publicId, token]);

  const load = useCallback(async () => {
    if (!token) return;
    setBase((b) => ({ ...b, loading: true, error: null }));
    try {
      const [emergency, serviceArea, timeline] = await Promise.all([
        fetchEmergency(publicId, token),
        fetchServiceArea(),
        fetchTimeline(publicId, token),
      ]);
      setBase({ loading: false, error: null, emergency, serviceArea, timeline });
      if (OPTION_STATUSES.has(emergency.status)) loadOptions();
    } catch (error) {
      setBase((b) => ({ ...b, loading: false, error }));
    }
  }, [publicId, token, loadOptions]);

  useEffect(() => {
    load();
  }, [load]);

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
  if (base.error) return <ErrorBanner error={base.error} onRetry={load} />;

  const { emergency, serviceArea } = base;
  const options = opts.data?.options ?? [];
  const showOptions = OPTION_STATUSES.has(emergency.status);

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

      <TrackingLinkBox publicId={emergency.publicId} token={token} />

      <section className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-3 lg:col-span-3">
          {showOptions ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Nearby ambulances (fastest first)</h2>
                <button type="button" onClick={loadOptions} disabled={opts.loading} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-60">
                  {opts.loading ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>
              {opts.loading && !opts.data && <Spinner label="Finding nearby ambulances..." />}
              <ErrorBanner error={opts.error} onRetry={loadOptions} />
              {opts.data && options.length === 0 && <NoAmbulance reason={opts.data.meta.emptyReason} onRetry={loadOptions} />}
              {options.length > 0 && (
                <>
                  <ul className="space-y-3">
                    {options.map((option) => (
                      <AmbulanceOptionCard key={option.ambulanceId} option={option} highlighted={hovered === option.ambulanceId} onHover={setHovered} />
                    ))}
                  </ul>
                  <p className="text-xs text-slate-500">
                    Travel times come from OpenStreetMap road routing (public OSRM demo server). When it is unavailable, times are
                    estimated from straight-line distance and marked as an estimate.
                  </p>
                </>
              )}
            </>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-slate-600">
              Live status updates for this request are added in a later development stage.
            </div>
          )}
        </div>

        <div className="space-y-4 lg:col-span-2">
          <JaipurMap serviceArea={{ ...serviceArea, center: { lat: emergency.pickup.lat, lng: emergency.pickup.lng } }} className="h-80 lg:h-[28rem]">
            <CircleMarker center={[emergency.pickup.lat, emergency.pickup.lng]} radius={10} pathOptions={{ color: '#b91c1c', fillColor: '#dc2626', fillOpacity: 0.9 }}>
              <Tooltip permanent direction="top" offset={[0, -10]}>
                You
              </Tooltip>
            </CircleMarker>
            {options.map((o) => (
              <CircleMarker
                key={o.ambulanceId}
                center={[o.location.lat, o.location.lng]}
                radius={hovered === o.ambulanceId ? 11 : 8}
                pathOptions={{ color: '#1e40af', fillColor: '#2563eb', fillOpacity: 0.85 }}
              >
                <Tooltip direction="top" permanent={hovered === o.ambulanceId}>
                  #{o.rank} {o.registrationNumber} · ~{o.etaMinutes} min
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
