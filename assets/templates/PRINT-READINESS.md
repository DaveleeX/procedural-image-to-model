# Print readiness

## Intended process and machine

State process (FDM/resin/other), machine, nozzle or layer height, material, and the build volume the parts were checked against.

## Scale anchor

| Anchor | Value | Source | Consequence |
| --- | --- | --- | --- |

Record the chosen physical height and every dimension derived from it.

## Part breakdown

| Part | File | Size | Volume | Why split | Joint type | Clearance |
| --- | --- | --- | ---: | --- | --- | --- |

## Manufacturing gates

| Gate | Result | Evidence |
| --- | --- | --- |
| P1 watertight | | |
| P2 manifold | | |
| P3 normals and net volume | | |
| P4 solid shell count | | |
| P5 wall thickness | | |
| P6 build volume | | |
| P7 sealed cavities | | |
| P8 fit, supports, self-intersection | | |

Allowed results: Pass, Pass with inference, Fail, Out of scope. P8 is outside the script's scope and must name the tool or physical test used.

## Gate output

Paste the `scripts/print_gate.py` invocation and its result for every exported file.

## Slicer check

Record slicer, orientation, support strategy, previewed thin/missing regions, and estimated print time and material.

## Known limitations

List geometry that was simplified for printing, features at or below the process floor, untested fits, and any part that has not been physically printed.
