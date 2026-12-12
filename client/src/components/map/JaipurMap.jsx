import { MapContainer, Rectangle, TileLayer } from 'react-leaflet';

// Base map for every JeevanPath screen: OpenStreetMap tiles centred on Jaipur, with the service area outlined.
// Children (markers, routes) are added by the pages that use it.
export default function JaipurMap({ serviceArea, children, className = 'h-80' }) {
  const { center, defaultZoom, bounds } = serviceArea;
  return (
    <div className={className}>
      <MapContainer center={[center.lat, center.lng]} zoom={defaultZoom} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Rectangle
          bounds={[
            [bounds.minLat, bounds.minLng],
            [bounds.maxLat, bounds.maxLng],
          ]}
          pathOptions={{ color: '#dc2626', weight: 1, fillOpacity: 0.03 }}
        />
        {children}
      </MapContainer>
    </div>
  );
}
