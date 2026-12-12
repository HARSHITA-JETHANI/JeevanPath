import { useEffect, useRef, useState } from 'react';
import { sendLocation } from '../api/driver.js';

// Sends the ambulance position to the server: every 5 s on a mission, every 60 s while waiting for requests.
//   mode 'gps'  - the phone's real GPS (navigator.geolocation). Works only inside the Jaipur demo area.
//   mode 'sim'  - SIMULATED driving for the demo: moves the ambulance in a straight line towards the pickup
//                 point, then towards the confirmed hospital, sped up so a demo takes about a minute.
//   mode 'off'  - nothing is sent.
// Every simulated update is stored and shown as "simulated", never as real GPS.

const MISSION_INTERVAL_MS = 5000;
const IDLE_INTERVAL_MS = 60000;
const SIM_MIN_STEP_M = 150;
const SIM_STEPS_TO_ARRIVE = 10;

const TO_PICKUP = ['ACCEPTED', 'EN_ROUTE_TO_PICKUP'];
const TO_HOSPITAL = ['PATIENT_ONBOARD', 'EN_ROUTE_TO_HOSPITAL'];

function metersBetween(a, b) {
  const kx = 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((b.lng - a.lng) * kx, (b.lat - a.lat) * 110540);
}

/** Where simulated driving heads now (null = stay where you are). */
export function simulationTarget(mission) {
  if (!mission) return null;
  if (TO_PICKUP.includes(mission.status)) return mission.pickup;
  const hospital = mission.hospitalAssignment;
  if (TO_HOSPITAL.includes(mission.status) && hospital?.location && ['AWAITING_ACK', 'ACKNOWLEDGED'].includes(hospital.status)) {
    return hospital.location;
  }
  return null;
}

function stepTowards(from, to) {
  const distance = metersBetween(from, to);
  const step = Math.max(SIM_MIN_STEP_M, distance / SIM_STEPS_TO_ARRIVE);
  if (distance <= step) return { lat: to.lat, lng: to.lng };
  const f = step / distance;
  return { lat: from.lat + (to.lat - from.lat) * f, lng: from.lng + (to.lng - from.lng) * f };
}

export function useLocationSharing({ mode, ambulance, mission, onUpdate }) {
  const [status, setStatus] = useState({ lastSentAt: null, error: null, waitingForFix: false });
  const missionRef = useRef(mission);
  const onUpdateRef = useRef(onUpdate);
  const simPosition = useRef(null);
  const gpsFix = useRef(null);
  missionRef.current = mission;
  onUpdateRef.current = onUpdate;

  const ambulanceLocation = ambulance?.location;
  const onMission = Boolean(mission);

  useEffect(() => {
    if (mode === 'off' || !ambulanceLocation) return undefined;
    let stopped = false;
    let watchId = null;

    const send = async (point, source) => {
      try {
        const result = await sendLocation({ lat: point.lat, lng: point.lng, source });
        if (stopped) return;
        if (result.accepted) {
          setStatus({ lastSentAt: new Date(), error: null, waitingForFix: false });
          onUpdateRef.current?.(result);
        }
      } catch (error) {
        if (!stopped) setStatus((s) => ({ ...s, error }));
      }
    };

    const tick = () => {
      if (mode === 'sim') {
        simPosition.current ??= { ...ambulanceLocation };
        const target = simulationTarget(missionRef.current);
        if (target) simPosition.current = stepTowards(simPosition.current, target);
        send(simPosition.current, 'SIMULATED');
      } else if (gpsFix.current) {
        send(gpsFix.current, 'GPS');
      } else {
        setStatus((s) => ({ ...s, waitingForFix: true }));
      }
    };

    if (mode === 'gps') {
      if (!navigator.geolocation) {
        setStatus({ lastSentAt: null, error: { message: 'This browser cannot share GPS. Use simulated driving.' }, waitingForFix: false });
        return undefined;
      }
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const first = !gpsFix.current;
          gpsFix.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          if (first) tick();
        },
        (err) =>
          setStatus((s) => ({
            ...s,
            error: { message: err.code === 1 ? 'Location permission was denied. Allow it in the browser, or use simulated driving.' : 'Could not read GPS.' },
          })),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
      );
    } else {
      simPosition.current = { ...ambulanceLocation }; // start from where the server says the ambulance is
      tick();
    }

    const id = setInterval(tick, onMission ? MISSION_INTERVAL_MS : IDLE_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
    };
    // Restart only when the mode or the pace changes, not on every location update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, onMission, Boolean(ambulanceLocation)]);

  return status;
}
