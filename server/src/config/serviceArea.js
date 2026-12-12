// JeevanPath's demo runs in Jaipur, Rajasthan only. The bounding box covers the Jaipur urban area.

export const SERVICE_AREA = Object.freeze({
  city: 'Jaipur',
  state: 'Rajasthan',
  center: Object.freeze({ lat: 26.9124, lng: 75.7873 }),
  defaultZoom: 12,
  bounds: Object.freeze({ minLat: 26.7, maxLat: 27.1, minLng: 75.6, maxLng: 76.0 }),
});

export function isValidLatLng(point) {
  return (
    point !== null &&
    typeof point === 'object' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lng >= -180 &&
    point.lng <= 180
  );
}

export function isWithinServiceArea(point) {
  if (!isValidLatLng(point)) return false;
  const { minLat, maxLat, minLng, maxLng } = SERVICE_AREA.bounds;
  return point.lat >= minLat && point.lat <= maxLat && point.lng >= minLng && point.lng <= maxLng;
}
