import { useEffect } from 'react';
import { CircleMarker, Tooltip, useMap, useMapEvents } from 'react-leaflet';

// Lets the patient tap/click the map to set the pickup point. Rendered inside <JaipurMap>.
// `value` = { lat, lng, source, pan }. When the point comes from GPS or a typed address (pan: true) the map moves to it.
// CircleMarker is used instead of Leaflet's default pin image (which needs extra bundler setup).
export default function PickupPicker({ value, onPick }) {
  const map = useMap();
  useMapEvents({
    click(event) {
      onPick({ lat: Number(event.latlng.lat.toFixed(6)), lng: Number(event.latlng.lng.toFixed(6)) });
    },
  });

  useEffect(() => {
    if (value?.source === 'GPS' || value?.pan) map.setView([value.lat, value.lng], Math.max(map.getZoom(), 14));
  }, [map, value]);

  if (!value) return null;
  return (
    <CircleMarker center={[value.lat, value.lng]} radius={10} pathOptions={{ color: '#b91c1c', fillColor: '#dc2626', fillOpacity: 0.9 }}>
      <Tooltip permanent direction="top" offset={[0, -10]}>
        Pickup
      </Tooltip>
    </CircleMarker>
  );
}
