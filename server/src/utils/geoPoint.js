// Coordinates are { lat, lng } everywhere in code. GeoJSON (MongoDB) stores [lng, lat] - longitude first.

export function toGeoPoint({ lat, lng }) {
  return { type: 'Point', coordinates: [lng, lat] };
}

export function fromGeoPoint(point) {
  if (!point || !Array.isArray(point.coordinates)) return null;
  const [lng, lat] = point.coordinates;
  return { lat, lng };
}
