import csv
import json
from collections import defaultdict
from io import TextIOWrapper


def read_table(feed, filename):
    with TextIOWrapper(feed.open(filename), encoding="utf-8-sig", newline="") as source:
        yield from csv.DictReader(source)


def extract_rail_data(feed, feed_id, network_for_route, route_display_name=None):
    routes = {}
    networks = {}
    for row in read_table(feed, "routes.txt"):
        network = network_for_route(row)
        if network and row["route_short_name"].strip().casefold() != "replacement bus":
            route_id = row["route_id"]
            display_name = route_display_name(row) if route_display_name else None
            routes[route_id] = display_name or row["route_long_name"] or row["route_short_name"] or route_id
            networks[route_id] = network

    trip_routes = {}
    route_shapes = defaultdict(set)
    for trip in read_table(feed, "trips.txt"):
        route_id = trip["route_id"]
        if route_id in routes:
            trip_routes[trip["trip_id"]] = route_id
            if trip["shape_id"]:
                route_shapes[route_id].add(trip["shape_id"])
    stops = {row["stop_id"]: row for row in read_table(feed, "stops.txt")}
    station_routes = defaultdict(set)
    for call in read_table(feed, "stop_times.txt"):
        route = trip_routes.get(call["trip_id"])
        stop = stops.get(call["stop_id"])
        if route is None or stop is None:
            continue
        parent = stops.get(stop["parent_station"])
        station = parent if parent and parent["location_type"] == "1" else stop
        station_routes[station["stop_id"], networks[route]].add(route)

    stations = []
    for (stop_id, network), route_ids in station_routes.items():
        station = stops[stop_id]
        try:
            latitude = float(station["stop_lat"])
            longitude = float(station["stop_lon"])
        except ValueError:
            continue
        if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            continue
        stations.append({
            "station_id": f"{feed_id}:{stop_id}",
            "name": station["stop_name"],
            "latitude": latitude,
            "longitude": longitude,
            "network": network,
            "route_names": " | ".join(sorted({routes[route_id] for route_id in route_ids})),
            "route_options": json.dumps([
                {"id": f"{feed_id}:{route_id}", "name": routes[route_id]}
                for route_id in sorted(route_ids, key=lambda route_id: (routes[route_id], route_id))
            ]),
        })
    return stations, extract_route_geometry(feed, feed_id, networks, route_shapes)


def extract_route_geometry(feed, feed_id, networks, route_shapes):
    points = {shape_id: [] for shape_ids in route_shapes.values() for shape_id in shape_ids}
    if points:
        for row in read_table(feed, "shapes.txt"):
            if row["shape_id"] in points:
                coordinate = (round(float(row["shape_pt_lon"]), 5), round(float(row["shape_pt_lat"]), 5))
                points[row["shape_id"]].append((int(row["shape_pt_sequence"]), coordinate))
    shapes = {
        shape_id: [coordinate for _, coordinate in sorted(shape_points)]
        for shape_id, shape_points in points.items()
    }

    for route_id, shape_ids in sorted(route_shapes.items()):
        lines = []
        seen_segments = set()
        for shape_id in sorted(shape_ids):
            coordinates = shapes[shape_id]
            line = []
            for start, end in zip(coordinates, coordinates[1:]):
                if start == end:
                    continue
                segment = (min(start, end), max(start, end))
                if segment in seen_segments:
                    if line:
                        lines.append(line)
                        line = []
                    continue
                seen_segments.add(segment)
                if not line:
                    line.append(start)
                line.append(end)
            if line:
                lines.append(line)
        if lines:
            yield {
                "type": "Feature",
                "id": f"{feed_id}:{route_id}",
                "properties": {"network": networks[route_id]},
                "geometry": {"type": "MultiLineString", "coordinates": lines},
            }
