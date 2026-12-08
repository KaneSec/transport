import { mountRailMap } from '../../../../js/rail-map.js'
import { addScheduledTrains } from '../../../../js/scheduled-trains.js'
import stationUrl from '../../../../../data_processing/data/melbourne/train_stations.csv?url'
import routeUrl from '../../../../../data_processing/data/melbourne/train_routes.geojson?url'

mountRailMap({
  stationUrl,
  routeUrl,
  center: [-37.5, 145],
  overviewNetworks: ['Metro'],
  initialZoomOffset: 1,
  installSchedule: (map, overlay, getFilters) => addScheduledTrains(map, overlay, getFilters, {
    city: 'melbourne', timeZone: 'Australia/Melbourne', showBarChart: true,
  }),
  // OpenStreetMap anchors for greenspace names unavailable in Shortbread.
  greenspaces: [
    { name: 'Royal Park', coordinates: [-37.78613, 144.94977] }, // way 112653660
    { name: 'Fitzroy Gardens', coordinates: [-37.81296, 144.98047] }, // way 4817020
    { name: 'Royal Botanic Gardens', coordinates: [-37.82949, 144.97955] }, // way 45422277
    { name: 'Dandenong Ranges National Park', coordinates: [-37.87615, 145.32032] }, // node 6172428626
  ],
})
