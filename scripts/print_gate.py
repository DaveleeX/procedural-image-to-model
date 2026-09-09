#!/usr/bin/env python3
"""Reject STL exports that cannot be printed as a physical figure.

This gate reads triangle soup and checks topology, orientation, shell layout,
size, and a thickness proxy. It answers "can a slicer turn this into a solid
object", not "does it look like the reference". Self-intersection and true
minimum wall thickness need a mesh tool or slicer preview; both are reported
as out of scope instead of being silently assumed to pass.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from array import array
from pathlib import Path


# Conservative defaults for hobby machines. Override per printer/resin.
PROCESSES = {
    "fdm": {
        "min_wall": 1.2,          # three 0.4 mm extrusions
        "min_feature": 0.8,
        "build": (220.0, 220.0, 250.0),
        "sealed_cavity_fatal": False,
    },
    "resin": {
        "min_wall": 1.0,
        "min_feature": 0.4,
        "build": (143.0, 89.0, 175.0),
        "sealed_cavity_fatal": True,   # trapped resin, suction cups, blowout
    },
}


SHELL_LIST_LIMIT = 6


class MeshError(Exception):
    pass


def load_stl(path: Path) -> array:
    """Return a flat float array of 9 coordinates per triangle."""
    data = path.read_bytes()
    if len(data) < 15:
        raise MeshError("file is too small to contain a mesh")

    if len(data) >= 84:
        count = struct.unpack_from("<I", data, 80)[0]
        if len(data) == 84 + 50 * count and count > 0:
            return _load_binary(data, count)

    if data.lstrip()[:5].lower() == b"solid":
        return _load_ascii(data)

    raise MeshError("not a readable binary or ASCII STL")


def _load_binary(data: bytes, count: int) -> array:
    coords = array("f")
    body = memoryview(data)[84:]
    for record in struct.iter_unpack("<12fH", body):
        coords.extend(record[3:12])
    if len(coords) != count * 9:
        raise MeshError("binary STL triangle count does not match payload")
    return coords


def _load_ascii(data: bytes) -> array:
    coords = array("f")
    for line in data.decode("utf-8", "replace").splitlines():
        parts = line.split()
        if len(parts) == 4 and parts[0] == "vertex":
            try:
                coords.extend(float(p) for p in parts[1:])
            except ValueError as exc:
                raise MeshError(f"unparsable vertex line: {line.strip()[:80]}") from exc
    if not coords or len(coords) % 9:
        raise MeshError("ASCII STL has no complete triangles")
    return coords


class DisjointSet:
    def __init__(self, size: int) -> None:
        self.parent = list(range(size))

    def find(self, item: int) -> int:
        parent = self.parent
        root = item
        while parent[root] != root:
            root = parent[root]
        while parent[item] != root:
            parent[item], item = root, parent[item]
        return root

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def analyze(coords: array) -> dict:
    triangle_count = len(coords) // 9
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    for axis in range(3):
        for index in range(axis, len(coords), 3):
            value = coords[index]
            if value < lo[axis]:
                lo[axis] = value
            if value > hi[axis]:
                hi[axis] = value
    diagonal = math.dist(lo, hi)
    # STL stores float32, so weld well above its relative precision.
    eps = max(diagonal * 1e-6, 1e-9)
    inv_eps = 1.0 / eps

    vertex_ids: dict[tuple[int, int, int], int] = {}
    triangle_vertices = array("i")
    for base in range(0, len(coords), 3):
        key = (
            int(round(coords[base] * inv_eps)),
            int(round(coords[base + 1] * inv_eps)),
            int(round(coords[base + 2] * inv_eps)),
        )
        vertex_id = vertex_ids.get(key)
        if vertex_id is None:
            vertex_id = len(vertex_ids)
            vertex_ids[key] = vertex_id
        triangle_vertices.append(vertex_id)

    joins = DisjointSet(triangle_count)
    # edge key -> [use count, direction balance, first triangle]
    edges: dict[tuple[int, int], list[int]] = {}
    degenerate = 0
    duplicates = 0
    collapsed = bytearray(triangle_count)
    seen_faces: set[tuple[int, int, int]] = set()

    for tri in range(triangle_count):
        a, b, c = triangle_vertices[tri * 3 : tri * 3 + 3]
        if a == b or b == c or a == c:
            degenerate += 1
            collapsed[tri] = 1
            continue
        face = tuple(sorted((a, b, c)))
        if face in seen_faces:
            duplicates += 1
        else:
            seen_faces.add(face)
        for start, end in ((a, b), (b, c), (c, a)):
            if start < end:
                key, direction = (start, end), 1
            else:
                key, direction = (end, start), -1
            record = edges.get(key)
            if record is None:
                edges[key] = [1, direction, tri]
            else:
                record[0] += 1
                record[1] += direction
                joins.union(record[2], tri)

    shells: dict[int, dict] = {}
    total_volume = 0.0
    for tri in range(triangle_count):
        # Collapsed triangles carry no edges, so they would otherwise each
        # register as their own zero-volume shell.
        if collapsed[tri]:
            continue
        base = tri * 9
        ax, ay, az = coords[base], coords[base + 1], coords[base + 2]
        bx, by, bz = coords[base + 3], coords[base + 4], coords[base + 5]
        cx, cy, cz = coords[base + 6], coords[base + 7], coords[base + 8]
        ux, uy, uz = bx - ax, by - ay, bz - az
        vx, vy, vz = cx - ax, cy - ay, cz - az
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        area = 0.5 * math.sqrt(nx * nx + ny * ny + nz * nz)
        volume = (
            ax * (by * cz - bz * cy)
            + bx * (cy * az - cz * ay)
            + cx * (ay * bz - az * by)
        ) / 6.0
        total_volume += volume

        shell = shells.setdefault(
            joins.find(tri),
            {
                "triangles": 0,
                "area": 0.0,
                "volume": 0.0,
                "boundary_edges": 0,
                "nonmanifold_edges": 0,
                "flipped_edges": 0,
                "lo": [math.inf] * 3,
                "hi": [-math.inf] * 3,
            },
        )
        shell["triangles"] += 1
        shell["area"] += area
        shell["volume"] += volume
        for axis, values in enumerate(((ax, bx, cx), (ay, by, cy), (az, bz, cz))):
            shell["lo"][axis] = min(shell["lo"][axis], *values)
            shell["hi"][axis] = max(shell["hi"][axis], *values)

    boundary_edges = nonmanifold_edges = flipped_edges = 0
    for count, balance, first in edges.values():
        shell = shells[joins.find(first)]
        if count == 1:
            boundary_edges += 1
            shell["boundary_edges"] += 1
        elif count > 2:
            nonmanifold_edges += 1
            shell["nonmanifold_edges"] += 1
        elif balance != 0:
            flipped_edges += 1
            shell["flipped_edges"] += 1

    shell_list = []
    total_area = 0.0
    for shell in shells.values():
        size = [shell["hi"][axis] - shell["lo"][axis] for axis in range(3)]
        area = shell["area"]
        total_area += area
        shell_list.append(
            {
                "triangles": shell["triangles"],
                "area": area,
                "volume": shell["volume"],
                "size": size,
                "min_z": shell["lo"][2],
                "boundary_edges": shell["boundary_edges"],
                "nonmanifold_edges": shell["nonmanifold_edges"],
                "flipped_edges": shell["flipped_edges"],
                "thickness_proxy": (2.0 * abs(shell["volume"]) / area) if area else 0.0,
            }
        )
    shell_list.sort(key=lambda item: abs(item["volume"]), reverse=True)

    return {
        "triangles": triangle_count,
        "vertices": len(vertex_ids),
        "degenerate": degenerate,
        "duplicate_faces": duplicates,
        "weld_tolerance": eps,
        "boundary_edges": boundary_edges,
        "nonmanifold_edges": nonmanifold_edges,
        "flipped_edges": flipped_edges,
        "volume": total_volume,
        "area": total_area,
        # 2V/A is exact for a slab and, once cavities are subtracted from the
        # net volume, a fair estimate of the mean wall of a hollowed shell.
        "thickness_proxy": (2.0 * abs(total_volume) / total_area) if total_area else 0.0,
        "size": [hi[axis] - lo[axis] for axis in range(3)],
        "min_corner": lo,
        "max_corner": hi,
        "diagonal": diagonal,
        "shells": shell_list,
        "solid_shells": [s for s in shell_list if s["volume"] > 0.0],
        "sealed_cavities": [s for s in shell_list if s["volume"] < 0.0],
    }


def fits_build_volume(size: list[float], build: tuple[float, float, float]) -> bool:
    return all(a <= b for a, b in zip(sorted(size), sorted(build)))


def evaluate(stats: dict, settings: dict, options: argparse.Namespace) -> tuple[list[str], list[str]]:
    failures: list[str] = []
    notes: list[str] = []
    min_wall = settings["min_wall"]
    min_feature = settings["min_feature"]
    build = settings["build"]

    if stats["degenerate"] > options.max_degenerate:
        failures.append(
            f"{stats['degenerate']} degenerate (zero-area) triangles; allowed {options.max_degenerate}"
        )
    if stats["duplicate_faces"]:
        failures.append(
            f"{stats['duplicate_faces']} duplicate faces; bodies were stacked instead of unioned"
        )
    if stats["boundary_edges"]:
        failures.append(
            f"not watertight: {stats['boundary_edges']} open edges"
        )
    if stats["nonmanifold_edges"]:
        failures.append(
            f"not manifold: {stats['nonmanifold_edges']} edges shared by more than two faces"
        )
    if stats["flipped_edges"]:
        failures.append(
            f"inconsistent winding across {stats['flipped_edges']} edges; normals point both ways"
        )
    if stats["volume"] <= 0.0:
        failures.append(
            f"net volume is {stats['volume']:.3f} mm^3;"
            " the surface is inside-out or encloses nothing"
        )

    solids = len(stats["solid_shells"])
    if solids == 0:
        failures.append("no closed solid shell found")
    elif solids > options.max_shells:
        failures.append(
            f"{solids} separate solid shells; expected at most {options.max_shells}"
            " (union the bodies, or split into per-part files)"
        )

    cavities = stats["sealed_cavities"]
    if cavities:
        message = f"{len(cavities)} sealed internal cavity/cavities with no drain path"
        if not settings["sealed_cavity_fatal"]:
            notes.append(message + "; harmless as FDM infill, fatal for resin")
        elif options.allow_sealed_cavity:
            notes.append(message + "; accepted by --allow-sealed-cavity")
        else:
            failures.append(message + "; resin printing needs at least two drain holes")

    size = stats["size"]
    if not fits_build_volume(size, build):
        failures.append(
            f"bounding box {_fmt_size(size)} does not fit build volume {_fmt_size(list(build))};"
            " split the model and add keyed joints"
        )
    if min(size) < min_feature:
        failures.append(
            f"smallest bounding dimension {min(size):.3f} mm is below the {min_feature} mm"
            " minimum feature size; check units and scale"
        )

    proxy = stats["thickness_proxy"]
    if proxy < min_wall:
        failures.append(
            f"mean thickness proxy is {proxy:.3f} mm, below the {min_wall} mm minimum wall"
        )

    longest = max(size) if size else 0.0
    if longest < 1.0:
        notes.append(f"longest dimension is {longest:.4f}; the export is probably in metres, not mm")
    elif longest > 1000.0:
        notes.append(f"longest dimension is {longest:.1f} mm; check for a unit scale error")

    lowest = stats["min_corner"][2]
    if abs(lowest) > options.ground_tolerance:
        notes.append(
            f"lowest point sits at z={lowest:.3f} mm rather than the build plate"
        )

    return failures, notes


def _fmt_size(size: list[float]) -> str:
    return " x ".join(f"{value:.2f}" for value in size) + " mm"


def report(path: Path, stats: dict, failures: list[str], notes: list[str], settings: dict) -> None:
    print(f"PRINT GATE: {'FAIL' if failures else 'PASS'} — {path.name}")
    print(f"- triangles: {stats['triangles']} ({stats['vertices']} welded vertices)")
    print(f"- bounding box: {_fmt_size(stats['size'])}")
    print(f"- enclosed volume: {stats['volume'] / 1000.0:.2f} cm^3")
    print(
        f"- shells: {len(stats['solid_shells'])} solid, {len(stats['sealed_cavities'])} sealed cavity"
    )
    listed = stats["solid_shells"][:SHELL_LIST_LIMIT]
    for index, shell in enumerate(listed, start=1):
        print(
            f"  - solid {index}: {_fmt_size(shell['size'])},"
            f" {shell['volume'] / 1000.0:.2f} cm^3"
        )
    remaining = len(stats["solid_shells"]) - len(listed)
    if remaining > 0:
        print(f"  - ... and {remaining} more solid shells")
    print(
        f"- mean thickness proxy (2V/A): {stats['thickness_proxy']:.2f} mm"
        f" against a {settings['min_wall']} mm minimum wall"
    )
    for failure in failures:
        print(f"- FAIL: {failure}")
    for note in notes:
        print(f"- NOTE: {note}")
    print(
        "Out of scope: self-intersection, true minimum wall thickness, support strategy,"
        " and fit clearances. Verify those in a slicer or mesh tool before printing"
        f" (process preset: {settings['label']})."
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mesh", type=Path, nargs="+", help="STL file(s) to audit")
    parser.add_argument("--process", choices=sorted(PROCESSES), default="resin")
    parser.add_argument("--min-wall", type=float, help="override minimum wall in mm")
    parser.add_argument("--min-feature", type=float, help="override minimum feature in mm")
    parser.add_argument(
        "--build-volume",
        help="override build volume as X,Y,Z in mm",
    )
    parser.add_argument("--max-shells", type=int, default=1, help="solid shells allowed per file")
    parser.add_argument(
        "--max-degenerate", type=int, default=0, help="zero-area triangles tolerated"
    )
    parser.add_argument(
        "--allow-sealed-cavity",
        action="store_true",
        help="accept enclosed cavities on a resin preset when drain holes exist elsewhere",
    )
    parser.add_argument(
        "--ground-tolerance",
        type=float,
        default=0.01,
        help="how far above or below z=0 the lowest point may sit before it is reported",
    )
    parser.add_argument("--json", action="store_true", help="emit machine-readable results")
    args = parser.parse_args()

    settings = dict(PROCESSES[args.process])
    settings["label"] = args.process
    if args.min_wall is not None:
        settings["min_wall"] = args.min_wall
    if args.min_feature is not None:
        settings["min_feature"] = args.min_feature
    if args.build_volume:
        try:
            dimensions = tuple(float(part) for part in args.build_volume.split(","))
        except ValueError:
            parser.error("--build-volume must be three comma-separated numbers")
        if len(dimensions) != 3:
            parser.error("--build-volume must be three comma-separated numbers")
        settings["build"] = dimensions

    results = []
    exit_code = 0
    for path in args.mesh:
        try:
            stats = analyze(load_stl(path))
        except (OSError, MeshError) as exc:
            exit_code = 1
            if args.json:
                results.append({"file": str(path), "result": "fail", "failures": [str(exc)]})
            else:
                print(f"PRINT GATE: FAIL — {path.name}")
                print(f"- FAIL: {exc}")
            continue

        failures, notes = evaluate(stats, settings, args)
        if failures:
            exit_code = 1
        if args.json:
            results.append(
                {
                    "file": str(path),
                    "result": "fail" if failures else "pass",
                    "process": args.process,
                    "failures": failures,
                    "notes": notes,
                    "stats": {
                        key: value
                        for key, value in stats.items()
                        if key not in {"shells", "solid_shells", "sealed_cavities"}
                    },
                    "shells": stats["shells"],
                }
            )
        else:
            report(path, stats, failures, notes, settings)
            print()

    if args.json:
        print(json.dumps(results, indent=2))
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
