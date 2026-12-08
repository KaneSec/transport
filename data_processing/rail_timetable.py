"""Build browser-ready timetable assets from local passenger rail GTFS feeds."""

import json
import math
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
from zoneinfo import ZoneInfo

from rail_gtfs import read_table

MELBOURNE = ZoneInfo("Australia/Melbourne")
WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
RAIL_FEEDS = {"1": ("Regional", "2"), "2": ("Metro", "400")}


def gtfs_date(value):
    return date(int(value[:4]), int(value[4:6]), int(value[6:8]))


def gtfs_seconds(value):
    hours, minutes, seconds = map(int, value.split(":"))
    return hours * 3600 + minutes * 60 + seconds


def service_origin(day, timezone=MELBOURNE):
    noon = datetime.combine(day, time(12), tzinfo=timezone)
    return int(noon.timestamp()) - 12 * 3600


def service_days(feed):
    active = defaultdict(set)
    files = set(feed.namelist())
    if "calendar.txt" in files:
        for row in read_table(feed, "calendar.txt"):
            day = gtfs_date(row["start_date"])
            end = gtfs_date(row["end_date"])
            while day <= end:
                if row[WEEKDAYS[day.weekday()]] == "1":
                    active[day].add(row["service_id"])
                day += timedelta(days=1)
    if "calendar_dates.txt" in files:
        for row in read_table(feed, "calendar_dates.txt"):
            services = active[gtfs_date(row["date"])]
            if row["exception_type"] == "1":
                services.add(row["service_id"])
            elif row["exception_type"] == "2":
                services.discard(row["service_id"])
    return active


def compact_shape(points, tolerance_metres=8):
    """Keep points where distance interpolation would otherwise leave the alignment."""
    if len(points) < 3:
        return points
    keep = {0, len(points) - 1}
    intervals = [(0, len(points) - 1)]
    longitude_scale = 111_320 * math.cos(math.radians(points[0][1]))
    while intervals:
        start, end = intervals.pop()
        distance, lat, lon = points[start]
        end_distance, end_lat, end_lon = points[end]
        threshold = tolerance_metres ** 2
        split = None
        for index in range(start + 1, end):
            pt_distance, pt_lat, pt_lon = points[index]
            fraction = (pt_distance - distance) / (end_distance - distance)
            dy = (pt_lat - (lat + fraction * (end_lat - lat))) * 111_320
            dx = (pt_lon - (lon + fraction * (end_lon - lon))) * longitude_scale
            error = dx * dx + dy * dy
            if error > threshold:
                threshold, split = error, index
        if split is not None:
            keep.add(split)
            intervals.extend(((start, split), (split, end)))
    return [points[index] for index in sorted(keep)]


def build_feed(feed, branch, network_for_route, route_display_name=None):
    routes = {}
    for row in read_table(feed, "routes.txt"):
        network = network_for_route(row)
        if network and row["route_short_name"].strip().casefold() != "replacement bus":
            display_name = route_display_name(row) if route_display_name else None
            name = display_name or row["route_long_name"] or row["route_short_name"] or row["route_id"]
            routes[row["route_id"]] = {"name": name, "network": network}

    days = service_days(feed)
    eligible = set().union(*days.values())
    trips = {
        row["trip_id"]: row for row in read_table(feed, "trips.txt")
        if row["route_id"] in routes and row["service_id"] in eligible
    }
    points = {trip["shape_id"]: [] for trip in trips.values() if trip["shape_id"]}
    for row in read_table(feed, "shapes.txt"):
        if row["shape_id"] in points and row["shape_dist_traveled"]:
            points[row["shape_id"]].append((
                int(row["shape_pt_sequence"]), float(row["shape_dist_traveled"]),
                round(float(row["shape_pt_lat"]), 6), round(float(row["shape_pt_lon"]), 6),
            ))

    shapes = {}
    for shape_id, vertices in points.items():
        ordered = sorted(vertices)
        if any(b[1] < a[1] for a, b in zip(ordered, ordered[1:])):
            continue
        unique = {distance: (distance, lat, lon) for _, distance, lat, lon in ordered}
        if len(unique) >= 2:
            shapes[f"{branch}:{shape_id}"] = compact_shape(list(unique.values()))
    stops = {row["stop_id"]: row["stop_name"].strip() for row in read_table(feed, "stops.txt")}
    calls = defaultdict(list)
    for row in read_table(feed, "stop_times.txt"):
        if row["trip_id"] in trips:
            calls[row["trip_id"]].append((
                int(row["stop_sequence"]), row["arrival_time"], row["departure_time"],
                row["shape_dist_traveled"], row["stop_id"],
            ))

    schedules = defaultdict(list)
    stop_names = {}
    skipped = 0
    for trip_id, trip in sorted(trips.items()):
        shape_id = f'{branch}:{trip["shape_id"]}'
        shape = shapes.get(shape_id)
        try:
            itinerary = [
                [gtfs_seconds(arrival), gtfs_seconds(departure), float(distance), f"{branch}:{stop_id}"]
                for _, arrival, departure, distance, stop_id in sorted(calls[trip_id])
            ]
        except ValueError:
            skipped += 1
            continue
        if not shape or len(itinerary) < 2 or any(
            a > d or not shape[0][0] - 1 <= distance <= shape[-1][0] + 1
            for a, d, distance, _ in itinerary
        ) or any(b[0] < a[1] or b[2] < a[2] for a, b in zip(itinerary, itinerary[1:])):
            skipped += 1
            continue
        for _, _, _, stop_id in itinerary:
            raw_id = stop_id.split(":", 1)[1]
            stop_names[stop_id] = stops.get(raw_id, raw_id)
        schedules[f'{branch}:{trip["service_id"]}'].append({
            "id": f"{branch}:{trip_id}",
            "route": f'{branch}:{trip["route_id"]}',
            "shape": shape_id,
            "destination": trip["trip_headsign"],
            "calls": itinerary,
        })

    return {
        "days": {day: {f"{branch}:{service}" for service in services} for day, services in days.items()},
        "routes": {f"{branch}:{route_id}": route for route_id, route in routes.items()},
        "shapes": shapes,
        "stops": stop_names,
        "schedules": schedules,
        "skipped": skipped,
    }


def write_asset(output, payload, suffix):
    content = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    name = f"{suffix}-{sha256(content.encode('utf-8')).hexdigest()[:16]}.json"
    path = output / name
    if not path.exists():
        temporary_path = path.with_suffix(".tmp")
        temporary_path.write_text(content, encoding="utf-8")
        temporary_path.replace(path)
    return name


def melbourne_feeds(gtfs_path):
    with ZipFile(gtfs_path) as archive:
        for branch, (network, route_type) in RAIL_FEEDS.items():
            with ZipFile(BytesIO(archive.read(f"{branch}/google_transit.zip"))) as feed:
                yield build_feed(
                    feed, branch, lambda row: network if row["route_type"] == route_type else None
                )


def export_melbourne_timetable(gtfs_path, output):
    return export_timetable(melbourne_feeds(gtfs_path), output, MELBOURNE)


def export_sydney_timetable(gtfs_path, output, network_for_route, route_display_name=None):
    def feeds():
        with ZipFile(gtfs_path) as feed:
            yield build_feed(feed, "sydney", network_for_route, route_display_name)

    return export_timetable(feeds(), output, ZoneInfo("Australia/Sydney"))


def export_timetable(feeds, output, timezone):
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    manifest = {"version": 1, "days": {}, "routes": {}, "stops": {}, "services": {}, "shapes": {}}
    dates = defaultdict(set)
    skipped = count = 0
    for data in feeds:
        skipped += data["skipped"]
        for day, services in data["days"].items():
            dates[day].update(services)
        manifest["routes"].update(data["routes"])
        manifest["stops"].update(data["stops"])
        used_shapes = set()
        for service, trips in sorted(data["schedules"].items()):
            count += len(trips)
            used_shapes.update(trip["shape"] for trip in trips)
            manifest["services"][service] = {
                "file": write_asset(output, trips, "service"),
                "first": min(trip["calls"][0][0] for trip in trips),
                "last": max(trip["calls"][-1][0] for trip in trips),
            }
        # Bundle adjacent shape IDs to limit requests without loading the whole feed.
        shapes = sorted(used_shapes)
        for offset in range(0, len(shapes), 32):
            ids = shapes[offset:offset + 32]
            name = write_asset(output, {key: data["shapes"][key] for key in ids}, "shapes")
            manifest["shapes"].update(dict.fromkeys(ids, name))
        del data

    if not count or not dates:
        raise ValueError("The archive contained no usable scheduled rail trips.")
    for day in sorted(dates):
        manifest["days"][day.isoformat()] = {
            "origin": service_origin(day, timezone),
            "services": sorted(dates[day] & manifest["services"].keys()),
        }
    manifest["coverage"] = [min(dates).isoformat(), max(dates).isoformat()]
    manifest_path = output / "manifest.json"
    temporary_manifest = manifest_path.with_suffix(".tmp")
    temporary_manifest.write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temporary_manifest.replace(manifest_path)
    return count, skipped, manifest["coverage"]
