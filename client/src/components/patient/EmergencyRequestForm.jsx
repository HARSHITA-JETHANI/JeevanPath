import { useEffect, useRef, useState } from 'react';
import { geocodeAddress } from '../../api/meta.js';
import JaipurMap from '../map/JaipurMap.jsx';
import PickupPicker from '../map/PickupPicker.jsx';
import ErrorBanner from '../ui/ErrorBanner.jsx';
import { isInsideServiceArea } from '../../utils/format.js';

// Patient request form. These checks only give quick feedback in the browser;
// the server validates everything again (CZ-3) and the database rejects invalid data.
const INITIAL = { category: '', pickup: null, address: '', patientName: '', phoneDigits: '', patientCount: 1, additionalInfo: '' };

function checkForm(form, serviceArea) {
  const errors = {};
  if (!form.category) errors.category = 'Choose what kind of emergency it is.';
  if (!form.pickup) errors.pickup = 'Set the pickup point: use your location, type a Jaipur address, or tap the map.';
  else if (!isInsideServiceArea(form.pickup, serviceArea)) errors.pickup = 'The pickup point must be inside Jaipur (red box).';
  const name = form.patientName.trim();
  if (name.length < 2 || name.length > 80) errors.patientName = 'Enter a name (2-80 characters).';
  if (!/^[6-9]\d{9}$/.test(form.phoneDigits)) errors.phoneDigits = 'Enter a 10-digit Indian mobile number.';
  const count = Number(form.patientCount);
  if (!Number.isInteger(count) || count < 1 || count > 10) errors.patientCount = 'Number of patients must be 1-10.';
  return errors;
}

const FieldError = ({ message }) => (message ? <p className="mt-1 text-sm text-red-700">{message}</p> : null);

export default function EmergencyRequestForm({ serviceArea, categories, onSubmit, submitting, submitError }) {
  const [form, setForm] = useState(INITIAL);
  const [errors, setErrors] = useState({});
  const [gps, setGps] = useState({ busy: false, message: '' });
  // Typed address -> map point. `via` on the pickup says where it came from: 'gps', 'address' or 'map'.
  const [search, setSearch] = useState({ busy: false, message: '', results: [] });
  const searchId = useRef(0);

  const update = (field, value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  /** Looks the address up (Jaipur only) and uses the best match as the pickup point. Returns the point or null. */
  const findAddress = async (text) => {
    const query = text.trim();
    if (query.length < 3) return null;
    const id = ++searchId.current;
    setSearch({ busy: true, message: '', results: [] });
    try {
      const results = await geocodeAddress(query);
      if (id !== searchId.current) return null; // a newer search started
      if (!results.length) {
        setSearch({ busy: false, message: 'No place with that name found in Jaipur. Try a nearby landmark, or tap the map.', results: [] });
        return null;
      }
      const [best] = results;
      const point = { lat: best.lat, lng: best.lng, source: 'MANUAL', via: 'address', pan: true };
      update('pickup', point);
      setSearch({ busy: false, message: `Found: ${best.label}`, results });
      return point;
    } catch (error) {
      if (id === searchId.current) setSearch({ busy: false, message: error.message, results: [] });
      return null;
    }
  };

  // Search automatically a moment after typing stops - unless the point was set by GPS or a map tap.
  const via = form.pickup?.via;
  useEffect(() => {
    if (form.address.trim().length < 4 || via === 'gps' || via === 'map') return undefined;
    const timer = setTimeout(() => findAddress(form.address), 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.address]);

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setGps({ busy: false, message: 'This browser cannot share its location. Tap the map instead.' });
      return;
    }
    setGps({ busy: true, message: '' });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { lat: Number(position.coords.latitude.toFixed(6)), lng: Number(position.coords.longitude.toFixed(6)) };
        if (!isInsideServiceArea(point, serviceArea)) {
          setGps({
            busy: false,
            message: 'Your device says you are outside Jaipur, and JeevanPath only covers Jaipur. Type your Jaipur address below, or tap the map.',
          });
          return;
        }
        update('pickup', { ...point, source: 'GPS', via: 'gps' });
        setGps({ busy: false, message: `Location found (accuracy about ${Math.round(position.coords.accuracy)} m).` });
      },
      () => setGps({ busy: false, message: 'Could not get your location. Allow location access, or tap the map.' }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    // Typed an address but the search has not finished (or not run): look it up now instead of asking for a tap.
    const pickup = form.pickup ?? (form.address.trim().length >= 3 ? await findAddress(form.address) : null);
    const found = checkForm({ ...form, pickup }, serviceArea);
    setErrors(found);
    if (Object.keys(found).length) return;
    onSubmit({
      patientName: form.patientName.trim(),
      phone: `+91${form.phoneDigits}`,
      category: form.category,
      patientCount: Number(form.patientCount),
      additionalInfo: form.additionalInfo.trim(),
      pickup: { lat: pickup.lat, lng: pickup.lng, address: form.address.trim(), source: pickup.source },
    });
  };

  const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200';

  return (
    <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-3">
        <fieldset>
          <legend className="mb-2 font-semibold">1. What is the emergency?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {categories.map((c) => (
              <label
                key={c.key}
                className={`cursor-pointer rounded-lg border p-3 ${form.category === c.key ? 'border-red-500 bg-red-50 ring-2 ring-red-200' : 'border-slate-200 bg-white hover:border-slate-300'}`}
              >
                <input type="radio" name="category" value={c.key} checked={form.category === c.key} onChange={() => update('category', c.key)} className="sr-only" />
                <span className="block font-medium">{c.label}</span>
                <span className="block text-sm text-slate-500">{c.description}</span>
              </label>
            ))}
          </div>
          <FieldError message={errors.category} />
          <p className="mt-2 text-xs text-slate-500">This only helps find a suitable ambulance. It is not a medical diagnosis.</p>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="mb-2 font-semibold">2. Patient and contact</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Patient name</span>
              <input className={input} value={form.patientName} onChange={(e) => update('patientName', e.target.value)} maxLength={80} autoComplete="name" />
              <FieldError message={errors.patientName} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Mobile number</span>
              <div className="flex">
                <span className="rounded-l-lg border border-r-0 border-slate-300 bg-slate-100 px-3 py-2 text-slate-600">+91</span>
                <input
                  className={`${input} rounded-l-none`}
                  value={form.phoneDigits}
                  onChange={(e) => update('phoneDigits', e.target.value.replace(/\D/g, '').slice(0, 10))}
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="98xxxxxxxx"
                />
              </div>
              <FieldError message={errors.phoneDigits} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Number of patients</span>
              <input type="number" min={1} max={10} className={input} value={form.patientCount} onChange={(e) => update('patientCount', e.target.value)} />
              <FieldError message={errors.patientCount} />
            </label>

          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Anything the crew should know? (optional)</span>
            <textarea className={input} rows={2} value={form.additionalInfo} onChange={(e) => update('additionalInfo', e.target.value)} maxLength={500} />
          </label>
        </fieldset>
      </div>

      <div className="space-y-3 lg:col-span-2">
        <p className="font-semibold">3. Pickup location</p>
        <button
          type="button"
          onClick={useMyLocation}
          disabled={gps.busy}
          className="w-full rounded-lg border border-red-300 bg-white px-4 py-2 font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
        >
          {gps.busy ? 'Finding your location...' : 'Use my current location'}
        </button>
        {gps.message && <p className="text-sm text-slate-600">{gps.message}</p>}

        <label className="block text-sm">
          <span className="mb-1 block font-medium">Or type the pickup address / landmark in Jaipur</span>
          <div className="flex gap-2">
            <input
              className={input}
              value={form.address}
              onChange={(e) => {
                update('address', e.target.value);
                if (via === 'map') update('pickup', null); // typing a new address replaces an earlier map tap
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  findAddress(form.address);
                }
              }}
              maxLength={200}
              placeholder="e.g. Hawa Mahal, MI Road, SMS Hospital"
            />
            <button
              type="button"
              onClick={() => findAddress(form.address)}
              disabled={search.busy || form.address.trim().length < 3}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium hover:bg-slate-100 disabled:opacity-50"
            >
              {search.busy ? 'Finding...' : 'Find'}
            </button>
          </div>
        </label>
        {search.message && <p className="text-sm text-slate-600">{search.message}</p>}
        {search.results.length > 1 && via === 'address' && (
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-600">Not the right place? Choose another match</summary>
            <ul className="mt-1 space-y-1">
              {search.results.slice(1).map((r) => (
                <li key={`${r.lat},${r.lng}`}>
                  <button
                    type="button"
                    className="text-left text-red-700 underline"
                    onClick={() => {
                      update('pickup', { lat: r.lat, lng: r.lng, source: 'MANUAL', via: 'address', pan: true });
                      setSearch((s) => ({ ...s, message: `Found: ${r.label}` }));
                    }}
                  >
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        <p className="text-sm text-slate-500">You can also tap the map to place or adjust the pickup point.</p>
        <JaipurMap serviceArea={serviceArea} className="h-72 lg:h-80">
          <PickupPicker value={form.pickup} onPick={(point) => update('pickup', { ...point, source: 'MANUAL', via: 'map' })} />
        </JaipurMap>
        {form.pickup && (
          <p className="text-xs text-slate-500">
            {{ gps: 'From your device location', address: 'From the address you typed', map: 'Chosen on the map' }[form.pickup.via] ?? 'Pickup point'}:{' '}
            {form.pickup.lat.toFixed(5)}, {form.pickup.lng.toFixed(5)}
          </p>
        )}
        <FieldError message={errors.pickup} />

        <ErrorBanner error={submitError} />
        <button type="submit" disabled={submitting} className="w-full rounded-lg bg-red-600 px-4 py-3 text-lg font-semibold text-white shadow hover:bg-red-700 disabled:opacity-60">
          {submitting ? 'Sending...' : 'Find ambulances'}
        </button>
      </div>
    </form>
  );
}
