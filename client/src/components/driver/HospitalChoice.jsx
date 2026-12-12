import { useCallback, useEffect, useState } from 'react';
import * as driverApi from '../../api/driver.js';
import ErrorBanner from '../ui/ErrorBanner.jsx';

const EMPTY_TEXT = {
  NO_HOSPITAL_ACCEPTING: 'No nearby hospital is accepting emergencies right now.',
  NO_SPECIALTY_MATCH: 'No nearby hospital has the right specialty for this emergency.',
  NO_BEDS_AVAILABLE: 'Suitable hospitals nearby have no free beds of the needed type.',
  ALL_EXCLUDED: 'Every suitable hospital nearby has already said no.',
};

const STATUS_BOX = {
  AWAITING_ACK: ['border-blue-200 bg-blue-50 text-blue-900', 'Waiting for the hospital to confirm'],
  ACKNOWLEDGED: ['border-emerald-300 bg-emerald-100 text-emerald-900', 'Hospital is ready - bed reserved'],
  REJECTED: ['border-red-200 bg-red-50 text-red-900', 'Hospital could not take the patient'],
  WITHDRAWN: ['border-slate-200 bg-white text-slate-700', 'You withdrew this hospital'],
};

function Assignment({ assignment, onWithdraw, busy }) {
  const [style, title] = STATUS_BOX[assignment.status] ?? ['border-slate-200 bg-white', assignment.status];
  return (
    <div className={`rounded-lg border p-3 text-sm ${style}`}>
      <p className="font-semibold">{title}</p>
      <p>
        {assignment.name} ·{' '}
        <a className="underline" href={`tel:${assignment.phone}`}>
          {assignment.phone}
        </a>
      </p>
      {assignment.address && <p className="text-xs opacity-80">{assignment.address}</p>}
      {assignment.status === 'REJECTED' && assignment.rejectionReason && <p className="mt-1">Reason: {assignment.rejectionReason}</p>}
      {assignment.status === 'AWAITING_ACK' && (
        <button
          type="button"
          onClick={onWithdraw}
          disabled={busy}
          className="mt-2 rounded-md border border-blue-300 bg-white px-3 py-1 text-xs font-medium hover:bg-blue-100 disabled:opacity-60"
        >
          {busy ? 'Withdrawing...' : 'No answer? Choose another hospital'}
        </button>
      )}
    </div>
  );
}

/** The hospital part of the driver's mission: current choice, and the top suitable hospitals to choose from. */
export default function HospitalChoice({ mission, onDashboard }) {
  const [options, setOptions] = useState({ loading: false, error: null, data: null });
  const [action, setAction] = useState({ busy: null, error: null });
  const { emergencyId, canChooseHospital, hospitalAssignment } = mission;

  const loadOptions = useCallback(async () => {
    setOptions((o) => ({ ...o, loading: true, error: null }));
    try {
      setOptions({ loading: false, error: null, data: await driverApi.fetchHospitalOptions(emergencyId) });
    } catch (error) {
      setOptions({ loading: false, error, data: null });
    }
  }, [emergencyId]);

  // Load the list whenever choosing becomes possible (after accept, after a rejection or withdrawal).
  const rejectedCount = mission.rejectedHospitalCount;
  useEffect(() => {
    if (canChooseHospital) loadOptions();
  }, [canChooseHospital, rejectedCount, loadOptions]);

  const run = async (name, fn) => {
    setAction({ busy: name, error: null });
    try {
      onDashboard(await fn());
      setAction({ busy: null, error: null });
    } catch (error) {
      setAction({ busy: null, error });
      if (canChooseHospital) loadOptions();
    }
  };

  const hospitals = options.data?.hospitals ?? [];
  return (
    <div className="mt-5 space-y-3 border-t border-emerald-200 pt-4">
      <p className="font-semibold text-slate-900">Destination hospital</p>
      {hospitalAssignment && (
        <Assignment
          assignment={hospitalAssignment}
          busy={action.busy === 'withdraw'}
          onWithdraw={() => run('withdraw', () => driverApi.withdrawHospital(emergencyId))}
        />
      )}
      <ErrorBanner error={action.error} />

      {canChooseHospital && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600">Best suitable hospitals with free beds (best match first):</p>
            <button type="button" onClick={loadOptions} disabled={options.loading} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-60">
              {options.loading ? 'Checking...' : 'Refresh'}
            </button>
          </div>
          <ErrorBanner error={options.error} onRetry={loadOptions} />
          {options.loading && !options.data && <p className="text-sm text-slate-500">Checking hospitals and beds...</p>}
          {options.data && hospitals.length === 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {EMPTY_TEXT[options.data.meta.emptyReason] ?? 'No suitable hospital found.'} Call the hospital directly or contact your control room.
            </p>
          )}
          <ul className="space-y-2">
            {hospitals.map((h) => (
              <li key={h.hospitalId} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      #{h.rank} {h.name}
                    </p>
                    <p className="text-xs text-slate-500">{h.address}</p>
                  </div>
                  <p className="whitespace-nowrap text-right text-lg font-bold">~{h.etaMinutes} min</p>
                </div>
                <ul className="mt-1 flex flex-wrap gap-1">
                  {h.reasons.map((reason) => (
                    <li key={reason} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                      {reason}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => run(h.hospitalId, () => driverApi.chooseHospital(emergencyId, h.hospitalId))}
                  disabled={Boolean(action.busy)}
                  className="mt-2 w-full rounded-md bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {action.busy === h.hospitalId ? 'Sending...' : 'Send patient here'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!canChooseHospital && !hospitalAssignment && (
        <p className="text-sm text-slate-500">A hospital can be chosen until the patient is on board.</p>
      )}
    </div>
  );
}
