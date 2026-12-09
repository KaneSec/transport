import L from 'leaflet'
import { matchesTrainFilters, pointOnShape, serviceWindows, tripAt } from './train-timetable.js'
import { addReplayControls } from './replay-controls.js'
import { createReplayClock } from './replay-clock.js'
import scheduleControls from './schedule-controls.html?raw'
import { addTimetableBarChart } from './timetable-bar-chart.js'

export function addScheduledTrains(map, overlay, getFilters, { city, timeZone, showBarChart }) {
  const mapArea = map.getContainer().closest('.map-area-with-timetable')
  mapArea.insertAdjacentHTML('beforeend', scheduleControls)
  const controls = mapArea.querySelector('#scheduled-trains')
  const timetableClock = createReplayClock(timeZone)
  const dateFormat = new Intl.DateTimeFormat('en-AU', {
    timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  })
  const mapClock = document.createElement('time')
  mapClock.className = 'map-clock'
  const mapTime = mapClock.appendChild(document.createElement('span'))
  mapTime.className = 'map-clock-time'
  const mapDate = mapClock.appendChild(document.createElement('span'))
  map.getContainer().after(mapClock)
  const stopTimeFormat = new Intl.DateTimeFormat('en-AU', { timeZone, timeStyle: 'short' })
  const toggle = controls.querySelector('#schedule-enabled')
  const modes = controls.querySelector('#schedule-mode')
  const replayPanel = controls.querySelector('#replay-controls')
  const replay = addReplayControls(replayPanel, refresh, timetableClock)
  const barChart = showBarChart
    ? addTimetableBarChart(replayPanel.querySelector('.replay-timeline'), load, timetableClock, replay.seek)
    : undefined
  const inReplay = () => modes.querySelector(':checked').value === 'replay'
  const legendIcon = controls.querySelector('.schedule-icon')
  const status = controls.querySelector('.schedule-status')
  const countLabel = controls.querySelector('.schedule-count')
  const popupContent = mapArea.querySelector('#scheduled-train-popup').content.firstElementChild.cloneNode(true)
  const popup = L.popup({
    className: 'scheduled-train-popup',
    autoPan: false,
    autoPanPadding: [16, 16],
    closeOnClick: false,
    maxWidth: 240,
  }).setContent(popupContent)
  const popupTitle = popupContent.querySelector('h3')
  const currentStop = popupContent.querySelector('.schedule-current-stop')
  const nextStop = popupContent.querySelector('.schedule-next-stop')
  const icon = overlay.append('defs').append('symbol')
    .attr('id', 'scheduled-train-icon').attr('viewBox', '0 0 20 20')
  icon.append('path').attr('class', 'scheduled-train-face')
    .attr('d', 'M6 2h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3l2 2h-3l-2-2H9l-2 2H4l2-2a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z')
  icon.append('path').attr('fill', 'white')
    .attr('d', 'M6 5h8v5H6zM6 12h2v2H6zM12 12h2v2h-2z')
  const layer = overlay.append('g').attr('class', 'scheduled-train-layer')
  const assetBase = new URL(`../../timetable/${city}/`, document.baseURI)
  const cache = new Map()
  let manifest
  let timer
  let generation = 0
  let pending
  let lastFrame
  let positions = []
  let selectedId
  let keyboardOpener

  function load(file) {
    if (!cache.has(file)) {
      const request = fetch(new URL(file, assetBase)).then(response => {
        if (!response.ok) throw new Error(`Timetable asset returned ${response.status}`)
        return response.json()
      }).catch(error => {
        cache.delete(file)
        throw error
      })
      cache.set(file, request)
    }
    return cache.get(file)
  }

  function setStatus(message, trainCount = 0) {
    if (status.textContent !== message) status.textContent = message
    const count = trainCount ? `${trainCount} scheduled ${trainCount === 1 ? 'train' : 'trains'}` : ''
    if (countLabel.textContent !== count) countLabel.textContent = count
  }

  function closeTrainPopup() {
    selectedId = undefined
    keyboardOpener = undefined
    popup.remove()
  }

  function renderPopup() {
    const train = positions.find(position => position.id === selectedId)
    if (!train) {
      closeTrainPopup()
      return
    }

    const title = train.destination
      ? `${train.route.name} to ${train.destination}`
      : train.route.name
    const { stop, next } = train.progress
    const at = stop ? `At ${manifest.stops[stop[3]]}` : ''
    const upcoming = next
      ? `Next scheduled stop: ${manifest.stops[next[3]]} at ${stopTimeFormat.format((train.origin + next[0]) * 1000)}`
      : 'Final scheduled stop'
    const changed = popupTitle.textContent !== title || currentStop.textContent !== at ||
      nextStop.textContent !== upcoming
    if (changed) {
      popupTitle.textContent = title
      currentStop.textContent = at
      currentStop.hidden = !at
      nextStop.textContent = upcoming
    }

    popup.options.offset = [0, stop ? -24 : -10]
    popup.setLatLng(train.coordinates)
    if (popup.isOpen()) {
      if (changed) popup.update()
    } else {
      popup.options.autoPan = true
      popup.openOn(map)
      popup.options.autoPan = false
      const element = popup.getElement()
      element.setAttribute('role', 'dialog')
      element.setAttribute('aria-labelledby', 'train-popup-title')
    }
  }

  function selectTrain(train, opener) {
    selectedId = train.id
    keyboardOpener = opener
    renderMarkers()
    renderPopup()
    if (opener) popup.getElement().querySelector('.leaflet-popup-close-button')?.focus({ preventScroll: true })
  }

  function renderMarkers() {
    const bounds = map.getBounds()
    const visible = positions.filter(train => bounds.contains(train.coordinates))
    layer.selectAll('g.scheduled-train').data(visible, train => train.id).join(enter => {
      const marker = enter.append('g')
      marker.append('rect').attr('class', 'scheduled-train-hit-area')
        .attr('x', -12).attr('y', -12).attr('width', 24).attr('height', 24)
      marker.append('use').attr('href', '#scheduled-train-icon')
        .attr('x', -8.1).attr('y', -8.1).attr('width', 16.2).attr('height', 16.2)
      marker.append('title')
      return marker
    })
      .attr('class', train => `scheduled-train ${train.route.network.toLowerCase().replaceAll(' ', '-')}`)
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('aria-pressed', train => String(train.id === selectedId))
      .attr('aria-label', train => train.destination
        ? `${train.route.name} to ${train.destination} (scheduled)`
        : `${train.route.name} (scheduled)`)
      .attr('transform', train => {
        const { x, y } = map.project(train.coordinates).subtract(map.getPixelOrigin())
        return `translate(${x},${y - (train.progress.stop ? 14 : 0)})`
      })
      .on('click', (event, train) => {
        event.stopPropagation()
        selectTrain(train)
      })
      .on('keydown', (event, train) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        event.stopPropagation()
        selectTrain(train, event.currentTarget)
      })
      .select('title')
      .text(train => train.destination ? `${train.route.name} · ${train.destination}` : train.route.name)
  }

  function activeTrips(windows, bundles, now, filters) {
    return windows.flatMap(({ date, origin }, index) => bundles[index].flatMap(trip => {
      if (!matchesTrainFilters(trip.route, manifest.routes, filters)) return []
      const route = manifest.routes[trip.route]
      const progress = tripAt(trip.calls, now - origin)
      return progress ? [{ ...trip, id: `${date}:${trip.id}`, origin, route, progress }] : []
    }))
  }

  function displayMapClock(timestamp, mode) {
    const dateTime = new Date(Math.floor(timestamp / 1000) * 1000).toISOString()
    const dateText = `${dateFormat.format(timestamp)}${mode}`
    if (mapClock.dateTime !== dateTime) {
      mapClock.dateTime = dateTime
      mapTime.textContent = timetableClock.timeAt(timestamp)
    }
    if (mapDate.textContent !== dateText) mapDate.textContent = dateText
  }

  function displayReplayClock(timestamp = replay.read()) {
    displayMapClock(timestamp, replay.isPlaying() ? ' · Replay' : ' · Replay paused')
  }

  function displayNow(timestamp = Date.now()) {
    if (inReplay()) return
    replay.showNow(timestamp)
    displayMapClock(timestamp, '')
  }

  async function update(currentGeneration) {
    const replaying = inReplay()
    const timestamp = replaying ? replay.read() : Date.now()
    if (replaying) displayReplayClock(timestamp)
    else displayNow(timestamp)
    const filters = getFilters()
    barChart?.update(timestamp, filters, manifest, inReplay())
    const frame = JSON.stringify([timestamp, filters.network, filters.routeIds])
    if (pending === currentGeneration || lastFrame === frame) return
    pending = currentGeneration
    try {
      const now = timestamp / 1000
      const windows = serviceWindows(manifest, now)
      const today = timetableClock.dateAt(timestamp)
      const [start, end] = manifest.coverage
      const bundles = await Promise.all(windows.map(({ file }) => load(file)))
      if (currentGeneration !== generation) return
      const active = activeTrips(windows, bundles, now, filters)
      const files = [...new Set(active.map(trip => manifest.shapes[trip.shape]))]
      const shapeBundles = await Promise.all(files.map(async file => [file, await load(file)]))
      if (currentGeneration !== generation) return

      const byFile = new Map(shapeBundles)
      positions = active.map(train => ({
        ...train,
        coordinates: pointOnShape(byFile.get(manifest.shapes[train.shape])[train.shape], train.progress.distance),
      }))
      lastFrame = frame
      const message = positions.length
        ? ''
        : !windows.length && (today < start || today > end)
          ? `Timetable covers ${start} to ${end}. Export a current GTFS feed.`
          : 'No scheduled trains at this time for the current filters.'
      setStatus(message, positions.length)
      renderPopup()
      renderMarkers()
    } catch (error) {
      if (currentGeneration === generation) showUnavailable(error)
    } finally {
      if (pending === currentGeneration) pending = undefined
    }
  }

  function clearFrame() {
    positions = []
    closeTrainPopup()
    lastFrame = undefined
    renderMarkers()
  }

  function showUnavailable(error) {
    clearInterval(timer)
    barChart?.reset()
    replay.pause()
    if (inReplay()) displayReplayClock()
    clearFrame()
    setStatus(`Timetable unavailable. Run “Export local scheduled trains” in ${city}.ipynb, then turn this option off and on.`)
    console.warn(`Could not load the local ${city} timetable.`, error)
  }

  function refresh(seek) {
    if (seek) {
      generation++
      clearFrame()
      setStatus('')
    }
    if (manifest && toggle.checked) update(generation)
  }

  function switchMode() {
    clearInterval(timer)
    const replaying = inReplay()
    replayPanel.disabled = !replaying
    if (replaying) replay.initialize(manifest.coverage)
    else {
      replay.pause()
      displayNow()
    }
    refresh(true)
    timer = setInterval(() => update(generation), replaying ? 100 : 1000)
  }

  async function updateToggle() {
    const currentGeneration = ++generation
    clearInterval(timer)
    barChart?.reset()
    replay.pause()
    if (inReplay()) displayReplayClock()
    clearFrame()
    modes.disabled = true
    replayPanel.disabled = true
    legendIcon.hidden = !toggle.checked
    if (!toggle.checked) {
      setStatus('')
      return
    }

    setStatus('Loading the local timetable…')
    try {
      const data = await load('manifest.json')
      if (data.version !== 1) throw new Error('Unsupported timetable export')
      if (currentGeneration !== generation) return
      manifest = data
      modes.disabled = false
      switchMode()
    } catch (error) {
      cache.delete('manifest.json')
      if (currentGeneration === generation) showUnavailable(error)
    }
  }

  modes.addEventListener('change', switchMode)
  toggle.addEventListener('change', updateToggle)
  const mapSize = new ResizeObserver(() => map.invalidateSize({ debounceMoveend: true }))
  mapSize.observe(map.getContainer())
  popup.on('remove', () => {
    if (!selectedId) return
    const opener = keyboardOpener
    selectedId = undefined
    keyboardOpener = undefined
    renderMarkers()
    if (opener?.isConnected) opener.focus({ preventScroll: true })
  })
  map.getContainer().addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !popup.isOpen()) return
    event.preventDefault()
    event.stopPropagation()
    popup.remove()
  })
  map.on('moveend', renderMarkers)
  displayNow()
  setInterval(displayNow, 1000)
  if (toggle.checked) updateToggle()
}
