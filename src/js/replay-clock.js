export function createReplayClock(timeZone) {
  const localDate = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  })
  const localTime = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  const localClock = new Intl.DateTimeFormat('en-AU', {
    timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23', timeZoneName: 'short',
  })

  function dateAt(timestamp) {
    const parts = Object.fromEntries(localDate.formatToParts(timestamp).map(({ type, value }) => [type, value]))
    return `${parts.year}-${parts.month}-${parts.day}`
  }

  function timeAt(timestamp) {
    return localTime.format(timestamp)
  }

  function formatClock(timestamp) {
    return localClock.format(timestamp)
  }

  function midnight(date) {
    const utc = Date.parse(`${date}T00:00:00Z`) / 1000
    let early = utc - 86400
    let late = utc + 86400
    // Find the first second whose local date is this day or later.
    while (early < late) {
      const middle = Math.floor((early + late) / 2)
      if (dateAt(middle * 1000) < date) early = middle + 1
      else late = middle
    }
    return early * 1000
  }

  function dayBounds(date) {
    const tomorrow = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
    return { start: midnight(date), end: midnight(tomorrow) }
  }

  function seekTime(date, time, bounds, reference) {
    const target = time.length === 5 ? `${time}:00` : time
    const wallTime = Date.parse(`${date}T${target}Z`)
    if (!Number.isFinite(wallTime)) return null

    // A clock change can give this day two offsets and a repeated or skipped hour.
    const offsets = new Set([bounds.start, bounds.end - 1000].map(timestamp =>
      Date.parse(`${date}T${timeAt(timestamp)}Z`) - timestamp))
    const matches = [...offsets].map(offset => wallTime - offset)
      .filter(timestamp => timestamp >= bounds.start && timestamp < bounds.end && timeAt(timestamp) === target)
    return matches.sort((a, b) => Math.abs(a - reference) - Math.abs(b - reference) || a - b)[0] ?? null
  }

  return { dateAt, timeAt, formatClock, dayBounds, seekTime }
}

export function replayPosition(timestamp, startTick, speed, end, tick) {
  return Math.min(end - 1000, timestamp + (startTick === null ? 0 : (tick - startTick) * speed))
}
