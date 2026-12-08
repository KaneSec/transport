# Victoria by Rail

The station map uses D3, Leaflet, and MapLibre with OpenStreetMap vector tiles. Station data comes from the
[Transport Victoria GTFS Schedule](https://opendata.transport.vic.gov.au/dataset/gtfs-schedule).

## Run locally

Use Node.js 24. In the VS Code terminal at the repo root, run:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. The rail basemap requires WebGL and internet access. Set
`VITE_OSM_VECTOR_TILEJSON` before starting Vite or building to use a different
Shortbread-compatible vector tile source.
To check the production build locally, run `npm run build` and `npm run preview`.

## Publish on GitHub Pages

Set the repository’s Pages publishing source to **GitHub Actions**. The
**Deploy rail maps to GitHub Pages** workflow installs dependencies, builds the
site, and publishes `dist/` on pushes to `main`. You can also run the workflow
manually from the Actions tab.

### Publish timetable overlays

Run the timetable export cell in both notebooks, then package the generated
browser files and upload them as a versioned GitHub release asset. From the
repository root, using an authenticated GitHub CLI:

```sh
timetable_tag="pages-timetables-$(date -u +%Y%m%d-%H%M%S)"
timetable_folder="$(mktemp -d)"
python3 scripts/pages_timetables.py src/public/timetable \
  --archive "$timetable_folder/pages-timetables.tar.gz"
gh release create "$timetable_tag" "$timetable_folder/pages-timetables.tar.gz" \
  --title "Pages timetable exports" --notes "Browser timetable estimates derived from Transport Victoria and Transport for NSW GTFS schedules." \
  --prerelease --latest=false
gh variable set PAGES_TIMETABLE_RELEASE --body "$timetable_tag"
gh workflow run deploy-pages.yml --ref main
```

Future builds reuse the release named by `PAGES_TIMETABLE_RELEASE` until you
publish a new export and update the variable. The workflow checks both
manifests and every referenced file before publishing. The archive contains
generated browser data. Keep the original GTFS ZIPs local.

The estimates use adapted GTFS schedule data from
[Transport Victoria](https://opendata.transport.vic.gov.au/dataset/gtfs-schedule)
and [Transport for NSW](https://opendata.transport.nsw.gov.au/data/dataset/timetables-complete-gtfs)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Refresh station data

Place the GTFS archive at `data_processing/data/melbourne/gtfs.zip`. Open
`data_processing/melbourne.ipynb` in VS Code, select a Python 3 kernel, and choose
**Run All**. The notebook regenerates `train_stations.csv` and `train_routes.geojson` beside the ZIP.
It reads The Overland from the Victorian interstate feed and the Sydney XPT from
the Transport for NSW data in the Sydney exports. Run the Sydney notebook first if
you need to regenerate those exports.
Use the **Select a train line** dropdown or select a route in a station’s
details to highlight it on the map.
Reload the dev page or rebuild the production site to see refreshed data.

### Melbourne and Sydney timetable estimates

Run the **Export local scheduled trains** cell in `data_processing/melbourne.ipynb`
or `data_processing/sydney.ipynb` after loading the city's local GTFS ZIP.
Each notebook writes browser assets to its own folder under
`src/public/timetable/`. The archives and generated timetable assets are ignored
by Git. Open the city with `npm run dev`. **Show trains** is on by default,
and **Now** follows the city's local clock.
**Replay** lets you choose a date and time from the export and play it back at
1×–120×, with a default speed of 60×. The markers estimate train positions
from the timetable.

## Add a city

The home page lists city maps. To add a city, create a folder under `src/cities/` with its
map page and preview screenshot. Add a card linking to that folder in
`src/index.html`, and register the new page under the build inputs in
`vite.config.js`. Use relative links so the pages work under a repository URL.

The Melbourne basemap uses OpenStreetMap’s Shortbread forest and park polygons
for greenspace.

## Refresh Sydney station and route data

Place `full_greater_sydney_gtfs_static_0.zip` in
`data_processing/data/sydney/`. Open `data_processing/sydney.ipynb` in VS Code
and run all cells with Python 3. The notebook exports the station CSV and route
GeoJSON for Sydney Trains, Sydney Metro, Intercity and NSW TrainLink Regional
services. Sydney station data comes from
[Transport for NSW](https://opendata.transport.nsw.gov.au/developers/documentation).
