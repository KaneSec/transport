import { replayPosition } from './replay-clock.js'

const weekdayFormat = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long' })

export function addReplayControls(panel, refresh, { dateAt, timeAt, formatClock, dayBounds, seekTime }) {
  const date = panel.querySelector('#replay-date')
  const weekday = panel.querySelector('#schedule-weekday')
  const time = panel.querySelector('#replay-time')
  const timeline = panel.querySelector('#replay-timeline')
  const speed = panel.querySelector('#replay-speed')
  const speedLabel = panel.querySelector('output[for="replay-speed"]')
  const play = panel.querySelector('#replay-play')
  const message = panel.parentElement.querySelector('.replay-message')
  const ticks = panel.querySelectorAll('.replay-timeline .replay-tick')

  let bounds
  let selectedDate
  let timestamp
  let startTick = null
  let rate = Number(speed.value)
  let displayedSecond
  let displayedDate

  function showDate(day) {
    date.value = day
    if (displayedDate === day) return
    displayedDate = day
    weekday.textContent = weekdayFormat.format(Date.parse(day))
  }

  function showTime(value, force = false) {
    const second = Math.floor(value / 1000)
    if (displayedSecond !== second) {
      displayedSecond = second
      timeline.value = String(second - bounds.start / 1000)
      timeline.setAttribute('aria-valuetext', formatClock(value))
      if (force || document.activeElement !== time) time.value = timeAt(value)
    }
    play.textContent = startTick === null ? 'Play' : 'Pause'
  }

  function read() {
    const value = replayPosition(timestamp, startTick, rate, bounds.end, performance.now())
    if (startTick !== null && value >= bounds.end - 1000) {
      timestamp = value
      startTick = null
    }
    showTime(value)
    return value
  }

  function pause() {
    if (!bounds || startTick === null) return
    timestamp = read()
    startTick = null
    showTime(timestamp)
  }

  function setDay(day, position) {
    selectedDate = day
    showDate(day)
    bounds = dayBounds(day)
    timestamp = position ?? bounds.start
    startTick = null
    timeline.max = String((bounds.end - bounds.start) / 1000 - 1)
    for (const tick of ticks) {
      const label = tick.textContent.trim()
      const position = label === '24:00' ? bounds.end : seekTime(day, label, bounds, bounds.start)
      tick.style.setProperty('--tick-position', `${100 * (position - bounds.start) / (bounds.end - bounds.start)}%`)
    }
    displayedSecond = undefined
    showTime(timestamp, true)
  }

  function initialize([first, last]) {
    date.min = first
    date.max = last
    if (bounds && selectedDate >= first && selectedDate <= last) {
      showDate(selectedDate)
      displayedSecond = undefined
      showTime(timestamp, true)
      return
    }
    const now = Date.now()
    const today = dateAt(now)
    if (today >= first && today <= last) setDay(today, Math.floor(now / 1000) * 1000)
    else setDay(last)
  }

  function showNow(value) {
    showDate(dateAt(value))
    time.value = timeAt(value)
  }

  function seek(value) {
    timestamp = value
    if (startTick !== null) startTick = performance.now()
    displayedSecond = undefined
    message.textContent = ''
    read()
    refresh(true)
  }

  date.addEventListener('change', () => {
    if (!date.value || !date.validity.valid) {
      showDate(selectedDate)
      message.textContent = 'Choose a date covered by the local timetable.'
      return
    }
    setDay(date.value)
    message.textContent = ''
    refresh(true)
  })
  time.addEventListener('change', () => {
    const value = seekTime(date.value, time.value, bounds, read())
    if (value === null) {
      message.textContent = 'That clock time is unavailable on this date. Choose a time on the timeline.'
      return
    }
    seek(value)
  })
  time.addEventListener('blur', () => {
    if (bounds && !panel.disabled) time.value = timeAt(read())
  })
  timeline.addEventListener('input', () => seek(bounds.start + Number(timeline.value) * 1000))
  speed.addEventListener('input', () => {
    timestamp = read()
    if (startTick !== null) startTick = performance.now()
    rate = Number(speed.value)
    speedLabel.value = `${rate}×`
    refresh(false)
  })
  play.addEventListener('click', () => {
    if (startTick !== null) {
      pause()
      refresh(false)
      return
    }
    const atEnd = timestamp >= bounds.end - 1000
    if (atEnd) timestamp = bounds.start
    startTick = performance.now()
    showTime(timestamp)
    refresh(atEnd)
  })

  return { initialize, pause, read, seek, showNow, isPlaying: () => startTick !== null }
}
