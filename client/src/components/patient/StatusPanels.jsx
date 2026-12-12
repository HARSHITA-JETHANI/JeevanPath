import { formatCountdown, useCountdown } from '../../hooks/useCountdown.js';
import { EMPTY_REASON_TEXT } from '../../utils/format.js';

const MISSION_STEPS = [
  ['ACCEPTED', 'Ambulance assigned'],
  ['EN_ROUTE_TO_PICKUP', 'On the way to you'],
  ['AT_PICKUP', 'Arrived at pickup'],
  ['PATIENT_ONBOARD', 'Patient on board'],
  ['EN_ROUTE_TO_HOSPITAL', 'On the way to hospital'],
  ['AT_HOSPITAL', 'At the hospital'],
];

const CallButton = ({ big }) => (
  <a href="tel:112" className={`rounded-lg bg-red-600 font-bold text-white hover:bg-red-700 ${big ? 'px-5 py-2.5 text-lg' : 'px-4 py-2'}`}>
    Call 112
  </a>
);

export function CancelButton({ onCancel, busy }) {
  return (
    <button
      type="button"
      onClick={onCancel}
      disabled={busy}
      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
    >
      {busy ? 'Cancelling...' : 'Cancel request'}
    </button>
  );
}

/** AMBULANCE_REQUESTED: one driver is being asked; countdown from the server's stored deadline. */
export function WaitingForDriver({ emergency, onCancel, busy }) {
  const { request, serverNow, attemptsThisRound } = emergency;
  const secondsLeft = useCountdown(request.expiresAt, serverNow);
  const total = 120;
  const percent = secondsLeft == null ? 0 : Math.min(100, (secondsLeft / total) * 100);

  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-5">
      <p className="text-sm font-medium text-blue-800">{attemptsThisRound > 0 ? 'Asked the next nearest ambulance automatically' : 'Request sent'}</p>
      <p className="mt-1 text-xl font-bold text-slate-900">
        Waiting for {request.ambulance?.registrationNumber ?? 'the ambulance'} to respond
      </p>
      <p className="text-sm text-slate-600">
        {request.ambulance?.vehicleLevel} - {request.ambulance?.vehicleLevelLabel}
        {request.etaMinutes != null && ` · about ${request.etaMinutes} min away`}
      </p>
      <div className="mt-4 flex items-center gap-4">
        <span className="font-mono text-3xl font-bold text-blue-900" aria-live="polite">
          {secondsLeft == null ? '--:--' : formatCountdown(secondsLeft)}
        </span>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-blue-100">
          <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <p className="mt-3 text-sm text-slate-600">
        If the driver does not answer in time or says no, JeevanPath automatically asks the next nearest suitable ambulance.
      </p>
      <div className="mt-4">
        <CancelButton onCancel={onCancel} busy={busy} />
      </div>
    </div>
  );
}

/** The system is between two drivers (after a decline/timeout). Usually lasts a second or two. */
export function FindingNext() {
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-blue-900">
      <p className="font-semibold">Finding the next nearest ambulance...</p>
      <p className="text-sm">The previous driver could not take this request.</p>
    </div>
  );
}

export function NoAmbulance({ reason, onRetry, busy, onCancel, cancelBusy }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-5">
      <p className="text-lg font-semibold text-red-800">{EMPTY_REASON_TEXT[reason] ?? 'No suitable ambulance is available right now.'}</p>
      <p className="mt-1 text-red-700">Please call the national emergency number now. You can also search again in a moment.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <CallButton big />
        <button
          type="button"
          onClick={onRetry}
          disabled={busy}
          className="rounded-lg border border-red-300 bg-white px-4 py-2.5 font-medium text-red-700 hover:bg-red-100 disabled:opacity-60"
        >
          {busy ? 'Searching...' : 'Search again'}
        </button>
        {onCancel && <CancelButton onCancel={onCancel} busy={cancelBusy} />}
      </div>
    </div>
  );
}

/** ACCEPTED ... AT_HOSPITAL: who is coming, how to reach them, and progress. */
export function AssignedAmbulance({ emergency, onCancel, busy, canCancel }) {
  const { assigned, status } = emergency;
  const currentIndex = MISSION_STEPS.findIndex(([key]) => key === status);
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
      <p className="text-sm font-medium text-emerald-800">Ambulance assigned</p>
      <p className="mt-1 text-xl font-bold text-slate-900">{assigned?.ambulance?.registrationNumber}</p>
      <p className="text-sm text-slate-600">
        {assigned?.ambulance?.vehicleLevelLabel} · {assigned?.ambulance?.operatorName}
      </p>
      {assigned?.driver && (
        <p className="mt-2 text-sm">
          Driver: <span className="font-medium">{assigned.driver.name}</span> ·{' '}
          <a className="text-emerald-800 underline" href={`tel:${assigned.driver.phone}`}>
            {assigned.driver.phone}
          </a>
        </p>
      )}
      {emergency.eta ? (
        <p className="mt-2 text-lg font-bold text-emerald-900" aria-live="polite">
          {emergency.eta.target === 'PICKUP' ? 'Arriving in' : 'At the hospital in'} about {emergency.eta.minutes} min
          <span className="ml-1 text-xs font-normal text-slate-600">
            ({emergency.eta.method === 'STRAIGHT_LINE_ESTIMATE' ? 'estimate' : 'road route'}, updated{' '}
            {new Date(emergency.eta.computedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
          </span>
        </p>
      ) : (
        assigned?.etaMinutesAtAcceptance != null &&
        status === 'ACCEPTED' && <p className="text-sm text-slate-600">Expected in about {assigned.etaMinutesAtAcceptance} min (when accepted).</p>
      )}
      {assigned?.ambulance?.locationSource === 'SIMULATED' && (
        <p className="text-xs text-slate-500">Ambulance position is simulated for this demo.</p>
      )}
      {emergency.hospital && (
        <p className="mt-2 rounded-lg bg-white/70 p-2 text-sm">
          Hospital: <span className="font-medium">{emergency.hospital.name}</span>
          {emergency.hospital.status === 'ACKNOWLEDGED' ? ' - ready for you' : ' - waiting for the hospital to confirm'}
        </p>
      )}
      <ol className="mt-4 space-y-1.5 text-sm">
        {MISSION_STEPS.map(([key, label], index) => (
          <li key={key} className={`flex items-center gap-2 ${index <= currentIndex ? 'font-medium text-slate-900' : 'text-slate-400'}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${index < currentIndex ? 'bg-emerald-500' : index === currentIndex ? 'bg-red-600' : 'bg-slate-300'}`} />
            {label}
          </li>
        ))}
      </ol>
      {canCancel && (
        <div className="mt-4">
          <CancelButton onCancel={onCancel} busy={busy} />
        </div>
      )}
    </div>
  );
}

export function FinalState({ emergency }) {
  const cancelled = emergency.status === 'CANCELLED';
  return (
    <div className={`rounded-xl border p-5 ${cancelled ? 'border-slate-200 bg-white' : 'border-emerald-200 bg-emerald-50'}`}>
      <p className="text-lg font-semibold">
        {cancelled ? 'This request was cancelled.' : `The patient was handed over to ${emergency.hospital?.name ?? 'the hospital'}.`}
      </p>
      {cancelled && <p className="mt-1 text-sm text-slate-600">If you still need help, make a new request or call 112.</p>}
    </div>
  );
}
