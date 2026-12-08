export function serviceWindows(manifest, start, end = start) {
  const windows = []
  for (const [date, { origin, services }] of Object.entries(manifest.days)) {
    for (const key of services) {
      const service = manifest.services[key]
      if (origin + service.first <= end && origin + service.last >= start) {
        windows.push({ date, origin, file: service.file })
      }
    }
  }
  return windows
}

export function matchesTrainFilters(routeId, routes, { network, routeIds }) {
  return (network === 'All' || routes[routeId].network === network) &&
    (!routeIds || routeIds.includes(routeId))
}

export const quarterHour = 900

export function countTrainsByQuarterHour(windows, bundles, start, end, routes, filters) {
  const size = Math.ceil((end - start) / quarterHour)
  const changes = new Int32Array(size + 1)
  for (const [index, { origin }] of windows.entries()) {
    for (const trip of bundles[index]) {
      if (!matchesTrainFilters(trip.route, routes, filters)) continue
      const first = Math.floor((origin + trip.calls[0][0] - start) / quarterHour)
      const last = Math.floor((origin + trip.calls.at(-1)[0] - start) / quarterHour)
      if (first >= size || last < 0) continue
      changes[Math.max(0, first)]++
      changes[Math.min(size, last + 1)]--
    }
  }
  let active = 0
  return Array.from(changes.subarray(0, size), change => active += change)
}

function lastIndexAtOrBefore(rows, value, column = 0) {
  let low = 0
  let high = rows.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (rows[middle][column] <= value) low = middle + 1
    else high = middle
  }
  return low - 1
}

export function tripAt(calls, elapsed) {
  const index = lastIndexAtOrBefore(calls, elapsed)
  if (index < 0 || elapsed > calls.at(-1)[0]) return null
  const current = calls[index]
  const next = calls[index + 1]
  if (elapsed <= current[1] || !next) {
    return { distance: current[2], stop: current, next }
  }
  const fraction = (elapsed - current[1]) / (next[0] - current[1])
  return { distance: current[2] + fraction * (next[2] - current[2]), next }
}

export function pointOnShape(shape, distance) {
  const index = Math.max(0, lastIndexAtOrBefore(shape, distance))
  const [from, lat, lon] = shape[index]
  const next = shape[index + 1]
  if (!next || distance <= from) return [lat, lon]
  const fraction = (distance - from) / (next[0] - from)
  return [lat + fraction * (next[1] - lat), lon + fraction * (next[2] - lon)]
}
