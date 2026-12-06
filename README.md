# World Generator

A procedural worldbuilding application developed as separate source files and exported as one standalone HTML document.

## Development

Serve the repository root over HTTP(S) and open index.html. IndexedDB and the source exporter work best from an HTTP origin.

- index.html — application shell
- styles.css — interface styling
- src/storage.js — IndexedDB projects, checkpoints, assets, and settings
- src/world.js — deterministic astronomy and planetary-system initial conditions
- src/app.js — application state and UI orchestration
- exporter.html — assembles the development sources into world-generator.html

## Standalone export

Open exporter.html from the same hosted origin as the source files and select Build standalone HTML. The exporter embeds CSS and JavaScript in dependency order. The resulting HTML has no external application-file dependencies.

## Current scope

The first generator creates deterministic single-star system initial conditions. Orbital periods use the two-body Kepler relation and SI constants. Planet classes, masses, and orbit placement are procedural estimates, not a validated protoplanetary-disk formation simulation. Multi-star systems, moon generation, N-body integration, planetary geology, and the WebGPU renderer are future stages.

Project metadata and checkpoints are stored locally in IndexedDB. The application's project export creates a separate .world.json data file; this is distinct from the standalone HTML exporter.
