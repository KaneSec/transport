import { mountRailMap } from '../../../../js/rail-map.js'
import { addScheduledTrains } from '../../../../js/scheduled-trains.js'
import stationUrl from '../../../../../data_processing/data/sydney/train_stations.csv?url'
import routeUrl from '../../../../../data_processing/data/sydney/train_routes.geojson?url'

mountRailMap({
  stationUrl,
  routeUrl,
  installSchedule: (map, overlay, getFilters) => addScheduledTrains(map, overlay, getFilters, {
    city: 'sydney', timeZone: 'Australia/Sydney', showBarChart: true,
  }),
  center: [-33.87, 151.1],
  initialBounds: [[-34.10, 150.65], [-33.60, 151.36]],
  stationKey: record => record.id,
  shortenStationName: name => name.replace(/ (?:Railway |Metro )?Station$/i, ''),
  // OpenStreetMap anchors for greenspace names unavailable in Shortbread.
  greenspaces: [
    { name: 'Hyde Park North', coordinates: [-33.87173, 151.21146] }, // way 148341695
    { name: 'Hyde Park South', coordinates: [-33.87511, 151.21104] }, // way 150583873
    { name: 'The Domain', coordinates: [-33.86806, 151.21538] }, // way 1224921215
  ],
})
