export const formatKm = (meters) => `${(meters / 1000).toFixed(1)} km`;

export const isInsideServiceArea = ({ lat, lng }, { bounds }) =>
  lat >= bounds.minLat && lat <= bounds.maxLat && lng >= bounds.minLng && lng <= bounds.maxLng;

export const ROUTING_LABELS = {
  OSRM: 'Road route (OpenStreetMap)',
  STRAIGHT_LINE_ESTIMATE: 'Estimate (map routing unavailable)',
  MIXED: 'Partly estimated',
};

export const EMPTY_REASON_TEXT = {
  NONE_IN_RADIUS: 'No ambulance is free near you right now.',
  NONE_MATCH_CAPABILITY: 'Nearby ambulances do not have the equipment this emergency needs.',
  NONE_MATCH_CAPACITY: 'Nearby suitable ambulances cannot carry this many patients at once.',
};
