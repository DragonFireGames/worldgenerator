# World Generator

A procedural worldbuilding application developed as separate source files and exported as one standalone HTML document.

## Development

Serve the repository root over HTTP(S) and open index.html. IndexedDB and the source exporter work best from an HTTP origin.

- index.html — application shell
- styles.css — interface styling
- src/storage.js — IndexedDB projects, checkpoints, assets, and settings
- src/world.js — deterministic astronomy and planetary-system initial conditions
- src/renderer.js — progressive WebGPU path tracer, HDR environment loader, and camera controls
- src/app.js — application state and UI orchestration
- exporter.html — assembles the development sources into world-generator.html

## Standalone export

Open exporter.html from the same hosted origin as the source files and select Build standalone HTML. The exporter embeds CSS and JavaScript in dependency order. The resulting HTML has no external application-file dependencies.

## Current scope

The first generator creates deterministic single-star system initial conditions. Orbital periods use the two-body Kepler relation and SI constants. Planet classes, masses, and orbit placement are procedural estimates, not a validated protoplanetary-disk formation simulation. Multi-star systems, moon generation, N-body integration, and planetary geology are future stages. The current WebGPU viewport is a progressive spherical-body path tracer, not a complete physically based model of every material or atmospheric interaction.

Project metadata and checkpoints are stored locally in IndexedDB. The application's project export creates a separate .world.json data file; this is distinct from the standalone HTML exporter.


## Current renderer

The solar-system viewport uses a progressive WebGPU compute path tracer. It traces physically sized spherical bodies in a shared adaptive normalized coordinate frame, with orbital positions derived from the generated elements. Left-click a planet to focus it, left-click the star to return to the system, drag to orbit, right-drag or Shift+left-drag to pan, scroll to zoom, and double-click to return to the system. Solar bloom is applied as a separate post-process. The illustrative atmosphere toggle uses a Rayleigh/Mie single-scattering preview until a planet atmosphere is generated. Load Radiance .hdr panoramas for linear HDR environment lighting, or ordinary panorama images for an LDR skybox.


## Viewport interaction

The workspace is a full-bleed WebGPU path-traced canvas with floating system-setup and view controls. Its procedural starfield is generated at 2048 × 1024 in a native equirectangular (2:1) map. Imported equirectangular HDR panoramas are uploaded in their original projection and resolution where supported; HDR values remain linear instead of being warped through an intermediate projection.

Planet orbits use the conventional XY reference plane, with orbital inclination along +Z. Camera azimuth rotates a full 360° around the +Z orbital normal; camera elevation is independently clamped between -90° and +90°. The default view is slightly oblique rather than exactly top-down. The camera basis is constructed from azimuth and elevation directly, avoiding a world-up cross-product singularity at the poles. Picking, orbit paths, pan controls, surface-lighting basis, and the equirectangular sky all use this coordinate convention.

Left-click a planet or its selection ring to focus it and open the right-side physical/orbital inspector. Planet rings are screen-space overlays that always face the camera; hovering enlarges a ring by 1.05%, and the hit target is deliberately larger than the visible planet marker. The ring and label are hidden when the camera is within 25 planetary radii of that planet. Left-click the primary star to return to the complete system. Left-drag orbits, right-drag or Shift+left-drag pans, and the wheel zooms. Double-click also returns to the system overview.

Project identity controls (project name, saved-project selector, and open action) live in the global header. The floating setup panel contains generation parameters only.
