import { countTrainsByQuarterHour, quarterHour, serviceWindows } from './train-timetable.js'

export function addTimetableBarChart(timeline, load, clock, seek) {
  const chart = document.createElement('div')
  chart.className = 'timetable-bar-chart'
  const countLabel = chart.appendChild(document.createElement('span'))
  countLabel.className = 'timetable-bar-count'
  countLabel.setAttribute('aria-hidden', 'true')
  const plot = chart.appendChild(document.createElement('div'))
  plot.className = 'timetable-bars'
  plot.setAttribute('role', 'group')
  plot.setAttribute('aria-label', 'Bar chart of scheduled trains per 15 minutes')
  timeline.closest('#scheduled-trains').classList.add('has-timetable-bar-chart')
  timeline.prepend(chart)

  let key
  let request
  let start
  let currentIndex
  let replaying
  let bars = []

  function highlight(index) {
    const current = bars[index]
    if (!current) return
    const previous = plot.querySelector('.current')
    previous?.classList.remove('current')
    previous?.removeAttribute('aria-current')
    current.classList.add('current')
    current.setAttribute('aria-current', 'time')
    countLabel.textContent = current.dataset.countLabel
    if (!plot.contains(document.activeElement)) {
      plot.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1')
      current.tabIndex = 0
    }
  }

  function showCounts(counts) {
    const peak = Math.max(1, ...counts)
    bars = counts.map((count, index) => {
      const bar = document.createElement('span')
      const time = (start + index * quarterHour) * 1000
      const from = clock.timeAt(time).slice(0, 5)
      const to = clock.timeAt(time + quarterHour * 1000).slice(0, 5)
      const unit = count === 1 ? 'train' : 'trains'
      bar.dataset.countLabel = `${count} ${unit} (${from} - ${to})`
      bar.title = `${count} scheduled ${unit} from ${from} to ${to}`
      bar.setAttribute('role', 'button')
      bar.setAttribute('aria-label', bar.title)
      bar.tabIndex = -1
      bar.style.setProperty('--bar-height', `${100 * count / peak}%`)
      return bar
    })
    plot.replaceChildren(...bars)
    highlight(currentIndex)
  }

  function reset() {
    key = undefined
    request = undefined
    bars = []
    countLabel.textContent = ''
    plot.replaceChildren()
    plot.setAttribute('aria-label', 'Bar chart of scheduled trains per 15 minutes')
  }

  async function update(timestamp, filters, manifest, canSeek) {
    if (replaying !== canSeek) {
      replaying = canSeek
      plot.classList.toggle('can-seek', replaying)
      plot.setAttribute('aria-disabled', String(!replaying))
    }
    const date = clock.dateAt(timestamp)
    const nextKey = JSON.stringify([date, filters.network, filters.routeIds])
    if (key === nextKey) {
      const index = Math.floor((timestamp / 1000 - start) / quarterHour)
      if (index !== currentIndex) {
        currentIndex = index
        highlight(index)
      }
      return
    }

    reset()
    key = nextKey
    const currentRequest = request = Symbol()
    const bounds = clock.dayBounds(date)
    start = bounds.start / 1000
    const end = bounds.end / 1000
    currentIndex = Math.floor((timestamp / 1000 - start) / quarterHour)
    const windows = serviceWindows(manifest, start, end - 1)
    try {
      const bundles = await Promise.all(windows.map(({ file }) => load(file)))
      if (request !== currentRequest) return
      if (!windows.length && !Object.hasOwn(manifest.days, date)) {
        return
      }
      showCounts(countTrainsByQuarterHour(windows, bundles, start, end, manifest.routes, filters))
    } catch {
      if (request === currentRequest) plot.setAttribute('aria-label', 'Scheduled train counts unavailable')
    }
  }

  plot.addEventListener('click', event => {
    const index = bars.indexOf(event.target)
    if (replaying && index >= 0) seek((start + index * quarterHour) * 1000)
  })
  plot.addEventListener('keydown', event => {
    const index = bars.indexOf(event.target)
    if (index < 0) return
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: bars.length - 1 }[event.key]
    if (next !== undefined) {
      event.preventDefault()
      const target = bars[Math.max(0, Math.min(next, bars.length - 1))]
      plot.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1')
      target.tabIndex = 0
      target.focus({ preventScroll: true })
    } else if (replaying && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      seek((start + index * quarterHour) * 1000)
    }
  })

  return { reset, update }
}
