import React, { useMemo } from 'react';
import type { ZonePinArea } from '../../types';

interface ZoneMapPreviewProps {
  areas: ZonePinArea[];
  height?: number;
  title?: string;
}

function buildZoneLeafletHtml(areas: ZonePinArea[]): string {
  const safeAreas = JSON.stringify(
    areas.map((a) => ({
      pinCode: a.pinCode,
      city: a.city,
      state: a.state,
      centerLat: a.centerLat,
      centerLng: a.centerLng,
      polygons: a.polygons || [],
    }))
  ).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #e2e8f0;
      font-family: Inter, system-ui, sans-serif;
    }
    .zone-pin-label {
      background: #111827;
      color: #C8F23A;
      border: 1px solid #C8F23A;
      border-radius: 999px;
      padding: 3px 9px;
      font-size: 11px;
      font-weight: 800;
      white-space: nowrap;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    (function () {
      var areas = ${safeAreas};
      function boot() {
        if (typeof L === 'undefined') return;
        var defaultCenter = [20.5937, 78.9629];
        var defaultZoom = 5;
        if (areas.length > 0) {
          defaultCenter = [areas[0].centerLat || 20.5937, areas[0].centerLng || 78.9629];
          defaultZoom = 13;
        }

        var map = L.map('map', {
          center: defaultCenter,
          zoom: defaultZoom,
          zoomControl: true,
          attributionControl: false
        });

        L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
          subdomains: '0123',
          maxZoom: 19
        }).addTo(map);

        if (areas.length === 0) return;

        // World outer ring + selected PIN code polygons as holes => unselected areas appear greyed out
        var outerWorld = [
          [85, -180],
          [85, 180],
          [-85, 180],
          [-85, -180],
          [85, -180]
        ];
        var holeRings = [];
        var allPoints = [];

        areas.forEach(function (area) {
          (area.polygons || []).forEach(function (ring) {
            if (!Array.isArray(ring) || ring.length < 3) return;
            holeRings.push(ring);
            ring.forEach(function (pt) {
              allPoints.push(pt);
            });
            L.polygon(ring, {
              color: '#65A30D',
              weight: 3,
              opacity: 1,
              fillColor: '#C8F23A',
              fillOpacity: 0.14
            }).addTo(map);
          });

          if (area.centerLat && area.centerLng) {
            var labelIcon = L.divIcon({
              className: '',
              html: '<div class="zone-pin-label">PIN ' + area.pinCode + '</div>',
              iconSize: [86, 24],
              iconAnchor: [43, 12]
            });
            L.marker([area.centerLat, area.centerLng], {
              icon: labelIcon,
              interactive: false
            }).addTo(map);
          }
        });

        if (holeRings.length > 0) {
          // Inverted polygon: grey overlay across entire unselected map, clear window over selected PIN code
          L.polygon([outerWorld].concat(holeRings), {
            stroke: false,
            fillColor: '#475569',
            fillOpacity: 0.58,
            interactive: false
          }).addTo(map);
        }

        if (allPoints.length > 0) {
          var bounds = L.latLngBounds(allPoints);
          map.fitBounds(bounds, { padding: [46, 46], maxZoom: 14 });
        }
      }

      if (typeof L !== 'undefined') {
        boot();
      } else {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
        s.onload = boot;
        document.body.appendChild(s);
      }
    })();
  </script>
</body>
</html>`;
}

export const ZoneMapPreview: React.FC<ZoneMapPreviewProps> = ({
  areas,
  height = 380,
  title = 'Zone Boundary Preview',
}) => {
  const html = useMemo(() => buildZoneLeafletHtml(areas), [areas]);

  return (
    <div
      className="relative w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-100"
      style={{ height }}
    >
      <iframe
        key={areas.map((a) => a.pinCode).join(',') || 'empty'}
        srcDoc={html}
        title={title}
        className="w-full h-full border-0 block"
      />
      <div className="pointer-events-none absolute top-3 right-3 z-[400] flex items-center gap-2 rounded-full bg-white/95 backdrop-blur px-3 py-1.5 border border-slate-200 shadow-xs text-[11px] font-semibold text-slate-700">
        <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#84CC16]" />
        <span>Selected Zone</span>
        <span className="text-slate-300">|</span>
        <span className="inline-block w-2.5 h-2.5 rounded-full bg-slate-500/75" />
        <span>Unselected (Grey)</span>
      </div>
    </div>
  );
};
