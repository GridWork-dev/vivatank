# Vivatank

An interactive 3D viewer for a planted aquarium and a land hermit crab habitat. Both scenes are built to the scale of a 90 cm rimless tank. Explore them if you like aquariums, procedural modeling, or real-time graphics.

**Status:** Experiment. Both scenes work. The layouts are fixed, so you can look around but not build.

**[Try it in your browser](https://gridwork-dev.github.io/vivatank/)**

![The planted tank in three-quarter view at midday](docs/planted-tank.png)

[Underwater view](docs/underwater.png) · [Hermit crab habitat](docs/hermit-crab-habitat.png) · [Crab at dusk](docs/crab-at-dusk.png)

## Quick start

Install [Bun](https://bun.sh/) 1.5 and [Node.js](https://nodejs.org/) 22.12 or newer. Then run:

```sh
git clone https://github.com/GridWork-dev/vivatank.git
cd vivatank
bun install --frozen-lockfile
bun run dev
```

Open the local address printed in the terminal (port 5180 by default). Use a current browser with hardware acceleration. WebGPU over localhost or HTTPS gives the best results. The viewer can also use WebGL2. Tested in Chrome on Linux and macOS and in WebKit, the engine behind Safari, at desktop and phone widths. Firefox and real phones remain untested. The first hosted load transfers about 10 MB for the planted tank or 8.5 MB for the habitat with compressed scripts. Try **Balanced** quality if the viewer feels slow.

## Controls

- Switch scenes at the top left. Drag to orbit and scroll to zoom in the outside views.
- Choose **3/4**, **Front** or **Top** to return to a preset. **Inside** puts you at fish height. **Crab’s-eye** zooms into the habitat.
- Scrub the clock or jump to Morning, Midday, Dusk or Night. Play the day at 1× or 4×. Preset changes jump straight to the new view when reduced motion is enabled.
- Toggle the animals and labels. In the habitat, **Info** opens scene details and simulated climate readings.

## What works

The aquarium has animated fish, loaches and shrimp, swaying plants and light patterns on the sand. The habitat has animated hermit crabs, cork hides, two pools and a changing light cycle. Both scenes work offline once the dependencies are installed and the local server is running.

The layouts are fixed. The clock drives light and illustrative climate values. It models neither a real sensor feed nor the conditions needed to keep live animals.

## How it was built

The two scenes share the viewer shell, graphics setup, control styles and local assets. Each scene has its own camera presets, lighting and simulation. React handles the controls. Three.js and React Three Fiber render the scenes, with shaders for water, glass, lighting and reflections. Blender scripts generate the rock, driftwood, animal and shelter models. The plants and several habitat details are generated in the viewer. [See the asset sources and rebuild notes.](ASSETS.md)

AI agents wrote most of the code, under my direction.

Built between November and December 2026. This repository starts from a clean snapshot.

## Checks and licence

Run `bun run check` for the type check, tests and production build. `bun run preview` serves the build locally.

The code and original assets use the [MIT license](LICENSE). Poly Haven textures and lighting are CC0 1.0. See the [asset record](ASSETS.json) and [third-party notices](THIRD_PARTY_NOTICES.md).
