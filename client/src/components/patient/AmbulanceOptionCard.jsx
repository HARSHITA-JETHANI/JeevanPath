import { formatKm, ROUTING_LABELS } from '../../utils/format.js';

const EQUIPMENT_LABELS = {
  OXYGEN: 'Oxygen',
  DEFIBRILLATOR: 'Defibrillator',
  CARDIAC_MONITOR: 'Cardiac monitor',
  VENTILATOR: 'Ventilator',
  SUCTION: 'Suction',
  SPINE_BOARD: 'Spine board',
  NEONATAL_INCUBATOR: 'Newborn incubator',
  WHEELCHAIR_LIFT: 'Wheelchair lift',
};

// One ranked ambulance option. "Request this ambulance" asks its driver (2 minutes to answer).
export default function AmbulanceOptionCard({ option, highlighted, onHover, onRequest, busy, disabled }) {
  const estimated = option.routingMethod !== 'OSRM';
  return (
    <li
      onMouseEnter={() => onHover?.(option.ambulanceId)}
      onMouseLeave={() => onHover?.(null)}
      className={`rounded-xl border bg-white p-4 shadow-sm ${highlighted ? 'border-red-400 ring-2 ring-red-100' : 'border-slate-200'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 font-bold text-white">{option.rank}</span>
          <div>
            <p className="font-semibold">{option.registrationNumber}</p>
            <p className="text-sm text-slate-600">
              {option.vehicleLevel} - {option.vehicleLevelLabel}
            </p>
            <p className="text-xs text-slate-500">{option.operatorName}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold text-slate-900">~{option.etaMinutes} min</p>
          <p className="text-sm text-slate-600">{formatKm(option.roadDistanceMeters)} by road</p>
          <p className={`mt-1 inline-block rounded px-2 py-0.5 text-xs ${estimated ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
            {ROUTING_LABELS[option.routingMethod] ?? option.routingMethod}
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Carries up to {option.patientCapacity} patient{option.patientCapacity === 1 ? '' : 's'} ·{' '}
        {option.equipment.map((e) => EQUIPMENT_LABELS[e] ?? e).join(', ')}
      </p>
      <button
        type="button"
        onClick={() => onRequest(option)}
        disabled={disabled || busy}
        className="mt-3 w-full rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        {busy ? 'Sending request...' : 'Request this ambulance'}
      </button>
    </li>
  );
}
