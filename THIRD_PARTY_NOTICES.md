# Third-party notices

The renderer contains independently adapted procedural techniques informed by the projects below. Their source implementations are not bundled as runtime dependencies. The complete license texts are reproduced here; the standalone HTML exporter also embeds this notice file in an inert `template` element so the license information travels with exported builds.

## Lunar crater profile techniques

Inspired by the scale-relative crater generation approach in **moon-surface** by Taras Shynkarenko:
https://github.com/TarasShyn/moon-surface

Adapted concepts: crater bowls and raised rims that scale with crater radius, central peaks for larger impacts, fresh ejecta rays, and multi-scale crater distributions. The World Generator implementation is a separate shader adapted to its spherical path tracer.

Copyright (c) 2026 Taras Shynkarenko

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Gas-giant band and storm techniques

Inspired by the procedural gas-giant rendering approach in **Cosmos Explorer** by Thien Nguyen:
https://github.com/beevr-labs/Cosmos

Adapted concepts: latitude-driven zonal cloud bands, turbulence-distorted band boundaries, persistent storm ovals, polar structure, and per-class palettes for Jupiter-, Saturn-, Uranus-, and Neptune-like bodies. The World Generator implementation is a separate WebGPU shader.

Copyright (c) 2026 Thien Nguyen

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
