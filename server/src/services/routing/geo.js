// Pure geographic helpers. Coordinates are { lat, lng } in degrees.

const EARTH_RADIUS_METERS = 6_371_008.8; // mean Earth radius (IUGG)

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/** Great-circle distance between two { lat, lng } points, in meters. */
export function haversineMeters(a, b) {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export default haversineMeters;
