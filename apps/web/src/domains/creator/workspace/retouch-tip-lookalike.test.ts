import { beforeAll, describe, expect, it } from "vitest";

import { BRUSH_STUDIO_V6_NODES, type BrushStudioV6Slots, type BrushStudioV6Tuning } from "../brush/stroke-sandbox/brush-studio-engine";
import { isBrushStudioV6MaterialNodeImplemented } from "../brush/stroke-sandbox/brush-studio-material-engine";
import { BRUSH_STUDIO_V6_TOPOLOGIES } from "../brush/stroke-sandbox/brush-studio-topology-catalog";
import { STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS, STUDIO_PAINT_BRUSH_CATALOG_ITEMS } from "../brush/studio-brush-catalog";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioBrushSnapshot } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import { createRetouchDabPath } from "./retouch-dab-path";
import { openRetouchTip, type RetouchTip } from "./retouch-tip";
import { retouchTipOfBrush } from "./retouch-tip-brush";
import { RETOUCH_LOOKALIKES_BY_BRUSH, RETOUCH_LOOKALIKES_BY_WEAVE, retouchLookalikeOf } from "./retouch-tip-lookalike";
import { placeRetouchTip } from "./retouch-tip-place";

/**
 * 빌린 붓끝에 있어야 할 결. 또렷은 가장자리까지 고르고, 옅음은 가장자리로 갈수록 옅다. 빈틈은 잔 빈틈이 고루 나 있다. 모와 빗은 획을 따라 줄이 나는데,
 * 빗은 줄 사이가 비어 있다. 점은 흩어져 있고, 망점은 또렷한 점이 줄지어 있다. 땋은 끈처럼 옮길 수 없는 무늬는 매끈한 원으로 대신한다.
 */
type Grain = "또렷" | "옅음" | "빈틈" | "모" | "빗" | "점" | "망점";
type Drawn = readonly [grain: Grain, right: number, down: number, downRight: number, upRight: number, solid: number];

/**
 * 붓끝을 그대로 가져올 수 없는 브러시마다의 결과, 실제 크롬에서 곧게 그은 획. 굵기 60으로 자리와 씨앗을 바꿔 여러 번 긋고, 가로지르는 줄마다 잉크를 평균냈다.
 *
 * 앞의 네 수는 오른쪽, 아래, 오른쪽 아래, 오른쪽 위로 그은 띠의 폭이다. 여덟 방향 가운데 가장 넓은 띠의 폭을 1로 친다. 마지막은 그 폭 가운데 가장 진한
 * 데의 절반 넘게 진한 몫이다. 끝까지 고르게 칠하면 1이고, 가장자리로 갈수록 옅으면 작다.
 */
const DRAWN: Readonly<Record<string, Drawn>> = {
  // 펜, 연필, 형광펜
  ballpoint: ["또렷", 1, 1, 1, 1, 1],
  "calligraphy--perfect-chisel": ["또렷", 1, 1, 1, 1, 1],
  "chisel-highlighter": ["또렷", 1, 1, 1, 1, 1],
  "colored-pencil": ["또렷", 1, 1, 1, 1, 1],
  fineliner: ["또렷", 1, 0.94, 0.94, 0.97, 0.96],
  "gel-pen": ["또렷", 1, 1, 1, 1, 0.96],
  "glass-pen": ["또렷", 1, 1, 1, 1, 0.96],
  gpen: ["또렷", 1, 0.98, 0.98, 0.98, 1],
  "gpen--causal-round": ["또렷", 1, 1, 1, 1, 0.96],
  "gpen--croquis-capsule": ["또렷", 1, 1, 1, 1, 1],
  highlighter: ["또렷", 1, 1, 1, 1, 0.96],
  kaburapen: ["또렷", 1, 1, 1, 1, 1],
  liner: ["또렷", 1, 1, 1, 1, 0.96],
  "mapping-pen": ["또렷", 1, 1, 1, 1, 0.96],
  "maru-pen": ["또렷", 1, 1, 1, 1, 0.96],
  "pastel-highlighter": ["또렷", 1, 1, 1, 1, 0.96],
  pen: ["또렷", 1, 1, 1, 1, 0.96],
  "pen--croquis-stabilized": ["또렷", 1, 1, 1, 1, 1],
  "pen--perfect-taper": ["또렷", 1, 1, 1, 1, 0.96],
  pencil: ["또렷", 1, 1, 1, 1, 0.96],
  "pencil--side-shade": ["옅음", 1, 1, 1, 1, 0.75],
  "pencil-2b": ["또렷", 1, 0.99, 0.99, 0.99, 1],
  "pencil-6b": ["또렷", 1, 1, 1, 1, 0.83],
  "perfect-ink": ["또렷", 1, 1, 1, 1, 0.96],
  "perfect-marker": ["또렷", 1, 1, 1, 1, 1],
  "ruling-pen": ["또렷", 1, 1, 1, 1, 0.96],
  "school-pen": ["또렷", 1, 1, 1, 1, 1],
  "soft-pencil": ["옅음", 1, 1, 1, 1, 0.67],
  "technical-pen": ["또렷", 1, 1, 1, 1, 0.92],
  // 납작한 촉을 든 펜과 마커, 납작붓
  "alcohol-marker": ["또렷", 0.77, 0.89, 1, 0.61, 0.96],
  brush: ["또렷", 0.52, 0.87, 0.98, 0.26, 1],
  "brush-pen": ["또렷", 0.92, 1, 0.96, 0.96, 1],
  calligraphy: ["또렷", 0.57, 0.89, 0.97, 0.36, 0.96],
  "felt-tip": ["또렷", 0.92, 0.96, 1, 0.89, 0.96],
  "flat-brush": ["또렷", 0.51, 0.86, 0.97, 0.27, 1],
  "fountain-pen": ["또렷", 0.67, 0.89, 0.56, 0.96, 0.96],
  marker: ["또렷", 0.8, 0.91, 1, 0.65, 0.96],
  "marker--chisel-ribbon": ["또렷", 0.52, 0.88, 1, 0.28, 0.96],
  "marker-bold": ["또렷", 0.73, 0.89, 1, 0.55, 0.96],
  "parallel-pen": ["또렷", 0.17, 1, 0.73, 0.73, 0.96],
  // 수채와 먹. 제 색이 없는 물붓은 먼저 칠해 둔 먹이 달라진 만큼을 쟀다.
  gouache: ["또렷", 0.98, 0.98, 0.98, 0.94, 0.79],
  "gouache--matte-body": ["또렷", 1, 0.98, 0.98, 1, 0.96],
  "ink-wash": ["옅음", 1, 1, 1, 1, 0.79],
  "ink-wash--bleed-halo": ["또렷", 1, 1, 1, 1, 0.92],
  "ink-wash--chroma-halo": ["또렷", 0.96, 0.96, 1, 0.96, 0.96],
  "ink-wash--dry-brush": ["또렷", 0.97, 0.96, 0.99, 0.99, 0.96],
  "ink-wash--fiber-feather": ["또렷", 1, 0.97, 0.97, 0.97, 0.96],
  "ink-wash--living-bake": ["또렷", 0.97, 0.97, 0.97, 0.97, 0.96],
  "ink-wash--moxi-bake": ["또렷", 0.99, 0.92, 1, 0.98, 0.88],
  "ink-wash--sumi-core": ["또렷", 1, 1, 1, 1, 0.96],
  "inkwash-bleed-wash": ["옅음", 1, 1, 0.98, 0.98, 0.79],
  "inkwash-pen": ["옅음", 1, 1, 0.96, 0.96, 0.79],
  "inkwash-water-brush": ["옅음", 0.99, 0.99, 1, 1, 0.83],
  "watercolor--curtis-bake": ["또렷", 1, 0.98, 0.98, 0.98, 0.88],
  "watercolor--dense-core": ["또렷", 0.98, 1, 0.98, 0.98, 0.96],
  "watercolor--edge-bloom": ["또렷", 1, 1, 1, 1, 0.96],
  "watercolor--fluid-feather": ["또렷", 1, 1, 1, 1, 0.96],
  "watercolor--granular": ["또렷", 1, 1, 1, 1, 0.92],
  "watercolor--granulating": ["또렷", 0.97, 0.97, 0.97, 1, 0.96],
  "watercolor--granulating-bake": ["또렷", 1, 0.99, 1, 0.99, 0.88],
  // 빛
  glow: ["옅음", 1, 1, 1, 1, 0.62],
  neon: ["옅음", 1, 1, 1, 1, 0.67],
  "soft-glow": ["옅음", 1, 1, 1, 1, 0.5],
  // 유화와 아크릴
  acrylic: ["모", 1, 1, 1, 1, 1],
  "acrylic--stiff-ribbon": ["모", 1, 1, 0.97, 0.96, 0.92],
  "brush--bristle-depletion": ["모", 0.96, 1, 0.94, 0.96, 0.96],
  "brush--bristle-physics": ["모", 0.99, 1, 0.99, 0.99, 0.96],
  "brush--impasto-relief": ["모", 0.95, 0.94, 1, 0.91, 0.92],
  "brush--oil-lanes": ["모", 1, 0.92, 0.92, 0.95, 0.92],
  oil: ["모", 1, 1, 1, 1, 0.96],
  "oil--filbert-ribbon": ["모", 0.97, 1, 0.98, 0.98, 0.96],
  "oil--flat-ribbon": ["모", 0.95, 0.95, 0.97, 0.99, 0.92],
  "oil--impasto-ribbon": ["모", 0.99, 0.98, 0.98, 1, 0.96],
  // 획의 윤곽을 통째로 채우는 붓과, 가는 동안에만 모양이 생기는 키트의 붓. 방사 붓은 점이 성겨서 제 굵기(3)로 쟀다.
  "bristle-fan-dry": ["빗", 0.98, 0.98, 1, 0.98, 0.92],
  "bristle-flat-streak": ["빗", 1, 1, 1, 1, 0.92],
  "bristle-round-loaded": ["또렷", 0.99, 0.99, 0.99, 0.99, 0.96],
  "erodible-pencil": ["빈틈", 1, 1, 1, 1, 0.75],
  "hard-airbrush": ["또렷", 1, 1, 1, 1, 0.96],
  "oil-filbert": ["또렷", 0.98, 0.98, 0.97, 0.98, 0.92],
  "paint-roller": ["또렷", 1, 1, 1, 1, 0.96],
  "paint-tube": ["또렷", 1, 1, 1, 1, 1],
  "palette-knife-edge": ["또렷", 1, 0.91, 0.91, 0.91, 0.92],
  "tangent-normal-brush": ["또렷", 1, 1, 1, 1, 1],
  "web-radial-burst": ["옅음", 0.91, 0.88, 0.91, 0.79, 0.62],
  "web-spiro-orbit": ["또렷", 1, 0.98, 1, 1, 0.96],
  "web-zigzag-edge": ["또렷", 0.95, 0.95, 1, 1, 0.96],
  // 흩뿌리는 점과 망점
  crosshatch: ["망점", 0.91, 1, 0.97, 0.97, 0.88],
  glitter: ["점", 0.97, 1, 0.9, 0.99, 0.79],
  "glitter--star-field": ["점", 0.96, 0.96, 1, 0.96, 0.75],
  screentone: ["망점", 1, 0.88, 0.95, 0.93, 0.83],
  "screentone--sparse-grid": ["망점", 1, 0.88, 0.95, 0.93, 0.83],
  "sparkle-star": ["점", 0.87, 0.91, 0.94, 0.98, 0.83],
  "star-dust": ["점", 0.92, 0.91, 0.87, 0.96, 0.79],
  // 재질 브러시: 둥근 촉과 납작한 촉
  "v6:alcohol-bloom": ["또렷", 0.87, 0.87, 0.44, 1, 0.88],
  "v6:calligraphy-barrel-twist-nib": ["또렷", 0.59, 1, 0.8, 0.74, 0.92],
  "v6:clean-ink": ["또렷", 1, 1, 1, 1, 0.92],
  "v6:csp-dual-chalk-ink-liner": ["또렷", 1, 0.97, 1, 0.98, 0.88],
  "v6:csp-real-gpen-aa": ["또렷", 1, 1, 1, 1, 0.96],
  "v6:impasto-knife": ["또렷", 0.87, 0.87, 0.37, 0.97, 0.92],
  "v6:km7-acrylic-soft-blend": ["또렷", 0.87, 0.87, 0.31, 1, 0.92],
  "v6:km7-gouache-opaque-flat": ["또렷", 0.16, 1, 0.8, 0.74, 0.92],
  "v6:manga-gpen": ["또렷", 1, 1, 1, 1, 0.92],
  "v6:natural-calligraphy": ["또렷", 0.87, 0.87, 0.31, 1, 0.88],
  "v6:technical-micron-vector": ["또렷", 1, 1, 1, 1, 0.92],
  "v6:v10-extreme-razor-gpen-ink": ["또렷", 1, 1, 1, 1, 0.92],
  "v6:v7-gesso-scrape-oil": ["또렷", 0.75, 0.94, 0.49, 1, 0.88],
  "v6:v7-heavy-canvas-impasto": ["또렷", 0.94, 0.9, 0.49, 1, 0.83],
  "v6:v7-hotpress-ink-glaze": ["또렷", 1, 1, 1, 1, 0.88],
  "v6:v7-kraft-brush-ink": ["또렷", 0.73, 0.91, 0.43, 1, 0.88],
  "v6:v7-laid-letterpress-ink": ["또렷", 0.75, 0.91, 0.45, 1, 0.92],
  "v6:v7-metallic-stone-relief": ["또렷", 0.86, 0.86, 0.36, 1, 0.88],
  "v6:v7-newsprint-bleed-marker": ["또렷", 0.78, 0.84, 0.4, 1, 0.92],
  "v6:v7-newsprint-comic-ink": ["또렷", 1, 1, 1, 1, 0.88],
  "v6:v7-vellum-fine-ink": ["또렷", 0.87, 0.87, 0.31, 1, 0.92],
  "v6:v9-bg3d-freestyle-liner": ["또렷", 1, 1, 1, 1, 0.92],
  "v6:v9-cel-shadow-hard-fill": ["또렷", 0.16, 1, 0.83, 0.74, 0.96],
  "v6:v9-manhwa-emotional-maru": ["또렷", 1, 1, 1, 1, 0.96],
  "v6:v9-webtoon-razor-gpen": ["또렷", 1, 1, 1, 1, 0.96],
  // 재질 브러시: 번지는 물감
  "v6:km7-watercolor-wet-edge-bloom": ["옅음", 1, 1, 1, 1, 0.62],
  "v6:rebelle-capillary-wash": ["옅음", 1, 1, 1, 1, 0.67],
  "v6:v10-extreme-watercolor-clean-wash": ["옅음", 0.98, 1, 0.98, 0.98, 0.58],
  "v6:v9-granulating-sky-wash": ["옅음", 0.98, 1, 0.98, 0.98, 0.62],
  // 재질 브러시: 여러 가닥의 모
  "v6:km7-oil-impasto-bristle": ["모", 1, 1, 1, 1, 0.88],
  "v6:krita-impasto-fan-bristle": ["모", 1, 1, 1, 1, 0.83],
  "v6:linen-dry-bristle": ["모", 1, 1, 1, 1, 0.96],
  "v6:oil-hair-mixer": ["모", 1, 1, 1, 1, 0.96],
  "v6:texture-canvas-oil": ["모", 1, 0.99, 0.99, 0.99, 0.96],
  "v6:v10-extreme-palette-knife-impasto": ["모", 1, 1, 1, 1, 0.88],
  "v6:v7-crosslight-gesso-bristle": ["모", 1, 1, 1, 1, 0.96],
  "v6:v7-merge-loaded-filbert": ["모", 1, 1, 1, 1, 0.88],
  "v6:v7-raking-light-impasto": ["모", 1, 1, 1, 1, 0.96],
  "v6:v7-split-calligraphy-fan": ["모", 1, 1, 1, 1, 0.75],
  "v6:v7-split-dry-rake": ["모", 1, 1, 1, 1, 0.79],
  "v6:v7-split-fan-oil": ["모", 1, 1, 1, 1, 0.83],
  "v6:v7-split-filbert-gesso": ["모", 1, 1, 0.99, 0.99, 0.83],
  "v6:v7-split-raking-impasto": ["모", 1, 0.99, 0.99, 0.99, 0.88],
  "v6:v9-action-speed-rake": ["모", 1, 1, 1, 1, 0.79],
  // 재질 브러시: 종이의 볼록한 곳에만 묻는 마른 재료
  "v6:eroding-charcoal": ["빈틈", 0.98, 1, 1, 0.98, 0.88],
  "v6:km7-dry-pastel-chalk": ["빈틈", 0.98, 1, 1, 0.98, 0.88],
  "v6:procreate-6b-tilt-graphite": ["빈틈", 0.97, 1, 1, 0.97, 0.88],
  "v6:texture-chalk": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  "v6:texture-fibre-pencil": ["빈틈", 0.97, 0.98, 1, 0.98, 0.88],
  "v6:texture-rough-charcoal": ["빈틈", 0.98, 1, 1, 0.98, 0.88],
  "v6:v7-gesso-dry-brush": ["빈틈", 0.97, 0.98, 1, 0.98, 0.88],
  "v6:v7-heavy-canvas-scumble": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  "v6:v7-hotpress-precision-graphite": ["빈틈", 0.95, 1, 1, 0.97, 0.88],
  "v6:v7-kraft-graphite": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  "v6:v7-rough-dry-gouache": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  "v6:v7-sanded-charcoal-velour": ["빈틈", 0.98, 1, 1, 0.98, 0.88],
  "v6:v7-sanded-soft-pastel": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  "v6:v7-stone-grit-pastel": ["빈틈", 0.97, 1, 1, 0.98, 0.88],
  "v6:v7-vellum-color-pencil": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  "v6:v7-washi-dry-calligraphy": ["빈틈", 0.98, 0.98, 1, 0.98, 0.83],
  "v6:v7-woodgrain-drybrush": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  "v6:v8-scratchboard": ["빈틈", 0.97, 1, 1, 0.98, 0.88],
  "v6:velvet-dual-gouache": ["빈틈", 0.98, 1, 1, 0.98, 0.88],
  "v6:velvet-graphite": ["빈틈", 0.97, 1, 1, 0.98, 0.83],
  // 재질 브러시: 촘촘히 뿌리는 알갱이
  "v6:dendritic-copper": ["빈틈", 1, 0.95, 0.93, 0.93, 0.67],
  "v6:mixbox-reaction-bloom": ["빈틈", 0.99, 0.99, 0.95, 0.93, 0.75],
  "v6:pigment-spray-glaze": ["빈틈", 0.98, 0.95, 0.94, 1, 0.96],
  "v6:v7-stone-grit-speckle": ["빈틈", 0.99, 0.95, 0.95, 1, 0.92],
  "v6:v9-skin-blush-soft-air": ["빈틈", 0.98, 0.96, 0.94, 1, 0.96],
  // 재질 브러시: 무늬
  "v6:braided-cord": ["또렷", 1, 1, 1, 1, 0.96],
  "v6:branching-veins": ["옅음", 1, 1, 1, 1, 0.42],
  "v6:cell-grid-tone": ["망점", 0.77, 0.78, 0.78, 0.86, 0.88],
  "v6:contour-engraving": ["빗", 1, 1, 1, 1, 1],
  "v6:cross-embroidery": ["또렷", 1, 1, 1, 1, 1],
  "v6:curve-trail": ["옅음", 1, 1, 1, 1, 0.62],
  "v6:document-halftone": ["망점", 0.98, 1, 0.97, 0.97, 0.88],
  "v6:elastic-filaments": ["빗", 1, 1, 1, 1, 1],
  "v6:engraved-crosshatch": ["빈틈", 0.97, 0.95, 0.92, 1, 0.88],
  "v6:fern-frond": ["또렷", 1, 1, 1, 1, 0.88],
  "v6:glass-neon-ribbon": ["옅음", 1, 1, 1, 1, 0.75],
  "v6:gravity-fountain": ["옅음", 0.6, 0.97, 0.55, 0.9, 0.62],
  "v6:harmony-chrome": ["옅음", 1, 0.9, 0.9, 0.9, 0.29],
  "v6:harmony-circles": ["옅음", 0.97, 0.99, 1, 0.97, 0.79],
  "v6:harmony-fur": ["옅음", 1, 0.94, 0.94, 0.94, 0.38],
  "v6:harmony-longfur": ["옅음", 0.94, 1, 1, 1, 0.38],
  "v6:harmony-ribbon": ["빗", 1, 1, 1, 1, 0.96],
  "v6:harmony-squares": ["또렷", 1, 1, 1, 1, 0.38],
  "v6:hatching-crosshatch": ["빈틈", 1, 1, 1, 1, 0.88],
  "v6:holographic-stitch": ["옅음", 1, 1, 1, 1, 0.62],
  "v6:kaleido-swarm": ["옅음", 0.93, 1, 0.94, 0.94, 0.71],
  "v6:linked-chain": ["또렷", 1, 1, 1, 1, 0.92],
  "v6:mixbox-crosshatch-color": ["빈틈", 0.92, 0.98, 0.92, 0.95, 0.88],
  "v6:mixbox-foliage-stamp": ["옅음", 0.99, 0.95, 0.95, 0.98, 0.54],
  "v6:mixbox-phyllotaxis-stipple": ["점", 0.98, 1, 0.98, 0.98, 0.83],
  "v6:mixbox-pigment-spray": ["옅음", 0.99, 0.96, 0.95, 0.99, 0.62],
  "v6:orbital-lace": ["옅음", 1, 1, 1, 1, 0.25],
  "v6:particle-spray": ["점", 0.96, 0.93, 0.99, 0.91, 0.75],
  "v6:pearl-strand": ["또렷", 1, 1, 1, 1, 0.88],
  "v6:petal-blossom": ["옅음", 1, 1, 1, 1, 0.67],
  "v6:phyllotaxis-stipple": ["점", 0.98, 1, 0.98, 0.98, 0.83],
  "v6:pressure-rake": ["빗", 1, 1, 1, 1, 0.96],
  "v6:scalloped-scales": ["옅음", 1, 0.98, 0.98, 0.98, 0.79],
  "v6:tapered-fur": ["빗", 1, 1, 1, 1, 1],
  "v6:texture-halftone-tone": ["망점", 0.95, 0.95, 0.97, 1, 0.88],
  "v6:v7-laid-conte-hatch": ["빈틈", 1, 0.94, 0.89, 1, 0.83],
  "v6:v7-textile-satin-thread": ["빈틈", 1, 0.79, 0.94, 0.94, 0.96],
  "v6:v7-textile-twill-denim": ["빗", 0.93, 0.93, 0.8, 1, 0.92],
  "v6:v7-textile-wool-twill": ["빈틈", 0.91, 0.92, 0.71, 1, 0.88],
  "v6:v7-vector-contour-etch": ["빈틈", 0.94, 0.98, 0.98, 1, 0.96],
  "v6:v7-vector-vortex-ink": ["빈틈", 0.99, 0.99, 0.99, 0.96, 0.88],
  "v6:v7-vector-windgrass": ["빈틈", 0.85, 1, 0.97, 0.96, 0.88],
  "v6:v9-romance-petal-glow": ["옅음", 0.84, 0.93, 0.89, 0.92, 0.67],
  "v6:vortex-flow": ["옅음", 0.83, 0.47, 0.72, 0.52, 0.75],
  "v6:woven-ribbon": ["또렷", 1, 1, 1, 1, 1],
  "v6:zipper-teeth": ["또렷", 1, 1, 1, 1, 1],
  // 재질 브러시: 성긴 그물. 곧게 그으면 그물이 드러나지 않아서, 네 방향으로 물결치며 긋고 길에서 떨어진 거리마다 잉크를 평균냈다.
  "v6:harmony-grid": ["옅음", 1, 0.97, 0.76, 0.76, 0.71],
  "v6:harmony-shaded": ["옅음", 1, 1, 1, 1, 0.29],
  "v6:harmony-sketchy": ["옅음", 1, 0.98, 0.98, 1, 0.25],
  "v6:harmony-web": ["옅음", 0.99, 0.99, 1, 0.99, 0.38],
  "v6:klecks-chemy": ["옅음", 0.56, 1, 0.61, 0.59, 0.58],
  "v6:klecks-sketchy": ["옅음", 1, 0.97, 1, 0.91, 0.25],
};

/** 작업대에서 부품과 조절값을 바꿔 짠 브러시. 같은 방법으로 쟀다. */
const BUILT: readonly (readonly [name: string, from: string, parts: Partial<BrushStudioV6Slots>, tuning: Partial<BrushStudioV6Tuning>, drawn: Drawn])[] = [
  ["무늬 촉을 단 나이프", "v6:impasto-knife", { tip: "tip-motif-atlas" }, {}, ["또렷", 0.89, 0.87, 0.38, 0.97, 0.88]],
  ["무늬 촉을 단 강모", "v6:oil-hair-mixer", { tip: "tip-motif-atlas" }, {}, ["모", 1, 1, 1, 1, 0.96]],
  ["네온을 끈 꽃잎", "v6:v9-romance-petal-glow", { finish: [] }, {}, ["빈틈", 0.98, 0.95, 0.94, 0.99, 0.96]],
  ["네온을 두른 모난 촉", "v6:natural-calligraphy", { finish: ["finish-neon"] }, {}, ["옅음", 0.98, 0.98, 0.94, 1, 0.62]],
  ["빛으로 긋는 나이프", "v6:impasto-knife", { deposition: "deposit-light" }, {}, ["옅음", 0.98, 0.98, 0.94, 1, 0.62]],
  ["덜 젖은 모난 촉", "v6:natural-calligraphy", { deposition: "deposit-watercolor" }, { wetness: 0.2, diffusion: 0.9, absorbency: 0.5 }, ["또렷", 0.87, 0.87, 0.41, 1, 0.79]],
  ["번지지 않아도 젖은 모난 촉", "v6:natural-calligraphy", { deposition: "deposit-watercolor" }, { wetness: 0.4, diffusion: 0, absorbency: 0.5 }, ["옅음", 0.97, 0.97, 0.9, 1, 0.71]],
  ["수채로 긋는 비틀린 촉", "v6:calligraphy-barrel-twist-nib", { deposition: "deposit-watercolor" }, {}, ["또렷", 0.76, 0.76, 0.39, 1, 0.88]],
  ["젖어도 번지지 않는 펜", "v6:clean-ink", { deposition: "deposit-watercolor" }, { wetness: 0.9 }, ["또렷", 1, 1, 1, 1, 0.88]],
  ["젖어서 널리 번지는 펜", "v6:clean-ink", { deposition: "deposit-watercolor" }, { wetness: 0.9, diffusion: 0.9, absorbency: 0.5 }, ["옅음", 1, 1, 1, 1, 0.71]],
  ["물감을 얇게 바르는 데님", "v6:v7-textile-twill-denim", { physics: [], finish: [] }, {}, ["빈틈", 0.91, 0.91, 0.8, 1, 0.96]],
  ["직조 무늬 펜", "v6:clean-ink", { pattern: "pattern-weave" }, {}, ["빈틈", 0.92, 0.97, 0.94, 1, 0.88]],
  ["벽돌 무늬 펜", "v6:clean-ink", { pattern: "pattern-brick" }, {}, ["빈틈", 0.74, 0.96, 0.91, 0.93, 0.88]],
];

/** 붓끝은 쓸고 간 길이만큼만 쌓여서, 또렷한 원도 가장자리가 옅다(마지막 수가 0.83). 어긋남은 여기까지 받아들인다. */
const TOLERANCE = 0.21;

/** 폭이나 고르기가 자리와 방향마다 달라, 어떤 기본 모양과도 맞지 않는 무늬. 둥근 붓끝으로 대신한다. */
const SHAPELESS = [
  "v6:branching-veins", "v6:gravity-fountain", "v6:harmony-chrome", "v6:harmony-fur", "v6:harmony-longfur", "v6:harmony-shaded",
  "v6:harmony-sketchy", "v6:harmony-squares", "v6:harmony-web", "v6:klecks-chemy", "v6:klecks-sketchy", "v6:orbital-lace", "v6:vortex-flow",
];
/** 모양은 맞지만 폭이 더 어긋나는 브러시. 심의 양옆에 옅은 줄이 붙거나, 촉이 종이의 결을 타고 더 눕거나, 비스듬한 실이 겹친다. */
const LOOSE = ["v6:calligraphy-barrel-twist-nib", "v6:v7-gesso-scrape-oil", "v6:v7-heavy-canvas-impasto", "v6:v7-textile-wool-twill"];

/** 톡 찍은 자국의 짧은 쪽을 긴 쪽으로 나눈 값과, 자국에 꼭 맞는 원을 채운 몫. 띠의 폭이 어느 쪽으로든 같은 모양들은 자국으로 가린다. */
type Tapped = readonly [flat: number, filled: number];
const TAPPED: Readonly<Record<string, Tapped>> = {
  pencil: [1, 0.94],
  "hard-airbrush": [1, 0.93],
  "soft-pencil": [1, 0.48],
  "pencil--side-shade": [1, 0.55],
  "ink-wash": [1, 0.56],
  neon: [1, 0.54],
  "v6:petal-blossom": [0.93, 0.47],
  oil: [0.99, 0.56],
  "oil-filbert": [0.53, 0.47],
  "bristle-round-loaded": [0.46, 0.44],
  "paint-roller": [0.29, 0.31],
  "bristle-flat-streak": [0.35, 0.27],
  "bristle-fan-dry": [0.3, 0.16],
};
/** 손에 쥔 각도 그대로 있는 납작한 촉은 자국까지 거의 같다. */
const HELD: Readonly<Record<string, Tapped>> = {
  "alcohol-marker": [0.83, 0.57],
  "brush-pen": [0.92, 0.91],
  calligraphy: [0.63, 0.24],
  "felt-tip": [0.95, 0.87],
  "fountain-pen": [0.73, 0.49],
  marker: [0.85, 0.61],
  "marker-bold": [0.81, 0.5],
  "parallel-pen": [0.16, 0.16],
  "v6:calligraphy-barrel-twist-nib": [0.15, 0.17],
  "v6:v7-vellum-fine-ink": [0.98, 0.34],
};

/** 목록에서 고른 브러시. 라이선스 때문에 고를 수 없는 줄은 빠진다. */
const brushes = new Map<string, StudioBrushSnapshot>();

beforeAll(async () => {
  for (const { id } of [...STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS, ...STUDIO_PAINT_BRUSH_CATALOG_ITEMS]) {
    const selection = await materializeStudioBrushCatalogSelection(id);
    if (!selection) continue;
    const { runtimeBrushId: brushId, defaultWidth: strokeWidth, defaultOpacity: brushOpacity } = selection;
    const applied = { brushId, strokeWidth, brushOpacity, color: "#16100c" };
    brushes.set(id, studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, applied));
  }
}, 120_000);

function brushOf(id: string): StudioBrushSnapshot {
  const brush = brushes.get(id);
  if (!brush) throw new Error(`고를 수 없는 브러시: ${id}`);
  return brush;
}

function rebuilt(from: string, parts: Partial<BrushStudioV6Slots>, tuning: Partial<BrushStudioV6Tuning>): StudioBrushSnapshot {
  const brush = brushOf(from), programs = brush.enginePrograms!, material = programs.material!;
  const changed = { ...material, slots: { ...material.slots, ...parts }, tuning: { ...material.tuning, ...tuning } };
  return { ...brush, enginePrograms: { ...programs, material: changed } };
}

/** 실제 획을 잰 브러시들. */
function drawnBrushes(): readonly { readonly name: string; readonly brush: StudioBrushSnapshot; readonly drawn: Drawn }[] {
  return [
    ...Object.entries(DRAWN).map(([name, drawn]) => ({ name, brush: brushOf(name), drawn })),
    ...BUILT.map(([name, from, parts, tuning, drawn]) => ({ name, brush: rebuilt(from, parts, tuning), drawn })),
  ];
}

/** 붓의 반지름과, 붓을 움직이는 그림의 한 변. */
const RADIUS = 60;
const SIDE = 480;

/** 돌리지 않은 그림에 놓은 붓끝. 종이와 질감 그림의 결은 뺀다. */
function tipOf(brush: StudioBrushSnapshot): RetouchTip {
  const tip = retouchTipOfBrush(brush);
  if (!tip) throw new Error(`붓끝을 만들지 못했다: ${brush.brushId}`);
  return { ...placeRetouchTip(tip, brush, { width: SIDE }, SIDE, SIDE), layers: [] };
}

/** 점들을 지나는 획의 도장마다 진하기를 쌓은 그림. */
function painted(tip: RetouchTip, points: readonly { x: number; y: number }[]): Float64Array {
  const gap = RADIUS * 0.35, path = createRetouchDabPath(gap, 1000), ink = new Float64Array(SIDE * SIDE);
  path.extend(points);
  path.end();
  const brush = openRetouchTip(tip, path.dabs, { radius: RADIUS, gap, width: SIDE, height: SIDE });
  for (let index: number = brush.start(true) ?? 0; index < path.dabs.length; index += 1) {
    const { minX, minY, maxX, maxY, weights, travel } = brush.lay(index);
    let read = 0;
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1, read += 1) ink[y * SIDE + x]! += weights[read]! * travel;
  }
  return ink;
}

/** turn(도) 쪽으로 곧게 그은 띠를 가로지르는 줄마다의 잉크. 획의 양 끝은 빼고 더한다. */
function bandOf(tip: RetouchTip, turn: number): number[] {
  const x = Math.cos((turn * Math.PI) / 180), y = Math.sin((turn * Math.PI) / 180);
  const at = (far: number, aside: number) => ({ x: SIDE / 2 + x * far - y * aside, y: SIDE / 2 + y * far + x * aside });
  const ink = painted(tip, [at(-170, 0), at(170, 0)]);
  return Array.from({ length: 2 * RADIUS + 21 }, (_, line) => {
    let total = 0;
    for (let far = -90; far <= 90; far += 1) {
      const spot = at(far, line - RADIUS - 10);
      total += ink[Math.round(spot.y) * SIDE + Math.round(spot.x)]!;
    }
    return total;
  });
}

/** 보이는 줄(가장 진한 줄의 10%부터)의 처음과 끝. */
function edgesOf(lines: readonly number[]): readonly [from: number, to: number] {
  const darkest = Math.max(...lines), isSeen = (ink: number) => ink > darkest * 0.1;
  return [lines.findIndex(isSeen), lines.findLastIndex(isSeen) + 1];
}

/** 붓의 지름에 견준 띠의 폭. */
function widthOf(lines: readonly number[]): number {
  const [from, to] = edgesOf(lines);
  return (to - from) / (2 * RADIUS);
}

/** 띠마다 폭을 48칸으로 나누어 겹치고, 모와 점의 틈이 메워지게 아홉 칸씩 고르게 편 뒤, 가장 진한 칸의 절반이 넘는 몫을 센다. */
function solidOf(bands: readonly (readonly number[])[]): number {
  const cells = Array.from({ length: 48 }, () => 0);
  for (const lines of bands) {
    const [from, to] = edgesOf(lines), darkest = Math.max(...lines), step = (to - from) / cells.length;
    lines.forEach((ink, line) => cells.forEach((_, cell) => {
      const start = from + cell * step, inside = Math.min(line + 1, start + step) - Math.max(line, start);
      if (inside <= 0) return;
      cells[cell]! += (ink * inside) / darkest;
      cells[cells.length - 1 - cell]! += (ink * inside) / darkest;
    }));
  }
  const even = cells.map((_, cell) => cells.slice(Math.max(0, cell - 4), cell + 5).reduce((sum, ink) => sum + ink, 0));
  return even.filter((ink) => ink > Math.max(...even) / 2).length / cells.length;
}

/** 톡 찍은 붓끝. 획을 따르는 붓끝은 획이 turn(도) 쪽으로 갈 때처럼 놓는다. 보이는 칸은 가장 진한 칸의 10%부터다. */
function tapOf(tip: RetouchTip, turn = 0) {
  const ink = painted({ ...tip, rest: tip.follows ? (turn * Math.PI) / 180 : 0 }, [{ x: SIDE / 2, y: SIDE / 2 }]);
  const darkest = ink.reduce((most, value) => Math.max(most, value), 0), isSeen = (at: number) => ink[at]! > darkest * 0.1;
  return { ink, darkest, isSeen, seen: [...ink.keys()].filter(isSeen) };
}

/** 톡 찍은 붓끝의, `TAPPED` 와 같은 두 값. */
function tappedOf(tip: RetouchTip): Tapped {
  const { ink, darkest, seen } = tapOf(tip);
  const columns = seen.map((at) => (at % SIDE) - SIDE / 2), rows = seen.map((at) => Math.floor(at / SIDE) - SIDE / 2);
  const [across, down] = [columns, rows].map((spots) => Math.max(...spots) - Math.min(...spots) + 1) as [number, number];
  const farthest = Math.max(...columns.map((x, at) => Math.hypot(x, rows[at]!)));
  return [Math.min(across, down) / Math.max(across, down), ink.reduce((sum, value) => sum + value, 0) / darkest / (Math.PI * farthest ** 2)];
}

/**
 * 붓끝의 결. 보이는 칸이 거의 다 진하면 또렷하다. 아니면 가운데에서 세 화소씩 떨어진 양옆의 평균과 다른 만큼을, 획이 가는 쪽과 획을 가로지르는 쪽으로
 * 잰다. 옅은 원은 둘 다 0에 가깝고, 모와 빗은 가로지르는 쪽만 크다.
 */
function grainOf(tip: RetouchTip, turn: number): string {
  const { ink, darkest, isSeen, seen } = tapOf(tip, turn), dark = seen.filter((at) => ink[at]! > darkest / 2).length / seen.length;
  if (dark > 0.87) return "또렷";
  const [ahead, aside] = turn === 0 ? [3, 3 * SIDE] : [3 * SIDE, 3];
  let along = 0, across = 0, total = 0, empty = 0;
  for (let y = SIDE / 2 - 15; y <= SIDE / 2 + 15; y += 1) for (let x = SIDE / 2 - 15; x <= SIDE / 2 + 15; x += 1) {
    const at = y * SIDE + x;
    along += Math.abs(2 * ink[at]! - ink[at - ahead]! - ink[at + ahead]!);
    across += Math.abs(2 * ink[at]! - ink[at - aside]! - ink[at + aside]!);
    total += ink[at]!;
    if (!isSeen(at)) empty += 1;
  }
  const rough = (along + across) / total;
  if (rough < 0.1) return "옅음";
  if (across > along * 3) return empty > 100 ? "빗" : "모";
  if (rough < 0.6) return "빈틈";
  return rough < 2 ? "점" : dark > 0.4 ? "망점" : "번진 망점";
}

interface Swept { readonly band: readonly number[]; readonly grains: readonly string[] }
const swept = new Map<string, Swept>();

/** 붓끝이 쓸고 간 띠의, `DRAWN` 과 같은 다섯 수와, 획이 오른쪽과 아래로 갈 때의 결. 여러 브러시가 빌리는 붓끝은 한 번만 잰다. */
function sweptBy(brush: StudioBrushSnapshot): Swept {
  const tip = tipOf(brush), name = `${tip.follows}|${tip.angle}|${tip.wander}|${tip.cells.join()}`;
  let own = swept.get(name);
  if (!own) {
    const bands = [0, 90, 45, -45].map((turn) => bandOf(tip, turn));
    own = { band: [...bands.map(widthOf), solidOf(bands)], grains: [0, 90].map((turn) => grainOf(tip, turn)) };
    swept.set(name, own);
  }
  return own;
}

describe("붓끝을 그대로 가져올 수 없는 브러시가 빌리는 기본 모양", () => {
  it("모양을 빌리는 브러시는 빠짐없이 실제 획을 재 두었다", () => {
    const borrowing = [...brushes].flatMap(([id, brush]) => (retouchTipOfBrush(brush)?.lookalike ? [id] : []));
    expect(borrowing.sort()).toEqual(Object.keys(DRAWN).sort());
  });

  it("빌린 붓끝이 쓸고 간 띠는 오른쪽, 아래, 두 대각선으로 그은 실제 획만큼 넓고 고르다", () => {
    const far = drawnBrushes().flatMap(({ name, brush, drawn: [, ...drawn] }) => {
      const { band } = sweptBy(brush), off = Math.max(...drawn.map((value, at) => Math.abs(value - band[at]!)));
      return off > TOLERANCE ? [{ name, off, drawn, band }] : [];
    });
    const known = [...SHAPELESS, ...LOOSE];
    expect(far.filter(({ name }) => !known.includes(name))).toEqual([]);
    expect(known.filter((name) => !far.some((row) => row.name === name))).toEqual([]);
  });

  it("붓끝의 결은 적어 둔 대로이고, 모와 빗은 어느 쪽으로 그어도 획을 따라 눕는다", () => {
    const wrong = drawnBrushes().flatMap(({ name, brush, drawn: [grain] }) => {
      const { grains } = sweptBy(brush);
      return grains.every((own) => own === grain) ? [] : [{ name, grain, grains }];
    });
    expect(wrong).toEqual([]);
  });

  it("흩어진 점만 도장마다 돌려, 획을 따라 줄로 이어지지 않는다", () => {
    const wrong = drawnBrushes().filter(({ brush, drawn: [grain] }) => tipOf(brush).wander !== (grain === "점" ? Math.PI : 0));
    expect(wrong.map(({ name }) => name)).toEqual([]);
  });

  it.each([
    ...Object.entries(TAPPED).map(([id, tapped]) => [id, tapped, 0.15] as const), ...Object.entries(HELD).map(([id, tapped]) => [id, tapped, 0.05] as const),
  ])("%s 의 붓끝은 톡 찍은 실제 자국만큼 납작하고 차 있다", (id, [flat, filled], most) => {
    const [ownFlat, ownFilled] = tappedOf(tipOf(brushOf(id)));
    expect(Math.abs(ownFlat - flat)).toBeLessThan(most);
    expect(Math.abs(ownFilled - filled)).toBeLessThan(most);
  });

  it("납작붓의 얇은 촉은 완만히 오르는 획에서 가늘고, 촉을 가로질러 그을 때도 태우고 문지를 만큼 두껍다", () => {
    const ribbon = tipOf(brushOf("brush")), round = tipOf(brushOf("pen"));
    // 실제 획의 폭은 오른쪽으로 22.5도 오를 때 0.15, 45도 오를 때 0.27쯤이다. 촉은 그 사이의 30도로 누워 있다.
    expect(widthOf(bandOf(ribbon, -22.5))).toBeLessThan(0.23);
    expect(widthOf(bandOf(ribbon, -45))).toBeLessThan(0.33);
    // 한 자리를 지나는 동안 쌓이는 양. 이보다 적으면 문지르기가 처음 두께(0.28)의 절반도 듣지 않는다.
    expect(Math.max(...bandOf(ribbon, 60)) / Math.max(...bandOf(round, 60))).toBeGreaterThan(0.175);
  });

  it("엔진이 결을 찍기 전에 저장한 분필은 지금도 빈틈없는 띠로 그려지므로, 펜처럼 또렷한 원을 빌린다", () => {
    expect(retouchLookalikeOf(brushOf("chalk"))).toBe(retouchLookalikeOf(brushOf("pen")));
  });

  it("표에 적은 이름은 모두 목록이나 재질 엔진에 있고, 엔진이 쓰는 무늬는 빠짐없이 적혀 있다", () => {
    const weaves = BRUSH_STUDIO_V6_NODES.filter(({ id, slot }) => slot === "pattern" && isBrushStudioV6MaterialNodeImplemented(id));
    const woven = RETOUCH_LOOKALIKES_BY_WEAVE.flatMap(([, names]) => names), named = RETOUCH_LOOKALIKES_BY_BRUSH.flatMap(([, names]) => names);
    expect(named.filter((id) => !brushes.has(id))).toEqual([]);
    expect(woven.filter((name) => !BRUSH_STUDIO_V6_NODES.some(({ id }) => id === name))).toEqual([]);
    expect(new Set([...named, ...woven]).size).toBe(named.length + woven.length);
    expect([...weaves, ...BRUSH_STUDIO_V6_TOPOLOGIES].map(({ id }) => id).filter((id) => !woven.includes(id))).toEqual(["pattern-none"]);
  });
});
