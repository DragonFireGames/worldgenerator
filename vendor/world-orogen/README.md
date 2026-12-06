# Vendored World Orogen tectonic engine

This directory contains portions of **World Orogen V2**, from
[raguilar011095/planet_heightmap_generation](https://github.com/raguilar011095/planet_heightmap_generation).

- Upstream snapshot: `ed466f9db71292e912d8d0160e689a67a994f2d9`
- Upstream license: GNU General Public License, version 3.0 (see [LICENSE](./LICENSE))
- Upstream project documentation: [V2 README](https://github.com/raguilar011095/planet_heightmap_generation/blob/ed466f9db71292e912d8d0160e689a67a994f2d9/v2/README.md)
- Main design reference: [V2 tectonic history design](https://github.com/raguilar011095/planet_heightmap_generation/blob/ed466f9db71292e912d8d0160e689a67a994f2d9/plans/V2_TECTONIC_HISTORY_DESIGN.md)

The vendored modules retain their upstream source comments and relative module structure. They implement the plate-frame crust model, tectonic history, boundary and collision records, and tectonic terrain synthesis.

## Local integration changes

The following integration changes are made in this repository:

- `v2/js/app/history-runner.js` and `v2/js/terrain/terrain-mesh.js`: allow the application-owned worker to run the history and mesh builds without spawning nested workers.
- `v2/js/app/phases/phase8a-terrain.js`: forwards the phase's frame callback so the host can show early plate snapshots while history is being generated.
- `src/orogen-worker.js`: runs the vendored engine, renders its available layers to an equirectangular globe texture, and streams preview/final maps to the host.
- `src/orogen-bridge.js`: small main-thread worker bridge.

The upstream code remains GPL-3.0. The local integration files outside this directory are part of the World Generator project and should be distributed in a way that complies with the GPL obligations that apply to this combined use.
