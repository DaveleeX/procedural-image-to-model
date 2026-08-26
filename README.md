# Procedural Image to ForgeCAD

Reconstruct high-fidelity, editable procedural CAD models from reference images. Geometry is authored from ForgeCAD primitives, sketches, extrusions, sweeps, and booleans — not from generated meshes.

This repository is the `forgecad-procedural-image-to-model` agent skill: evidence intake, modular construction, render–compare iteration, export audit, and a deterministic readiness gate.

## What it does

1. Treats source photos as evidence, not as geometry.
2. Builds a readable `.forge.js` module tree instead of a one-shot mesh.
3. Renders against a locked reference camera and iterates until silhouette, camera, counts, and identity features pass.
4. Delivers audited source plus STL/GLB, with inferred regions documented.

## Layout

```
SKILL.md                  Agent instructions
agents/openai.yaml        Display name and default prompt
assets/cover.png          Workflow cover
assets/templates/         Evidence and readiness Markdown templates
references/               Workflow, rubric, and deployment contracts
scripts/bootstrap.sh      macOS / Linux bootstrap
scripts/bootstrap.ps1     Windows bootstrap
scripts/readiness_gate.py Delivery completeness gate
```

## Bootstrap

Requires Node.js/npm to install the `forgecad` CLI locally under `<target>/.tools`.

```bash
chmod +x scripts/bootstrap.sh
./scripts/bootstrap.sh --target ./procedural-cad --skip-run
```

`--skip-run` is required unless the target already contains `main.forge.js`. Pass `--agent codex|claude|opencode` to install ForgeCAD's public skill library for that host.

Windows:

```powershell
./scripts/bootstrap.ps1 -Target ./procedural-cad -SkipRun
```

## Use as a skill

Copy this folder into your agent's skills directory, or point the agent at `SKILL.md`. The default prompt is in `agents/openai.yaml`.

## Quality gates

`scripts/readiness_gate.py` checks that evidence docs, modular ForgeCAD sources, comparison images, and exports exist. Visual truth still requires inspecting comparison images against `references/fidelity-rubric.md`.
