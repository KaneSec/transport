import { csv, group, json, select } from 'd3'
import L from 'leaflet'
import { addRailBasemap } from './rail-basemap.js'
import { layoutAddressLabels, layoutLandmarkLabels, layoutStations, layoutStreetLabels } from './station-layout.js'
import 'leaflet/dist/leaflet.css'
import '../css/rail-map.css'

export function mountRailMap({
  stationUrl,
  routeUrl,
  center,
  initialBounds,
  initialViewOffset,
  initialZoomOffset = 0,
  overviewNetworks,
  installSchedule,
  greenspaces,
  stationKey = record => JSON.stringify([record.name, ...record.coordinates]),
  shortenStationName = name => name.replace(/ Railway Station$/i, ''),
}) {
  const search = document.querySelector('#search')
  const networks = document.querySelector('#networks')
  const status = select('#status')
  const results = select('#results')
  const details = select('#details')
  const linePicker = select('#line-picker')
  const trainLine = linePicker.select('select')
  const map = L.map('map', { zoomAnimation: false, maxZoom: 19 }).setView(center, 7)
  map.createPane('routeHighlight').style.zIndex = '350'
  const routeHighlight = L.geoJSON(null, {
    pane: 'routeHighlight',
    interactive: false,
    style: { className: 'route-highlight', color: '#b34c08', weight: 4, opacity: 0.9 },
  }).addTo(map)
  let basemap
  try {
    basemap = addRailBasemap(map, routeUrl)
  } catch (error) {
    console.warn('The rail basemap could not start.', error)
  }

  const overlay = select(map.getPanes().overlayPane)
    .append('svg').attr('class', 'station-overlay leaflet-zoom-hide')
  const addressLabels = overlay.append('g').attr('aria-hidden', 'true')
  const landmarkLabels = overlay.append('g').attr('aria-hidden', 'true')
  const streetLabels = overlay.append('g').attr('aria-hidden', 'true')
  const labels = overlay.append('g').attr('aria-hidden', 'true')
  const markers = overlay.append('g')
  const probe = overlay.append('text').attr('class', 'station-label').attr('visibility', 'hidden')
  const streetProbe = overlay.append('text').attr('class', 'street-label').attr('visibility', 'hidden')
  const addressProbe = overlay.append('text').attr('class', 'address-label').attr('visibility', 'hidden')
  const landmarkProbe = overlay.append('text').attr('class', 'landmark-label').attr('visibility', 'hidden')
  const labelSizes = new Map()
  let stations = []
  let visible = []
  let selectedId
  let highlightedRoute
  let routeIndex
  let overviewRoutes = new Map()

  installSchedule?.(map, overlay, () => ({
    network: networks.querySelector(':checked').value,
    routeIds: highlightedRoute?.ids,
  }))

  function updateRouteControls(message = highlightedRoute?.message ?? '') {
    trainLine.property('value', highlightedRoute?.id ?? '')
    details.selectAll('.route-option')
      .attr('aria-pressed', option => String(option.id === highlightedRoute?.id))
    details.select('.clear-route').property('hidden', !highlightedRoute)
    linePicker.select('.route-status').text(message)
  }

  function clearRoute(message) {
    highlightedRoute = undefined
    routeHighlight.clearLayers()
    updateRouteControls(message)
  }

  async function highlightRoute(route) {
    routeHighlight.clearLayers()
    const selection = { ...route, message: 'Loading route…' }
    highlightedRoute = selection
    updateRouteControls()

    routeIndex ??= json(routeUrl)
      .then(data => new Map(data.features.map(feature => [feature.id, feature])))
      .catch(error => {
        routeIndex = undefined
        throw error
      })

    let features = []
    try {
      const routes = await routeIndex
      features = route.ids.map(id => routes.get(id)).filter(Boolean)
    } catch (error) {
      console.warn('Could not load railway routes.', error)
    }
    if (highlightedRoute !== selection) return
    if (features.length) {
      routeHighlight.addData(features)
      selection.message = `${route.name} highlighted.`
      updateRouteControls()
    } else {
      clearRoute('Route geometry is unavailable.')
    }
  }

  function measureLabel(name) {
    if (!labelSizes.has(name)) {
      labelSizes.set(name, probe.text(name).node().getBBox())
    }
    return labelSizes.get(name)
  }

  function renderOverlay() {
    const layout = layoutStations(map, visible, selectedId, measureLabel)
    const streets = layoutStreetLabels(map, basemap, layout.occupied,
      name => streetProbe.text(name).node().getBBox())
    const usedNames = new Set([...layout.labels, ...streets].map(label => label.name.toLowerCase()))
    const landmarks = layoutLandmarkLabels(map, basemap, layout.occupied, usedNames, greenspaces,
      name => landmarkProbe.text(name).node().getBBox())
    const addresses = layoutAddressLabels(map, basemap, layout.occupied,
      number => addressProbe.text(number).node().getBBox())
    addressLabels.selectAll('text').data(addresses, address => address.id).join('text')
      .attr('class', 'address-label')
      .attr('x', address => address.origin.x)
      .attr('y', address => address.origin.y)
      .text(address => address.number)
    landmarkLabels.selectAll('text').data(landmarks, landmark => landmark.name).join('text')
      .attr('class', landmark => `landmark-label ${landmark.kind}-label`)
      .attr('x', landmark => landmark.origin.x)
      .attr('y', landmark => landmark.origin.y)
      .text(landmark => landmark.name)
    streetLabels.selectAll('text').data(streets, street => street.name).join('text')
      .attr('class', 'street-label')
      .attr('transform', ({ origin, rotation }) => `translate(${origin.x},${origin.y}) rotate(${rotation})`)
      .attr('x', street => street.x)
      .attr('y', street => street.y)
      .text(street => street.name)
    labels.selectAll('text').data(layout.labels, station => station.id).join('text')
      .attr('class', 'station-label')
      .classed('selected', station => station.id === selectedId)
      .attr('x', station => station.origin.x)
      .attr('y', station => station.origin.y)
      .text(station => station.name)

    markers.selectAll('g.station').data(layout.markers, station => station.id).join(enter => {
      const marker = enter.append('g')
      marker.append('circle').attr('class', 'station-hit-area').attr('r', 5)
      marker.append('circle').attr('class', 'station-dot').attr('r', 5).attr('transform', 'scale(0.8)')
      return marker
    })
      .attr('class', station => `station ${networkClass(station)}`)
      .classed('selected', station => station.id === selectedId)
      .attr('transform', station => {
        const { x, y } = map.containerPointToLayerPoint(station.point)
        return `translate(${x},${y})`
      })
      .on('click', (event, station) => {
        event.stopPropagation()
        showDetails(station)
      })
  }

  function networkClass(station) {
    const stationNetworks = new Set(station.records.map(record => record.network))
    return stationNetworks.size > 1 ? 'shared' : station.records[0].network.toLowerCase().replaceAll(' ', '-')
  }

  function showDetails(station, center = false) {
    if (station.id !== selectedId) clearRoute()
    selectedId = station.id
    renderDetails(station)
    if (center) map.setView(station.coordinates, Math.max(map.getZoom(), 12), { animate: false })
    renderOverlay()
  }

  function groupRoutes(records, network) {
    return Array.from(group(records.flatMap(record => record.routes), route => route.name),
      ([name, variants]) => ({
        id: JSON.stringify([network, name]),
        ids: [...new Set(variants.map(route => route.id).filter(Boolean))],
        name,
        network,
      })).sort((a, b) => a.name.localeCompare(b.name))
  }

  function renderLinePicker(network) {
    const groups = [...overviewRoutes].filter(([name]) => network === 'All' || name === network)
    trainLine.selectAll('optgroup').data(groups, ([name]) => name).join('optgroup')
      .attr('label', ([name]) => name)
      .selectAll('option').data(([, routes]) => routes, route => route.id).join('option')
      .attr('value', route => route.id)
      .text(route => route.name)
    trainLine.property('value', highlightedRoute?.id ?? '')
  }

  function renderDetails(station) {
    details.selectAll('*').remove()
    details.property('hidden', !station)
    if (!station) return

    details.append('h2').text(station.name)
    details.append('button').attr('type', 'button').attr('class', 'clear-station')
      .text('Clear station selection').on('click', () => {
        selectedId = undefined
        clearRoute()
        render()
        trainLine.node().focus()
      })
    for (const [network, records] of group(station.records, record => record.network)) {
      details.append('h3').text(network)
      const items = details.append('ul').attr('class', 'route-options').selectAll('li')
        .data(groupRoutes(records, network)).join('li')
      items.filter(route => !route.ids.length).text(route => route.name)
      items.filter(route => route.ids.length).append('button')
        .attr('type', 'button').attr('class', 'route-option')
        .attr('aria-pressed', route => String(route.id === highlightedRoute?.id))
        .text(route => route.name)
        .on('click', (_, route) => highlightRoute(route))
    }
    details.append('button').attr('type', 'button').attr('class', 'clear-route')
      .property('hidden', !highlightedRoute).text('Clear route highlight')
      .on('click', () => {
        details.select('.route-option[aria-pressed="true"]').node()?.focus()
        clearRoute()
      })
  }

  function render() {
    const network = networks.querySelector(':checked').value
    const query = search.value.trim().toLowerCase()
    visible = stations.map(station => ({
      ...station,
      records: station.records.filter(record => network === 'All' || record.network === network),
    })).filter(station => station.records.length &&
      (station.name.toLowerCase().includes(query) || station.fullName.toLowerCase().includes(query)))

    const selected = visible.find(station => station.id === selectedId)
    if (highlightedRoute && ((selectedId && !selected) ||
        (network !== 'All' && network !== highlightedRoute.network))) {
      clearRoute()
    }
    selectedId = selected?.id
    renderLinePicker(network)
    renderDetails(selected)

    renderOverlay()

    status.text(visible.length ? `${visible.length} stations` : 'No stations match your search.')
    results.selectAll('li').data(query ? visible : [], station => station.id).join('li')
      .selectAll('button').data(station => [station]).join('button')
      .attr('type', 'button').text(station => station.name)
      .on('click', (_, station) => showDetails(station, true))
  }

  map.on('moveend', renderOverlay)
  basemap?.on('idle', renderOverlay)
  search.addEventListener('input', render)
  networks.addEventListener('change', render)
  trainLine.on('change', event => {
    const route = select(event.target.selectedOptions[0]).datum()
    if (route) highlightRoute(route)
    else clearRoute()
  })

  async function loadStations() {
    try {
      const records = await csv(stationUrl, row => ({
        id: row.station_id,
        name: row.name.trim(),
        coordinates: [+row.latitude, +row.longitude],
        network: row.network,
        routes: row.route_options
          ? JSON.parse(row.route_options)
          : row.route_names.split(' | ').filter(Boolean).map(name => ({ name })),
      }))
      overviewRoutes = new Map([...group(records, record => record.network)]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([network, entries]) => [network, groupRoutes(entries, network).filter(route => route.ids.length)]))

      stations = Array.from(
        group(records, stationKey),
        ([id, matching]) => ({
          id,
          name: shortenStationName(matching[0].name),
          fullName: matching[0].name,
          coordinates: matching[0].coordinates,
          records: matching,
        }),
      ).sort((a, b) => a.name.localeCompare(b.name))

      if (!stations.length) throw new Error('The station CSV is empty.')
      const overview = overviewNetworks
        ? stations.filter(station => station.records.some(record => overviewNetworks.includes(record.network)))
        : stations
      map.fitBounds(initialBounds ?? overview.map(station => station.coordinates), { padding: [24, 24] })
      if (initialZoomOffset) map.setZoom(map.getZoom() + initialZoomOffset, { animate: false })
      if (initialViewOffset) map.panBy(initialViewOffset, { animate: false })
      search.disabled = false
      networks.disabled = false
      trainLine.property('disabled', false)
      render()
    } catch (error) {
      status.text('Could not load stations. Run the notebook to regenerate the CSV and reload the map.')
      console.error(error)
    }
  }

  loadStations()
}
