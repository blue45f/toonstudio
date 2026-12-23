# ToonStudio third-party notices

This repository notice records the libraries introduced by the Studio
hybrid-provider wave on 2026-07-28. The versions below are pinned in
`package.json` and resolved identically in `pnpm-lock.yaml`. Their copyright
remains with their respective authors. ToonStudio does not relicense,
obscure, or claim ownership of these libraries.

| Package | Resolved version | License | Upstream source |
| --- | ---: | --- | --- |
| `paper` | 0.12.18 | MIT | <https://github.com/paperjs/paper.js> |
| `rbush` | 4.0.1 | MIT | <https://github.com/mourner/rbush> |
| `harfbuzzjs` | 1.4.0 | MIT | <https://github.com/harfbuzz/harfbuzzjs> |
| `@resvg/resvg-wasm` | 2.6.2 | MPL-2.0 | <https://github.com/yisibl/resvg-js/tree/v2.6.2> |
| `@techstark/opencv-js` | 5.0.0-release.1 | Apache-2.0 | <https://github.com/TechStark/opencv-js> |
| `onnxruntime-web` | 1.27.0 | MIT | <https://github.com/microsoft/onnxruntime/tree/v1.27.0> |
| `three-mesh-bvh` | 0.10.0 | MIT | <https://github.com/gkjohnson/three-mesh-bvh/tree/92072f8e98ca9756c16530934c5b5391351611c2> |
| `@gltf-transform/core` | 4.4.2 | MIT | <https://github.com/donmccurdy/glTF-Transform> |
| `@gltf-transform/extensions` | 4.4.2 | MIT | <https://github.com/donmccurdy/glTF-Transform> |
| `@gltf-transform/functions` | 4.4.2 | MIT | <https://github.com/donmccurdy/glTF-Transform> |
| `manifold-3d` | 3.5.1 | Apache-2.0 | <https://github.com/elalish/manifold> |
| `opencascade.js` / OpenCascade WASM | 1.1.1 | LGPL-2.1-only | <https://github.com/donalffons/opencascade.js> |
| `rhino3dm` / openNURBS WASM | 9.2.0 | MIT | <https://github.com/mcneel/rhino3dm> |
| `web-ifc` WASM | 0.0.81 | MPL-2.0 | <https://github.com/ThatOpen/engine_web-ifc/tree/43189a7d65cd6e471d3fb674939dd1844ee46ac6> |
| `web-ifc`에 내장된 geokernel | 0.10.0 (`web-ifc` 0.0.81) | MPL-2.0 | <https://github.com/ThatOpen/engine_web-ifc/blob/43189a7d65cd6e471d3fb674939dd1844ee46ac6/src/ts/geokernel/geokernel.js> |
| `xatlasjs` | 0.2.0 | MIT | <https://github.com/repalash/xatlas.js> |
| Comlink runtime embedded by `xatlasjs` | bundled in `xatlasjs` 0.2.0 | Apache-2.0 | <https://github.com/GoogleChromeLabs/comlink> |
| `lazy-brush` | 2.0.2 | MIT | <https://github.com/dulnan/lazy-brush> |
| `perfect-freehand` | 1.2.3 | MIT | <https://github.com/steveruizok/perfect-freehand> |
| `p5.brush` standalone entry | 2.2.1 | MIT | <https://github.com/acamposuribe/p5.brush> |
| `remotion` | 4.0.549 | Remotion License — eligibility-based free use or Company License | <https://registry.npmjs.org/remotion/4.0.549> |
| `@remotion/player` | 4.0.549 | Remotion License — eligibility-based free use or Company License | <https://registry.npmjs.org/@remotion/player/4.0.549> |
| `p5` peer resolution for `p5.brush` | 2.3.1 | LGPL-2.1 | <https://github.com/processing/p5.js> |
| `libtess` dependency of the resolved `p5` peer | 1.2.2 | SGI-B-2.0 | <https://github.com/brendankenny/libtess.js> |
| `hokusai-brush`, `hokusai-core`, and `hokusai-tile-mem` | 0.3.0 | MIT OR Apache-2.0 | <https://github.com/reearth/hokusai/tree/f7e998173c0e7427b95afe0b6947e3103da60f00> |
| `wasm-bindgen` family | 0.2.123 | MIT OR Apache-2.0 | <https://github.com/wasm-bindgen/wasm-bindgen/tree/0.2.123> |
| `unicode-ident` data tables | 1.0.24 | (MIT OR Apache-2.0) AND Unicode-3.0 | <https://github.com/dtolnay/unicode-ident/tree/1.0.24> |
| Vello CPU stack (`vello_cpu`, Parley, HarfRust, Skrifa and transitive crates) | feature-locked Cargo graph | per-crate SPDX expressions | <https://github.com/linebender/vello> |
| Vello GPU stack (`vello`, `vello_hybrid`, Velato, `vello_svg`, usvg, wgpu and transitive crates) | `hybrid,lottie,svg` feature-locked Cargo graph | per-crate SPDX expressions | <https://github.com/linebender/vello> |
| `@thorvg/webcanvas` / ThorVG WebAssembly | 1.1.4 | MIT | <https://github.com/thorvg/thorvg.web> |
| `google/ink` mesh subset | 1.1.0 / `1d0daba661f3035f42f3649b8e6a0061b47aa759` | Apache-2.0 | <https://github.com/google/ink> |
| `google/ink-stroke-modeler` | 0.1.0 / `f2388813b0b25bc3e33d143d369a8367ab2e30c8` | Apache-2.0 | <https://github.com/google/ink-stroke-modeler> |
| `abseil-cpp` linked into Google Ink WASM | 20260526.0 and 20250512.0 | Apache-2.0 | <https://github.com/abseil/abseil-cpp> |
| `libmypaint` WASM | 1.6.1 / `2768251dacce3939136c839aeca413f4aa4241d0` | ISC | <https://github.com/mypaint/libmypaint> |
| dli/paint (Fluid Paint) `painting.frag` CPU port | first-party embedded port, no npm artifact | MIT | <https://github.com/dli/paint> |
| dli/paint (Fluid Paint) `brush.js` PBD chain + `splat.frag` + `painting.frag` WGSL port | first-party embedded port, no npm artifact | MIT | <https://github.com/dli/paint> |
| croquis.js capsule pen + pulled-string port | `@disjukr/croquis-js` 0.0.3, first-party embedded port | (MIT OR Apache-2.0), MIT elected | <https://github.com/disjukr/croquis.js> |
| Klecks brush kernel re-implementations (brush tips + sketchy/chemy procedural brushes) | first-party embedded kernels, no npm artifact | MIT | <https://github.com/bitbof/klecks> |
| Sumi bristle map + `FS_DAB` dry-brush threshold port | first-party embedded port (upstream `89b8c443`), no npm artifact | MIT | <https://github.com/Aureliaar/sumi> |
| `mypaint-brushes` brush settings data (196 `.myb`) | `08da4a48a4b63f2e0f3303942d7c21da8479ea9f`, generated data module | CC0-1.0 (`third_party/mypaint-brushes/COPYING`) | <https://github.com/mypaint/mypaint-brushes> |
| USGS Spectral Library Version 7 pigment reflectance excerpt (3 samples, resampled and modified) | data release 2017, <https://doi.org/10.5066/F7RR1WDJ>, generated data module | U.S. public domain (changes described in `third_party/usgs-spectral-library/README.md`) | <https://doi.org/10.5066/F7RR1WDJ> |

Some npm archives do not contain a standalone `LICENSE` file even though their
package metadata declares an SPDX license. In particular,
`@resvg/resvg-wasm`, `onnxruntime-web`, and `onnxruntime-common` omit that file.
The release notice generator therefore records the complete resolved
production inventory, collects the license texts that are present, adds the
official ONNX Runtime MIT notice, includes the Apache-2.0 Comlink attribution
shipped beside xatlas, and records the exact MPL-2.0 source location for the
unmodified resvg executable.


2026-11-05 변경에서 `mixbox@2.0.0` 의존성과 외부 패키지 호출을 제거했다. 원본 라이선스는
CC BY-NC 4.0이며 <https://github.com/scrtwpns/mixbox>에서 확인할 수 있다. 과거 도입·연구와
미기재 서면 합의 기록은 `third_party/mixbox/README.md`와 `third_party/mixbox/LICENSE-GRANT.md`에
보존한다. 운영 의존성 감사는 `mixbox` 재유입을 거부한다.

기존 권리 프로필의 기본값 `permissive-only`는 실행 계획 검사였으며 번들 제외를 보장하지
않았다. 브러시의 자체 잠재 안료·분광 혼색은 별도 구현이고 Mixbox와 같은 결과나 검증된
상업 허가를 뜻하지 않는다. 자체 구현의 출처·한계는 `docs/features/latent-pigment-mixing.md`를
참조한다. 이 소스 변경과 실제 운영 배포의 갱신 여부는 별도로 검증한다.

The application pins `remotion` and `@remotion/player` to `4.0.549`;
`packages/product-tour-film` uses the same `remotion@4.0.549` in the resolved graph.
These packages use the custom Remotion License rather than a standard
SPDX license. The Free License applies only to eligible individuals, non-profit
or not-for-profit organizations, for-profit organizations with up to three
employees, and qualifying evaluation use. Other for-profit organizations must
obtain a Remotion Company License before commercial use. The
`acknowledgeRemotionLicense` player option is a technical runtime acknowledgement
and does not itself grant a license. Release owners must confirm that the
deploying legal entity is eligible or holds the required Company License.

The release audit pins both package names and versions, requires the known
metadata shape, and verifies the exact Remotion License text SHA-256
`709033ef7160fe12db38f1d457d20094ce425aaab6ee28caaaa8014372ff869e`.
Any package, version, metadata, or license-text change fails the production
notice build for fresh review.

`web-ifc@0.0.81`의 정확한 upstream 소스는
<https://github.com/ThatOpen/engine_web-ifc/tree/43189a7d65cd6e471d3fb674939dd1844ee46ac6>다.
잠긴 npm 아카이브의 무결성은 `sha512-1RV6EGpny6im7USgSXMn0HYavy4VCNZCp9UV+zfy1xffku3OBLL5DxQR475HMgs1CCfMvxG41dqGtQYAkGS5lw==`이며,
`LICENSE.md`의 CRLF 정규화·trim 후 SHA-256은 `4b89d4518bd135ab4ee154a7bce722246b57a98c3d7efc1a09409898160c2bd1`이다.
이 버전의 API 번들에 포함된 geokernel 0.10.0은 MPL-2.0이며,
원문의 `Copyright (c) 2026 Quim Moya.`와 MPL-2.0 파일 고지를
생성된 배포 고지에도 보존한다. 전체 MPL-2.0 전문은 설치된 패키지의
`LICENSE.md`에서 수집하며, 기존 Remotion 메타데이터·라이선스 해시 검증은 유지한다.

ToonStudio imports `p5.brush/standalone`; that entry is self-contained and
does not statically import the resolved `p5` peer. The production dependency
inventory nevertheless includes pnpm's automatically resolved `p5` peer and
its `libtess` dependency, so their upstream LGPL-2.1 and SGI-B-2.0 notices
remain in the generated artifact. This records dependency resolution without
claiming that the `p5` application entry or `libtess` is bundled into the
Studio standalone-brush chunk. The MIT-licensed `p5.brush` archive carries a
local deterministic finite-difference fill-compositor patch: it replaces an
undefined fragment-quad derivative at translucent fill edges while retaining
the upstream spectral pigment blend, public API, attribution, and license.

Six natural-media modules embed third-party code ported by hand rather than
resolved from npm: `src/domains/creator/brush/impasto-relief-shading.ts`
(CPU port of dli/paint `shaders/painting.frag` and its `paint.js` defaults,
MIT), `src/domains/creator/render/studio-gpu-bristle-wgsl.ts` (WGSL port of
dli/paint `brush.js` and its six constraint fragment shaders
`project.frag`, `distanceconstraint.frag`, `bendingconstraint.frag`,
`planeconstraint.frag`, `setbristles.frag` and `updatevelocity.frag`, plus
`shaders/splat.frag` and `shaders/painting.frag`, MIT),
`src/domains/creator/workspace/croquis-capsule-pen.ts` (re-typed port of
croquis.js `brush/simple.ts` and `stabilizer/pulled-string.ts`, dual
`(MIT OR Apache-2.0)` with the MIT option elected),
`src/domains/creator/studio-oss-brush-kernels.ts` (clean re-implementations of
Klecks brush algorithms that closely follow specific upstream functions, MIT;
the libmypaint `.myb` recipes it also carries are ISC parameter values covered
by the libmypaint WASM notice above),
`apps/web/src/domains/creator/brush/stroke-sandbox/brush-studio-procedural-klecks-kernels.ts`
(re-typed ports of Klecks `src/app/script/klecks/brushes/sketchy-brush.ts`
`SketchyBrush.goLine` and `chemy-brush.ts` `ChemyBrush.goLine`/`drawShape`, MIT,
Copyright (c) 2026 bitbof; adapted to seeded hash randomness, a 64-point
history ring, secondary-colour blending instead of canvas readback, and
capsule-approximated fills), and
`apps/web/src/domains/creator/brush/wet-paper/studio-wet-paper-bristle.ts`
(re-typed port of Sumi `public/sumi.js` `buildBristleTexture`, `equalize` and
`pnoise` plus the dry-brush threshold expression of its `FS_DAB` shader, MIT,
upstream commit `89b8c443b51da133fb7885de1f90e23efddbfb79`; adapted to a
128×512 map with 64 bristles and 6 clumps, deterministic polynomial
approximations instead of `Math.sin`/`Math.exp`, and `Float32Array` storage
with a bilinear sampler instead of WebGL textures). The upstream Sumi
`LICENSE` still carries the template copyright line `Copyright (c) 2026 YOUR
NAME`; the copy is kept byte-for-byte so the permission notice is not altered,
and attribution is given by the repository URL above and
`third_party/sumi/README.md`. croquis.js declares its SPDX expression
in `package.json` and README but ships no license text file, so the canonical
MIT text with upstream author attribution is preserved — the same treatment
given to `@resvg/resvg-wasm` and `onnxruntime-web` above. The verbatim
permission notices are checked in at `third_party/dli-paint/LICENSE`,
`third_party/croquis-js/LICENSE-MIT`, `third_party/klecks/LICENSE`, and
`third_party/sumi/LICENSE`. The
release notice generator embeds each of those texts into
`dist/legal/THIRD_PARTY_NOTICES.generated.md`, and `pnpm run audit:licenses`
fails if a copy is missing, its permission notice is altered, or this notice
stops referencing it.

Three drawing-lab modules in `apps/web/src/domains/creator/drawing/` re-implement
the numeric behavior of npm packages that are already production dependencies
and therefore already reach the generated release notice with their full MIT
texts: `studio-fit-curve-schneider.ts` follows `fit-curve` 0.2.0 (Copyright (c)
2014 Volker Poplawski), `studio-perfect-freehand-stroke.ts` follows
`perfect-freehand` 1.2.3 (Copyright (c) 2021 Stephen Ruiz Ltd), and
`studio-rough-sketch-renderer.ts` follows `roughjs` 4.6.6 (Copyright (c) 2019
Preet Shihn) together with its dependency `hachure-fill` 0.5.2 (Copyright (c)
2023 Preet Shihn). Each file header names the upstream version and copyright
holder, and `studio-upstream-parity.test.ts` runs the installed packages next
to the re-implementations to keep the numeric behavior identical. No
dependency was added or removed.

The checked-in `studio-hokusai-wasm` wrapper uses a Cargo v4 lockfile and exact
manifest pins: `hokusai-brush`, `hokusai-core`, and `hokusai-tile-mem` are
`=0.3.0`, while `wasm-bindgen` is `=0.2.123`. The generated release artifact
includes both MIT and Apache-2.0 license choices, the Hokusai attribution, and
the Unicode-3.0 notice required by `unicode-ident` data tables. The license
audit records the complete locked Rust dependency graph and the exact crates.io
checksums, rather than treating the WASM file as an opaque binary.

### inkwash — verbal permission only; evidence document required, nothing ported yet

The project owner has stated that Johno Whitaker
(<https://github.com/johnowhitaker/inkwash>) granted express permission to use
that project's source and shaders. The repository publishes no licence file, so
this record exists to make the grant auditable **before** any line is ported.

- Upstream: <https://github.com/johnowhitaker/inkwash>
- Author: Johno Whitaker
- Basis: express permission stated by the project owner to have been granted
  by the author (no public licence, and no evidence document in this
  repository)
- Permission reference: **TODO — 근거 문서 필요 (evidence document required;
  owner action).** As of 2026-10-22 no email, issue or DM carrying the grant
  has been recorded in this repository, so the grant is not yet auditable.
  The project owner must record the email, issue or DM that carries the grant
  here before any inkwash code is ported. Do not cite a reference that has not
  been supplied.

**As of this entry no inkwash code is present in this repository.** The
watercolour/ink lane's parameter reuse is a clean-room reimplementation and says
so in code at `src/domains/creator/brush/studio-wet-edge-bloom.ts`, and
`scripts/verify-studio-living-ink-inkwash-oracle.mjs` drives a locally pinned
original without bundling or copying it. Both of those statements are true
today and both become false on the first ported line: a port must update them
in the same change, add the ported modules to
`EMBEDDED_FIRST_PARTY_PORT_NOTICES` in
`scripts/generate-third-party-notices.mjs`, and keep the ported code in clearly
identifiable modules so provenance stays auditable.

`pnpm run verify:studio-hokusai-wasm` validates the source/output integrity
manifest without requiring Rust. `pnpm run
verify:studio-hokusai-wasm:rebuild` additionally requires the pinned Rust
1.97.1, Cargo 1.97.1, and wasm-pack 0.15.0 toolchain and proves that a clean
release rebuild is byte-identical to the checked-in JS, types and WASM.

The checked-in ThorVG WebCanvas artifact is a lazy, explicit SVG/Lottie specialist provider.
`packages/studio-engine-thorvg/wasm/thorvg.wasm` is copied byte-for-byte from
`@thorvg/webcanvas@1.1.4`, its SHA-256 is pinned in the adjacent
`INTEGRITY.sha256`, and the package's MIT attribution is preserved in
`packages/studio-engine-thorvg/NOTICE`. The provider never becomes the document
authority and never retries a failed WebGPU/WebGL/software selection through a
second backend.

The checked-in Vello CPU and GPU artifacts have an independent fail-closed
notice boundary. `crates/studio-engine-vello/THIRD_PARTY_INVENTORY.json`
records the exact `wasm32-unknown-unknown` package sets, Cargo.lock checksums,
binary hashes and package-to-license-document mapping. The CPU `pkg` inventory
contains 91 external crates. The GPU `pkg-gpu` inventory contains 148 external crates for the exact
`hybrid,lottie,svg` feature set, including Vello, Vello Hybrid, Velato,
`vello_svg`, usvg, Parley, HarfRust and both resolved Skrifa versions.
Both artifact directories ship a `NOTICE` and exact source-derived license
bundle (`crates/studio-engine-vello/pkg/THIRD_PARTY_LICENSES.txt` and
`crates/studio-engine-vello/pkg-gpu/THIRD_PARTY_LICENSES.txt`). A separate
`THIRD_PARTY_NOTICES.sha256` pins those source notice artifacts without
changing the engine binary integrity manifests.

The independently emitted Google Ink Mesh, google/ink-stroke-modeler and
libmypaint Emscripten artifacts are not inferred from pnpm. Their locked
provenance is stored in
`packages/studio-brush-platform/src/ink-mesh/THIRD_PARTY_INVENTORY.json`,
`packages/studio-brush-platform/src/ink-modeler/THIRD_PARTY_INVENTORY.json`,
and
`packages/studio-brush-platform/src/libmypaint/THIRD_PARTY_INVENTORY.json`.
Each artifact directory ships a hash-locked `NOTICE` and exact copies of the
upstream Google Ink, Google Ink Stroke Modeler, abseil-cpp, or libmypaint
license files. The release generator validates both the copied text and the
opaque JavaScript/WASM SHA-256 values, so omitting a component, artifact, or
license copy fails `pnpm run audit:licenses`.

The OCCT integration loads `opencascade.js` as an independently emitted,
lazy browser module and WASM asset. ToonStudio does not modify or statically
link that package. Its exact corresponding source, license, replacement/rebuild
procedure, and binary boundary are documented in
`docs/third-party/opencascade-lgpl.md`. A recipient can replace the package with
a compatible modified build and rebuild the application without changing the
ToonStudio document format. The generated release notice includes the package's
LGPL-2.1 text and resolved source metadata. Any future modification to OCCT or
`opencascade.js` must add a dated modification notice and publish corresponding
source before release.

The reviewed `opencascade.js@1.1.1` artifact identifies OCCT commit
`33d9a6fa21ca4fa711da7066655aa2ba854545ee`. Its pnpm/npm integrity is
`sha512-lw6/vOl86+CkJ8d3V01mlbGAC0A49gc1HbwGcqGeKjk5SGRLiF15jyUuA8aYEvizcPNTu4Ta4A+Ut2DJgsa7AQ==`,
and the independently emitted upstream WASM SHA-256 is
`6cc2f3fa1611d32ad7563f7092aa1bf58741124302630cef7d21561ecd7b7284`.
The engineering evidence gate is complete for this exact unmodified artifact;
final commercial legal suitability remains counsel-reviewed release approval.

Every production build writes the resulting user-accessible artifact to
`dist/legal/THIRD_PARTY_NOTICES.generated.md`. Run `pnpm run audit:licenses`
to validate the resolved graph without writing a build artifact. The audit
fails on an unreviewed license family, a missing direct dependency/version,
missing xatlas/Comlink attribution, or a notice policy that no longer matches
this file.

The optional native `sharp`/libvips packages are denied install scripts and are
not a Studio browser runtime. The post-build audit fails if a libvips or sharp
native runtime marker appears in the Vite distribution. If a future server or
desktop release intentionally distributes those binaries, its packaging must
carry the applicable LGPL source-and-relinking obligations separately.


## open-km (pinned optical-kernel port)

Source: https://github.com/lwander/open-km/tree/24222a131c94cdaf8cbbe76c0c228d44a536c99a

The scalar K/S-mixture and opaque-reflectance kernels are adapted with validation and a numerically stable inverse. The original browser demo, approximate gamma, hard-coded interface correction and fictitious example pigment spectra are not used in production. Original source and license are retained in `apps/web/src/domains/creator/brush/stroke-sandbox/pigment/vendor/`.

MIT License

Copyright (c) 2023 Lars Wander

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

