import maplibreGL from '@maplibre/maplibre-gl-leaflet'
import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'

const source = 'openstreetmap'
const tileUrl = import.meta.env.VITE_OSM_VECTOR_TILEJSON ||
  'https://vector.openstreetmap.org/shortbread_v1/tilejson.json'
const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const railwayTileZoom = 8
const railwayPaint = { 'line-color': '#51605c', 'line-opacity': 0.6 }

export function addRailBasemap(map, routeUrl) {
  setWorkerUrl(workerUrl)
  const layer = maplibreGL({
    interactive: false,
    attributionControl: { customAttribution: attribution },
    style: {
      version: 8,
      sources: {
        [source]: { type: 'vector', url: tileUrl },
        'passenger-routes': {
          type: 'geojson',
          data: new URL(routeUrl, document.baseURI).href,
          tolerance: 1,
        },
      },
      layers: [
        {
          id: 'land',
          type: 'background',
          paint: { 'background-color': '#f7f7f2' },
        },
        {
          id: 'residential-areas',
          type: 'fill',
          source,
          'source-layer': 'land',
          minzoom: 10,
          filter: ['==', ['get', 'kind'], 'residential'],
          paint: {
            'fill-color': '#e4e0d9',
            'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.38, 15, 0.65],
          },
        },
        ...['ocean', 'water_polygons'].map(layer => ({
          id: layer,
          type: 'fill',
          source,
          'source-layer': layer,
          paint: { 'fill-color': '#dbe8ed' },
        })),
        ...[
          { kind: 'forest', minzoom: 7, color: '#e0eadb' },
          { kind: 'park', minzoom: 11, color: '#e6eee1' },
        ].map(({ kind, minzoom, color }) => ({
          id: `greenspace-${kind}`,
          type: 'fill',
          source,
          'source-layer': 'land',
          minzoom,
          filter: ['==', ['get', 'kind'], kind],
          paint: { 'fill-color': color, 'fill-antialias': false },
        })),
        {
          id: 'rivers',
          type: 'line',
          source,
          'source-layer': 'water_lines',
          minzoom: 9,
          filter: ['==', ['get', 'kind'], 'river'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#9bb9c7',
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 16, 2],
          },
        },
        {
          id: 'building-footprints',
          type: 'fill',
          source,
          'source-layer': 'buildings',
          minzoom: 14,
          paint: {
            'fill-color': '#c9c3ba',
            'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.25, 17, 0.52],
            'fill-antialias': false,
          },
        },
        {
          id: 'local-roads',
          type: 'line',
          source,
          'source-layer': 'streets',
          minzoom: 14,
          filter: ['in', ['get', 'kind'], ['literal', ['residential', 'unclassified', 'living_street']]],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#d0ccc4',
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.256, 18, 0.416],
            'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.7, 18, 2],
          },
        },
        {
          id: 'major-roads',
          type: 'line',
          source,
          'source-layer': 'streets',
          filter: ['in', ['get', 'kind'], ['literal', ['motorway', 'trunk', 'primary']]],
          paint: {
            'line-color': '#c5c8c7',
            'line-opacity': 0.416,
            'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.65, 16, 2],
          },
        },
        {
          id: 'passenger-rail-overview',
          type: 'line',
          source: 'passenger-routes',
          maxzoom: railwayTileZoom,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            ...railwayPaint,
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.65, railwayTileZoom, 1.15],
          },
        },
        {
          id: 'railways',
          type: 'line',
          source,
          minzoom: railwayTileZoom,
          'source-layer': 'streets',
          filter: ['in', ['get', 'kind'], ['literal', ['rail', 'narrow_gauge', 'subway']]],
          paint: {
            ...railwayPaint,
            'line-width': ['interpolate', ['linear'], ['zoom'], railwayTileZoom, 1.15, 16, 2.5],
          },
        },
      ],
    },
  }).addTo(map)
  const basemap = layer.getMaplibreMap()
  basemap.on('error', event => {
    console.warn('Could not draw the rail basemap.', event.error)
  })
  return basemap
}
