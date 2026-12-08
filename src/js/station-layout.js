const markerRadius = 5
const labelPadding = 3
const markerGap = 5

function rectangle(x, y, width, height) {
  return { left: x, top: y, right: x + width, bottom: y + height }
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

function fits(box, size) {
  return box.left >= 0 && box.top >= 0 && box.right <= size.x && box.bottom <= size.y
}

export function layoutStations(map, stations, selectedId, measureLabel) {
  const size = map.getSize()
  const mapBox = map.getContainer().getBoundingClientRect()
  const controls = Array.from(document.querySelectorAll('#map .leaflet-control, .map-area .legend'), element => {
    const box = element.getBoundingClientRect()
    return rectangle(box.left - mapBox.left, box.top - mapBox.top, box.width, box.height)
  })
  const spacing = Math.max(13, 48 - 5 * (map.getZoom() - 6))
  const ranked = stations.map(station => ({
    ...station,
    point: map.latLngToContainerPoint(station.coordinates),
    priority: station.id === selectedId ? 2 : station.records.length > 1 ? 1 : 0,
  })).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))

  function labelBox(station, occupied) {
    const { x, y } = station.point
    const bounds = measureLabel(station.name)
    const width = bounds.width + labelPadding * 2
    const height = bounds.height + labelPadding * 2
    const offset = markerRadius + markerGap
    const candidates = [
      rectangle(x + offset, y - height / 2, width, height),
      rectangle(x - offset - width, y - height / 2, width, height),
      rectangle(x - width / 2, y - offset - height, width, height),
      rectangle(x - width / 2, y + offset, width, height),
    ]
    return candidates.find(candidate => fits(candidate, size) &&
      !occupied.some(other => overlaps(candidate, other)))
  }

  const markers = []
  const labels = []
  const occupied = [...controls]

  function addLabel(station, box) {
    const bounds = measureLabel(station.name)
    occupied.push(box)
    labels.push({
      ...station,
      origin: map.containerPointToLayerPoint([
        box.left + labelPadding - bounds.x,
        box.top + labelPadding - bounds.y,
      ]),
    })
  }

  for (const station of ranked) {
    const { x, y } = station.point
    const radius = markerRadius + 2
    const box = rectangle(x - radius, y - radius, radius * 2, radius * 2)
    if (!fits(box, size) || occupied.some(other => overlaps(other, box))) continue
    if (markers.some(marker => marker.point.distanceTo(station.point) < spacing)) continue
    markers.push(station)
    occupied.push(box)

    if (station.id === selectedId) {
      const selectedLabel = labelBox(station, occupied)
      if (selectedLabel) addLabel(station, selectedLabel)
    }
  }

  for (const station of markers) {
    if (station.id === selectedId) continue
    const box = labelBox(station, occupied)
    if (box) addLabel(station, box)
  }

  return { markers, labels, occupied }
}

const roadTypes = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'unclassified', 'residential', 'living_street',
]
const streetLabelZoom = 15
export function layoutStreetLabels(map, basemap, occupied, measureLabel) {
  // The Leaflet bridge maps 256px tiles to MapLibre's 512px zoom scale.
  if (map.getZoom() - 1 < streetLabelZoom || !basemap?.isStyleLoaded() ||
      basemap.getZoom() < streetLabelZoom) return []

  const features = basemap.querySourceFeatures('openstreetmap', {
    sourceLayer: 'street_labels',
    filter: ['in', ['get', 'kind'], ['literal', roadTypes]],
  })
  const size = map.getSize()
  const viewport = rectangle(0, 0, size.x, size.y)
  const candidates = []
  const labelSizes = new Map()

  for (const feature of features) {
    const name = feature.properties.name?.trim()
    if (!name) continue
    const { type, coordinates } = feature.geometry
    const lines = type === 'LineString' ? [coordinates] : coordinates
    const priority = roadTypes.indexOf(feature.properties.kind)
    if (!labelSizes.has(name)) labelSizes.set(name, measureLabel(name))
    const bounds = labelSizes.get(name)
    for (const line of lines) {
      const points = line.map(([lon, lat]) => map.latLngToContainerPoint([lat, lon]))
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]
        const b = points[i]
        const length = a.distanceTo(b)
        if (length < bounds.width) continue
        const segment = rectangle(Math.min(a.x, b.x), Math.min(a.y, b.y),
          Math.abs(a.x - b.x) + 1, Math.abs(a.y - b.y) + 1)
        if (!overlaps(segment, viewport)) continue

        const angle = Math.atan2(b.y - a.y, b.x - a.x)
        const rotation = ((angle * 180 / Math.PI + 270) % 180) - 90
        const halfWidth = bounds.width / 2 + labelPadding
        const halfHeight = bounds.height / 2 + labelPadding
        const width = 2 * (Math.abs(Math.cos(angle)) * halfWidth + Math.abs(Math.sin(angle)) * halfHeight)
        const height = 2 * (Math.abs(Math.sin(angle)) * halfWidth + Math.abs(Math.cos(angle)) * halfHeight)
        const margin = bounds.width / (2 * length)
        for (const fraction of [0.5, 0.25, 0.75]) {
          if (fraction < margin || fraction > 1 - margin) continue
          const center = a.add(b.subtract(a).multiplyBy(fraction))
          const box = rectangle(center.x - width / 2, center.y - height / 2, width, height)
          if (fits(box, size)) candidates.push({ name, priority, length, center, rotation, box, bounds })
        }
      }
    }
  }

  const names = new Set()
  const labels = []
  candidates.sort((a, b) => a.priority - b.priority || b.length - a.length || a.name.localeCompare(b.name))
  for (const candidate of candidates) {
    const { name, box, bounds, center, rotation } = candidate
    if (names.has(name) || occupied.some(other => overlaps(box, other))) continue
    names.add(name)
    occupied.push(box)
    labels.push({
      name,
      origin: map.containerPointToLayerPoint(center),
      rotation,
      x: -bounds.x - bounds.width / 2,
      y: -bounds.y - bounds.height / 2,
    })
  }
  return labels
}

function placePointLabel(map, size, center, bounds, occupied) {
  const x = center.x - bounds.width / 2
  const y = center.y - bounds.height / 2
  const box = rectangle(x - labelPadding, y - labelPadding,
    bounds.width + 2 * labelPadding, bounds.height + 2 * labelPadding)
  if (!fits(box, size) || occupied.some(other => overlaps(box, other))) return
  occupied.push(box)
  return map.containerPointToLayerPoint([x - bounds.x, y - bounds.y])
}

export function layoutLandmarkLabels(map, basemap, occupied, usedNames, greenspaces, measureLabel) {
  if (map.getZoom() - 1 < streetLabelZoom) return []

  const candidates = greenspaces.map(place => ({ ...place, kind: 'greenspace' }))
  if (basemap?.isStyleLoaded() && basemap.getZoom() >= streetLabelZoom) {
    const features = basemap.querySourceFeatures('openstreetmap', {
      sourceLayer: 'pois',
      filter: ['any',
        ['in', ['get', 'historic'], ['literal', ['monument', 'memorial']]],
        ['==', ['get', 'tourism'], 'viewpoint'],
      ],
    })
    for (const feature of features) {
      const name = feature.properties.name?.trim()
      if (!name || feature.geometry.type !== 'Point') continue
      const [lon, lat] = feature.geometry.coordinates
      candidates.push({ name, coordinates: [lat, lon], kind: 'landmark' })
    }
  }

  const size = map.getSize()
  const labels = []
  for (const { name, coordinates, kind } of candidates) {
    const key = name.toLowerCase()
    if (usedNames.has(key)) continue
    const center = map.latLngToContainerPoint(coordinates)
    if (center.x < 0 || center.x > size.x || center.y < 0 || center.y > size.y) continue
    const origin = placePointLabel(map, size, center, measureLabel(name), occupied)
    if (!origin) continue
    usedNames.add(key)
    labels.push({ name, kind, origin })
  }
  return labels
}

export function layoutAddressLabels(map, basemap, occupied, measureLabel) {
  if (map.getZoom() < map.getMaxZoom() || !basemap?.isStyleLoaded() ||
      basemap.getZoom() < map.getMaxZoom() - 1) return []

  const features = basemap.querySourceFeatures('openstreetmap', { sourceLayer: 'addresses' })
  const size = map.getSize()
  const labels = []
  const labelSizes = new Map()
  for (const feature of features) {
    const number = String(feature.properties.housenumber ?? '').trim()
    if (!number || feature.geometry.type !== 'Point') continue
    const [lon, lat] = feature.geometry.coordinates
    const center = map.latLngToContainerPoint([lat, lon])
    if (center.x < 0 || center.x > size.x || center.y < 0 || center.y > size.y) continue

    if (!labelSizes.has(number)) labelSizes.set(number, measureLabel(number))
    const origin = placePointLabel(map, size, center, labelSizes.get(number), occupied)
    if (!origin) continue
    labels.push({
      id: JSON.stringify([lon, lat, number]),
      number,
      origin,
    })
  }
  return labels
}
