"""Validate the two browser timetables and optionally package them for Pages."""

import argparse
import json
import re
import tarfile
from pathlib import Path

CITIES = ("melbourne", "sydney")
ASSET_NAME = re.compile(r"(?:service|shapes)-[0-9a-f]{16}\.json")


def timetable_files(root):
    for city in CITIES:
        directory = root / city
        manifest_path = directory / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest["version"] != 1 or not all(manifest[key] for key in ("days", "services", "shapes")):
            raise ValueError(f"{city}: expected a populated version 1 timetable")

        filenames = set(manifest["shapes"].values())
        filenames.update(service["file"] for service in manifest["services"].values())
        yield manifest_path
        for name in sorted(filenames):
            if not ASSET_NAME.fullmatch(name):
                raise ValueError(f"{city}: invalid timetable asset name {name!r}")
            asset = directory / name
            if not asset.is_file() or asset.stat().st_size == 0:
                raise ValueError(f"{city}: missing or empty timetable asset {name}")
            yield asset

        first, last = manifest["coverage"]
        print(f"{city}: validated {len(filenames)} bundles covering {first} to {last}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="directory containing the Melbourne and Sydney timetable folders")
    parser.add_argument("--archive", type=Path, help="write a gzip archive containing only referenced files")
    args = parser.parse_args()
    files = list(timetable_files(args.root))
    if args.archive:
        with tarfile.open(args.archive, "w:gz") as archive:
            for asset in files:
                archive.add(asset, arcname=asset.relative_to(args.root), recursive=False)


if __name__ == "__main__":
    main()
