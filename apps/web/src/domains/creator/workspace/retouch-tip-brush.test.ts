import { isDeepStrictEqual } from "node:util";

import { beforeAll, describe, expect, it, vi } from "vitest";

import { studioCatalogStroke, studioCommittedMarks, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import { convertStudioAbrDocument } from "../studio-abr-import";
import { planStudioDynamicBrushCoverageAndLegacyMarks } from "../studio-dynamic-brush-coverage-renderer";
import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";
import { STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS, STUDIO_PAINT_BRUSH_CATALOG_ITEMS } from "../brush/studio-brush-catalog";
import {
  getCachedDabTipEntry, isStudioStampOssTexturedTipKind, resetStudioStampDabTipCanvasCacheForTests, STUDIO_STAMP_TIP_PHASE_COUNT,
} from "../brush/studio-brush-dry-tooth-cache";
import { normalizeStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import { updateStudioBrushDynamicsScatterCount } from "../brush/studio-brush-dynamics-editor";
import { createBrush, DEFAULT_STUDIO_BRUSH_SNAPSHOT, normalizeStoredBrush, type StudioBrushSnapshot } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import { rasterizeStudioBrushSoftFalloffMaskRgba } from "../brush/studio-brush-soft-falloff-stamp";
import { resolveStudioStampBrushKind, resolveStudioStampBrushStyle, stampStrokeDot } from "../brush/studio-brush-stamp-engine";
import {
  buildStudioBrushTipAlphaMap, encodeStudioBrushTipAlphaMapBase64, sampleStudioBrushTipAlphaMap, type StudioBrushTipAlphaMap,
} from "../brush/studio-brush-tip-stamp";
import { planStudioDrawPointerStart } from "../brush/studio-draw-pointer-start-plan";
import { STUDIO_DRY_MEDIA_CORE_IDS } from "../brush/studio-dry-media-kernel-tip";
import { STUDIO_PAPER_MEDIA_INTERACTION_V1 } from "../brush/studio-paper-media-profile";
import { STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V3 } from "../brush/studio-paper-substrate-model";
import { RETOUCH_TIP_SIDE as SIDE } from "./retouch-tip";
import { retouchTipOfBrush, type BrushRetouchTip } from "./retouch-tip-brush";
import { retouchLookalikeOf } from "./retouch-tip-lookalike";
import { STUDIO_WEB_DRAWING_KIT_OWNED_BRUSH_IDS, studioWebDrawingKitOwnsStrokeGeometry } from "./web-drawing-stroke-bridge";

import type { StudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import type { DrawEl } from "../studio-element-model";
import type { Brush, SampleInfo } from "ag-psd";

/** 브러시 목록에서 하나를 골랐을 때 편집기가 손에 쥐는 브러시(`useBrushSymmetrySlice`). 라이선스 때문에 고를 수 없는 줄은 null. */
async function pick(id: string): Promise<StudioBrushSnapshot | null> {
  const selection = await materializeStudioBrushCatalogSelection(id);
  if (!selection) return null;
  const { runtimeBrushId: brushId, defaultWidth: strokeWidth, defaultOpacity: brushOpacity } = selection;
  const applied = { brushId, strokeWidth, brushOpacity, color: "#16100c" };
  return studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, applied);
}

async function picked(id: string): Promise<StudioBrushSnapshot> {
  const brush = await pick(id);
  if (!brush) throw new Error(`고를 수 없는 브러시: ${id}`);
  return brush;
}

/** 브러시 편집기에서 촉을 바꾼 브러시. */
function withTip(
  brush: StudioBrushSnapshot, tip: StudioBrushDynamicsSettings["tip"], extra: StudioBrushDynamicsSettings = {},
): StudioBrushSnapshot {
  return { ...brush, brushDynamics: normalizeStudioBrushDynamicsSettings({ ...brush.brushDynamics, tip, ...extra }) };
}

function tipOf(brush: StudioBrushSnapshot): BrushRetouchTip {
  const tip = retouchTipOfBrush(brush);
  if (!tip) throw new Error(`붓끝을 만들지 못했다: ${brush.brushId}`);
  return tip;
}

const MIDDLE = (SIDE - 1) / 2;
const RADIUS = SIDE / 2 - 1;

/** 가장 진한 칸, 보이는 칸(가장 진한 칸의 2%부터)까지의 가장 먼 거리(원의 반지름이 1), 바깥 한 줄에 남은 칸 수. */
function fitOf(cells: Uint8Array) {
  let peak = 0, farthest = 0, rim = 0;
  cells.forEach((value, index) => {
    const column = index % SIDE, row = Math.floor(index / SIDE);
    peak = Math.max(peak, value);
    if (value >= 5) farthest = Math.max(farthest, Math.hypot(column - MIDDLE, row - MIDDLE) / RADIUS);
    if (value > 0 && (column === 0 || row === 0 || column === SIDE - 1 || row === SIDE - 1)) rim += 1;
  });
  return { peak, farthest, rim };
}

/** 가운데가 (0, 0)이고 브러시의 반지름이 1인 자리의 진하기. */
type Drawn = (x: number, y: number) => number;

/** 칸마다 원의 가운데에서 잰 자리와 거리. */
const SPOTS = Array.from({ length: SIDE * SIDE }, (_, index) => {
  const x = (index % SIDE - MIDDLE) / RADIUS, y = (Math.floor(index / SIDE) - MIDDLE) / RADIUS;
  return { x, y, away: Math.hypot(x, y) };
});

/** 원의 반지름을 reach 로 잡고 그린 칸들. 가장 진한 칸이 1이다. */
function sized(at: Drawn, reach: number, spots = SPOTS): Float64Array {
  const cells = Float64Array.from(spots, ({ x, y }) => at(x * reach, y * reach)), darkest = Math.max(...cells);
  return cells.map((value) => value / darkest);
}

/** 붓끝과 같은 방법으로 고른 원의 반지름. 가장 진한 칸의 2%가 넘는 가장 먼 칸이 원에 닿을 때까지 맞춘다. */
function fit(at: Drawn): number {
  let reach = 1.6;
  for (let pass = 0; pass < 3; pass += 1) {
    reach *= sized(at, reach).reduce((far, value, index) => (value > 0.02 ? Math.max(far, SPOTS[index]!.away) : far), 0);
  }
  return reach;
}

function fitted(at: Drawn): Float64Array {
  return sized(at, fit(at));
}

/** 칸마다의 차이를 남는 양에 견준 값. */
function apart(one: ArrayLike<number>, other: ArrayLike<number>): number {
  let difference = 0, ink = 0;
  for (let index = 0; index < one.length; index += 1) {
    difference += Math.abs(one[index]! - other[index]!);
    ink += other[index]!;
  }
  return difference / ink;
}

function differenceOf(cells: Uint8Array, at: Drawn): number {
  return apart(Array.from(cells, (value) => value / 255), fitted(at));
}

/** 결까지 견준 차이. 고운 결은 반 칸만 어긋나도 달라 보이므로, 크기를 조금씩 바꿔 가장 가까운 것과 견준다. 다섯 칸에 하나씩 본다. */
function grainDifferenceOf(cells: Uint8Array, at: Drawn): number {
  const few = SPOTS.filter((_, index) => index % 5 === 0), own = few.map((_, index) => cells[index * 5]! / 255), reach = fit(at);
  return Math.min(...Array.from({ length: 18 }, (_, step) => apart(own, sized(at, reach * (0.95 + step * 0.004), few))));
}

/** 여덟 칸씩 뭉갠 잉크가 놓인 자리의 차이. 엔진은 도장마다 칸의 진하기를 조금씩 흔들어서, 칸마다 견주면 결이 고운 촉이 달라 보인다. */
function smearedDifferenceOf(cells: Uint8Array, at: Drawn): number {
  const smeared = (values: ArrayLike<number>) => {
    const blocks = new Float64Array((SIDE / 8) ** 2);
    let ink = 0;
    for (let index = 0; index < values.length; index += 1) {
      blocks[(index >> 10) * (SIDE / 8) + ((index % SIDE) >> 3)]! += values[index]!;
      ink += values[index]!;
    }
    return blocks.map((value) => value / ink);
  };
  return apart(smeared(cells), smeared(fitted(at)));
}

/** 보이는 원의 안쪽에서 비어 있는 칸, 꽉 찬 칸, 평균 진하기의 몫. 엔진이 위아래를 깎는 결도 있어 가운데 띠만 본다. */
function grainOf(cells: ArrayLike<number>): readonly number[] {
  const seen = Array.from(cells), side = Math.sqrt(seen.length), middle = (side - 1) / 2, peak = Math.max(...seen);
  const away = seen.map((_, at) => Math.hypot(at % side - middle, Math.floor(at / side) - middle));
  const edge = Math.max(...away.filter((_, at) => seen[at]! > peak * 0.02));
  const inner = seen.map((value) => value / peak)
    .filter((_, at) => away[at]! < edge * 0.8 && Math.abs(Math.floor(at / side) - middle) < edge / 2);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return [mean(inner.map((value) => Number(value < 0.05))), mean(inner.map((value) => Number(value > 0.95))), mean(inner)];
}

/** 붓끝의 결이 엔진이 돌려 쓰는 무늬들의 결에서 벗어난 만큼. 무늬마다 조금씩 다르므로 그 사이에 들면 0이다. */
function strayFrom(cells: Uint8Array, stamps: readonly ArrayLike<number>[]): number {
  const drawn = stamps.map(grainOf);
  return Math.max(0, ...grainOf(cells).flatMap((own, which) => {
    const range = drawn.map((stamp) => stamp[which]!);
    return [Math.min(...range) - own, own - Math.max(...range)];
  }));
}

/** 촉의 네모(-1~1) 안에서 그림을 읽는다. 네모 밖은 비어 있다. */
function readAt(map: StudioBrushTipAlphaMap, u: number, v: number): number {
  const cell = (value: number) => ((value + 1) * map.size) / 2 - 0.5;
  return Math.max(Math.abs(u), Math.abs(v)) < 1 ? sampleStudioBrushTipAlphaMap(map, cell(u), cell(v)) : 0;
}

/** 이 브러시로 획을 시작할 때 편집기가 정하는 그리는 방식. 목록의 이름이 따로 없는 브러시는 제 이름을 적는다. */
function strokeStart(brush: StudioBrushSnapshot) {
  const {
    brushId, sourcePresetId, brushDynamics, stampTuning, enginePrograms, strokeWidth, brushOpacity, color, tipAngle, tipRoundness,
  } = brush;
  return planStudioDrawPointerStart({
    id: "stroke", position: { x: 40, y: 40 }, pointer: { pointerType: "pen", pressure: 1, timeStamp: 0 }, positionScale: 1,
    drawMode: "pen", drawShape: "line", shapeFill: false, symmetry: { type: "none", centerX: 0, centerY: 0, radialCount: 1 },
    brush: brushId, brushCatalogId: sourcePresetId ?? brushId, brushDynamics, stampTuning, brushEnginePrograms: enginePrograms, strokeWidth,
    brushOpacity, color,
    brushTip: { tiltEnabled: false, angleDeg: tipAngle, roundness: tipRoundness },
    stabilizer: 0, stabilizerMode: "standard", velocitySensitivity: 0.65, pressureCurve: 1,
  });
}

/** 도장 엔진이 이 브러시로 그릴 때 쓰는 설정. */
function stampStyleOf({ brushId, stampTuning }: StudioBrushSnapshot) {
  const plain = { color: "#000000", size: 200, opacity: 1 };
  return resolveStudioStampBrushStyle(resolveStudioStampBrushKind(brushId)!, plain, stampTuning, brushId);
}

/** 도장 엔진이 캔버스에 그리는 도장 하나. 엔진이 부르는 원과 번짐만 셈하는 캔버스를 준다. 돌린 각도는 따로 알려 준다. */
function stampedBy(brush: StudioBrushSnapshot): { readonly at: Drawn; readonly turn: number } {
  const stops: (readonly [number, number])[] = [], nothing = () => undefined;
  let turn = 0, squash = 1, radius = 1, inner = 0;
  const context: Pick<
    CanvasRenderingContext2D,
    | "save" | "restore" | "translate" | "rotate" | "scale" | "beginPath" | "arc" | "fill" | "createRadialGradient"
    | "globalAlpha" | "fillStyle"
  > = {
    save: nothing, restore: nothing, translate: nothing, beginPath: nothing, fill: nothing, globalAlpha: 1, fillStyle: "",
    rotate(angle) { turn = angle; },
    scale(_across, down) { squash = down; },
    arc(_x, _y, size) { radius = size; },
    createRadialGradient(_x, _y, from) {
      inner = from;
      return { addColorStop(at, color) {
        // Capture the real Canvas stop opacity as authored, independently of the tip profile.
        const rgbaAlpha = /^rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)$/u.exec(color);
        stops.push([at, color === "transparent" ? 0 : rgbaAlpha ? Number(rgbaAlpha[1]) : 1]);
      } };
    },
  };
  stampStrokeDot(context as CanvasRenderingContext2D, stampStyleOf(brush), 0, 0, 1);
  return {
    turn,
    at(x, y) {
      const away = Math.hypot(x, y / squash), along = (away - inner / radius) / (1 - inner / radius);
      if (away >= 1) return 0;
      const next = stops.findIndex(([at]) => at >= along);
      if (next < 1) return stops[0]?.[1] ?? 1;
      const [from, before] = stops[next - 1]!, [to, after] = stops[next]!;
      return before + ((after - before) * (along - from)) / (to - from);
    },
  };
}

/** 도장 엔진이 무늬 있는 재료로 굽는 네 가지 도장. 엔진이 캔버스에 넣는 픽셀을 받는다. */
function bakedBy(brush: StudioBrushSnapshot): readonly ArrayLike<number>[] {
  const { kind, color, hardness } = stampStyleOf(brush), stamps: ArrayLike<number>[] = [];
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({
        createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: ({ data }: ImageData) => { stamps.push(data.filter((_, at) => at % 4 === 3)); },
      }),
    }),
  });
  resetStudioStampDabTipCanvasCacheForTests();
  for (let dab = 0; dab < STUDIO_STAMP_TIP_PHASE_COUNT; dab += 1) getCachedDabTipEntry(kind, color, SIDE / 2, hardness, dab);
  vi.unstubAllGlobals();
  return stamps;
}

type Marks = ReturnType<typeof studioCommittedMarks>;

/** 끝까지 누르고 곧게 그은 획. */
function straightStroke(id: string) {
  return studioCatalogStroke(id, { points: studioStraightPoints(200, 200, 160, 4), strokeWidth: 100, pressure: 1 });
}

/** 부드러운 원이 가운데에서 away 만큼 떨어진 자리에 남기는 몫. 엔진이 캔버스에 넣으려고 구운 그림에서 읽는다. */
function falloffAt({ exponent, tone }: NonNullable<Marks[number]["falloff"]>, away: number): number {
  const name = `${exponent}|${tone}`, mask = masks.get(name) ?? rasterizeStudioBrushSoftFalloffMaskRgba(exponent, undefined, tone)!;
  masks.set(name, mask);
  const middle = (mask.surfaceSize - 1) / 2;
  return mask.pixels[(middle * mask.surfaceSize + middle + Math.round((away * mask.resolution) / 2)) * 4 + 3]! / 255;
}
const masks = new Map<string, NonNullable<ReturnType<typeof rasterizeStudioBrushSoftFalloffMaskRgba>>>();

/** 그리기 엔진의 자국 하나가 문서의 한 자리에 남기는 몫. 촉의 그림이나 부드러운 원, 또렷한 타원으로 찍는다. */
function markReader({ x: left, y: top, radiusX, radiusY, angleRadians, alpha, texture, falloff }: Marks[number]): Drawn {
  const across = Math.cos(angleRadians), down = Math.sin(angleRadians);
  return (x, y) => {
    const u = ((x - left) * across + (y - top) * down) / radiusX, v = ((y - top) * across - (x - left) * down) / radiusY;
    if (texture) return alpha * readAt(texture.alphaMap, u, v);
    const away = Math.sqrt(u * u + v * v);
    return away >= 1 ? 0 : alpha * (falloff ? falloffAt(falloff, away) : 1);
  };
}

function planOf(element: DrawEl) {
  const stroke = planStudioDynamicBrushRender(element, element.brush!, false);
  if (stroke.status !== "ready") throw new Error(`획 계획이 거절됐다: ${element.brush}`);
  const [first] = stroke.plan.dabVariations;
  return { ...stroke.plan, dabs: first ? ("segments" in first ? first.segments.flat() : first) : [] };
}

/** 도장마다 흔들리는 몫을 뺀 브러시. */
function steady(brush: StudioBrushSnapshot): StudioBrushSnapshot {
  const still = <Property extends object>(property: Property) => ({ ...property, jitter: null });
  const { angle, roundness, opacity, flow } = brush.brushDynamics;
  return { ...brush, brushDynamics: { ...brush.brushDynamics, angle: still(angle), roundness: still(roundness), opacity: still(opacity), flow: still(flow) } };
}

/**
 * 끝까지 눌러 톡 찍었을 때 그리기 엔진이 남기는 자국들. 펜은 (0, 0)에 있다. 종이와 결, 스플래터가 획의 첫 도장에만 덧붙이는 자국은 뺀다.
 *
 * 마른 재료는 도장마다 가닥이 달라서 네 번을 겹친다. 키트에는 여덟 표본 동안 쉬는 펜을 준다. 점을 새로 뿌리는 붓은 표본마다 다른 자리에 찍고,
 * 나머지는 같은 도장을 되풀이하므로 한 번만 센다. 흘러내리는 붓은 쉬는 동안 방울이 떨어져서, 방울 없는 첫 표본만 준다.
 */
function tapOf(brush: StudioBrushSnapshot): Marks {
  const kit = studioWebDrawingKitOwnsStrokeGeometry(brush.brushId), { element } = strokeStart(steady(brush)), [penX, penY] = element.points as [number, number];
  const rest = Array.from({ length: kit && brush.brushId !== "web-gravity-drip" ? 8 : 1 });
  const { dabs, dynamics, materialIdentity, renderBudget, markBudget } = planOf({
    ...element, points: rest.flatMap(() => [penX, penY]), pressures: rest.map(() => 1),
  });
  const placed = dabs.map(({ x, y, size, angle }) => [x, y, size, angle].join()), fresh = dabs.filter((_, at) => placed.indexOf(placed[at]!) === at);
  const laid = kit
    ? fresh.map((dab) => ({ ...dab, x: fresh.length > 1 ? dab.x - penX : 0, y: fresh.length > 1 ? dab.y - penY : 0 }))
    : (materialIdentity.dryMediaPresetId ? [0, 1, 2, 3] : [1]).map((index) => ({ ...dabs[0]!, index, x: 0, y: 0 }));
  const { grain, seed } = brush.brushDynamics;
  const { coveragePlan } = planStudioDynamicBrushCoverageAndLegacyMarks({
    dabVariations: [laid], dynamics: { ...dynamics, grain: { ...grain, amount: Math.min(1e-9, grain.amount) } }, materialIdentity,
    dynamicSeed: seed, stroke: "#000000", stampGrid: renderBudget.stampGrid, markBudget,
  });
  if (!coveragePlan.ok) throw new Error(`자국 계획이 거절됐다: ${coveragePlan.reason}`);
  return coveragePlan.marks;
}

/** 톡 찍은 자국들이 겹친 모습. 붓끝을 돌려 두는 각도를 되돌려, 붓끝의 칸과 같은 쪽을 보게 읽는다. 가장 먼 자리가 1이다. */
function drawnBy(marks: Marks, angle: number): Drawn {
  const far = Math.max(...marks.map(({ x, y, radiusX, radiusY }) => Math.hypot(x, y) + Math.hypot(radiusX, radiusY)));
  const cosine = Math.cos(angle) * far, sine = Math.sin(angle) * far, readers = marks.map(markReader);
  return (x, y) => 1 - readers.reduce((clear, read) => clear * (1 - read(x * cosine - y * sine, x * sine + y * cosine)), 1);
}

describe("고를 수 있는 모든 내장 브러시", () => {
  const ids = [...new Set([...STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS, ...STUDIO_PAINT_BRUSH_CATALOG_ITEMS].map(({ id }) => id))];
  const made: {
    readonly id: string;
    readonly brush: StudioBrushSnapshot;
    readonly tip: BrushRetouchTip | null;
    /** 도장을 하나씩 셈하며 그리는 브러시가 획에 남긴 자국. */
    readonly marks: Marks | null;
  }[] = [];

  beforeAll(async () => {
    for (const id of ids) {
      const brush = await pick(id);
      if (!brush) continue;
      const dabs = strokeStart(brush).capturePointerDynamics && !brush.enginePrograms?.material;
      made.push({ id, brush, tip: retouchTipOfBrush(brush), marks: dabs ? studioCommittedMarks(await straightStroke(id)) : null });
    }
  }, 120_000);

  it("가장 진한 칸은 255, 가장 먼 보이는 칸은 붓의 원에 닿고, 바깥 한 줄은 비어 있다", () => {
    expect(made.length).toBeGreaterThan(400);
    const misfits = made.map(({ id, tip }) => ({ id, ...(tip ? fitOf(tip.cells) : { peak: 0, farthest: 0, rim: 0 }) }))
      .filter(({ peak, farthest, rim }) => peak !== 255 || farthest < 0.97 || farthest > 1.0001 || rim > 0);
    expect(misfits).toEqual([]);
  });

  it("저장했다가 다시 불러온 브러시도 같은 붓끝이 된다", () => {
    const changed = made.filter(({ brush, tip }) => {
      const again = retouchTipOfBrush(JSON.parse(JSON.stringify(brush)) as StudioBrushSnapshot);
      return !tip || !again || Buffer.compare(tip.cells, again.cells) !== 0
        || JSON.stringify({ ...tip, cells: null }) !== JSON.stringify({ ...again, cells: null });
    });
    expect(changed.map(({ id }) => id)).toEqual([]);
  });

  it("도장을 찍는 브러시만 제 촉을 쓰고, 나머지는 비슷한 모양이라고 알린다", () => {
    const wrong = made.filter(({ brush, tip, marks }) => {
      // 리본은 적힌 촉을 버리고 획의 윤곽을 채운다. 납작한 펜촉의 리본만 촉의 윤곽을 그대로 끈다.
      const ribbon = marks?.[0]?.ribbon, stamps = marks ?? strokeStart(brush).element.stampPipeline;
      const own = stamps && (!ribbon || ribbon.kind === "flat-nib-ribbon-polygon");
      // 키트의 이 붓들은 가는 동안에만 도장을 흔들거나 돌리고, 가는 점만 성기게 찍는다. 한 자리에는 획의 모양이 없다.
      return tip?.lookalike !== !(own && !["web-zigzag-edge", "web-spiro-orbit", "web-radial-burst"].includes(brush.brushId));
    });
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it("종이의 볼록한 곳에만 묻는 자국을 남기는 브러시만 종이를 탄다", async () => {
    const wrong: string[] = [];
    for (const { id, brush, tip, marks } of made) {
      const { element } = strokeStart(brush), stroke = marks && planStudioDynamicBrushRender(element, brush.brushId, false);
      const medium = stroke?.status === "ready" ? stroke.plan.paper?.medium : undefined;
      const catches = medium !== undefined && STUDIO_PAPER_MEDIA_INTERACTION_V1[medium].mode === "peak-catch";
      // 종이를 적어 두고도 그릴 때 쓰지 않는 브러시가 있어서, 종이를 깔았을 때 자국이 달라지는지까지 본다.
      const onPaper = catches && !isDeepStrictEqual(
        studioCommittedMarks({ ...await straightStroke(id), paperModel: STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V3 }), marks,
      );
      if (tip?.onPaper !== onPaper) wrong.push(id);
    }
    expect(wrong).toEqual([]);
    expect(made.filter(({ tip }) => tip?.onPaper).length).toBeGreaterThan(50);
  }, 60_000);

  it("적힌 촉을 찍지 않는 브러시는 그 촉이 무엇이든 비슷한 기본 모양을 빌린다", () => {
    const borrowed = made.filter(({ brush, marks }) => {
      const ribbon = marks?.[0]?.ribbon;
      return ribbon ? ribbon.kind !== "flat-nib-ribbon-polygon" : !marks && !strokeStart(brush).element.stampPipeline;
    });
    expect(borrowed.length).toBeGreaterThan(150);
    const wrong = borrowed.filter(({ brush, tip }) => {
      const { tip: recorded, ...rest } = brush.brushDynamics;
      const other = retouchTipOfBrush({ ...brush, brushDynamics: { ...rest, tip: { ...recorded, softness: 1 - recorded.softness } } });
      return !tip || !other || Buffer.compare(tip.cells, other.cells) !== 0;
    });
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it("모양을 빌리던 브러시의 촉에 작가가 그림을 넣으면 그 그림을 쓰고, 비슷한 모양이라고 하지 않는다", () => {
    const wrong = made.filter(({ brush, tip, marks }) => {
      if (!tip?.lookalike) return false;
      const pictured = tipOf(withTip(brush, { ...brush.brushDynamics.tip, alphaMapBase64: STAR_PICTURE, alphaMapSize: 64 }));
      const isBorrowed = Buffer.compare(pictured.cells, tip.cells) === 0;
      // 늘 리본으로 그리는 붓은 목록에서부터 촉 그림을 들고 있어도 찍지 않는다. 어떤 그림을 넣어도 빌린 모양 그대로다.
      return pictured.lookalike !== isBorrowed || (isBorrowed && !marks?.[0]?.ribbon);
    });
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it("비슷한 모양은 표가 고른 기본 모양을 적힌 배율로 누르거나 늘인 것이고, 적힌 대로 돈다", () => {
    const shapes = new Map<string, Float64Array>(), borrowed = made.filter(({ tip }) => tip?.lookalike);
    const wrong = borrowed.filter(({ brush, tip }) => {
      const { tip: basic, roundness = 1, degrees = 0, follows = false, wanderDegrees = 0 } = retouchLookalikeOf(brush), name = JSON.stringify([basic, roundness]);
      const map = buildStudioBrushTipAlphaMap(basic);
      // 길게 늘인 모양은 네모의 모서리까지의 원으로 잘린다.
      const shape = shapes.get(name) ?? fitted((x, y) => (Math.hypot(x, y) < Math.SQRT2 ? readAt(map, x, y / roundness) : 0));
      shapes.set(name, shape);
      return !tip || tip.follows !== follows || Math.abs(tip.angle - (degrees * Math.PI) / 180) > 1e-9
        || Math.abs(tip.wander - (wanderDegrees * Math.PI) / 180) > 1e-9 || apart(Array.from(tip.cells, (value) => value / 255), shape) > 0.1;
    });
    expect(borrowed.length).toBeGreaterThan(200);
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it("제 촉을 찍는 브러시의 붓끝은 엔진이 톡 찍은 자국과 같은 모양이다", () => {
    const measured = made.flatMap(({ id, brush, tip, marks }) => {
      // 납작한 펜촉의 리본은 자국을 다각형으로만 남긴다. 바느질 붓은 톡 찍으면 아무것도 남기지 않는다. 재료의 결은 아래에서 따로 본다.
      if (!tip || tip.lookalike || !marks || marks[0]!.ribbon || brush.brushDynamics.dryMediaKernelProgram || id === "web-dash-stitch") return [];
      return [{ id, difference: smearedDifferenceOf(tip.cells, drawnBy(tapOf(brush), tip.angle)) }];
    });
    expect(measured.length).toBeGreaterThan(230);
    expect(measured.filter(({ difference }) => difference > 0.15)).toEqual([]);
  }, 60_000);

  it("곧게 그은 획에서 엔진이 도장을 돌리는 쪽을 붓끝도 본다", async () => {
    const strays: string[] = [], spread: string[] = [], still: string[] = [];
    let compared = 0;
    for (const { id, tip, marks } of made) {
      if (!tip || tip.lookalike || !marks) continue;
      let steady = true;
      const off: number[] = [];
      for (const heading of [0, 35, 130]) {
        const along = (heading * Math.PI) / 180, steps = Array.from({ length: 51 }, (_, step) => step * 12);
        const points = steps.flatMap((far) => [400 + far * Math.cos(along), 400 + far * Math.sin(along)]);
        const { dabs } = planOf(await studioCatalogStroke(id, { points, strokeWidth: 20, pressure: 1 }));
        const away = dabs.map(({ angle }) => (angle * Math.PI) / 180 - tip.angle - (tip.follows ? along : 0));
        const cosine = away.reduce((sum, turn) => sum + Math.cos(turn), 0), sine = away.reduce((sum, turn) => sum + Math.sin(turn), 0);
        steady &&= Math.hypot(cosine, sine) > 0.8 * dabs.length;
        off.push(Math.abs(Math.atan2(sine, cosine)));
      }
      if (tip.wander > 0) {
        if (steady) still.push(id);
      } else if (steady) {
        compared += 1;
        if (Math.max(...off) > 0.1) strays.push(`${id} ${off.map((turn) => Math.round((turn * 180) / Math.PI)).join("/")}도`);
      } else spread.push(id);
    }
    expect(compared).toBeGreaterThan(200);
    expect(strays).toEqual([]);
    // 가위표는 두 쪽을 보는 도장을 한 자리에 찍는다.
    expect(spread).toEqual(["web-cross-hatch-pen"]);
    // 떼 지어 도는 점과 구름은 도장이 아니라 도장들의 자리가 돈다.
    expect(still).toEqual(["web-multi-agent", "web-soft-cloud"]);
  });

  describe.each([undefined, 0, 0.5, 1])("도장 엔진의 브러시(경도 %s)", (hardness) => {
    function stampBrushes(isTextured: boolean) {
      return made.flatMap(({ id, brush }) => {
        const kind = resolveStudioStampBrushKind(brush.brushId);
        if (!kind || isStudioStampOssTexturedTipKind(kind) !== isTextured) return [];
        return [{ id, brush: hardness === undefined ? brush : { ...brush, stampTuning: { flow: 1, hardness, minSize: 0 } } }];
      });
    }

    it("무늬 없는 도장은 엔진이 캔버스에 그리는 모양 그대로다", () => {
      const measured = stampBrushes(false).map(({ id, brush }) => {
        const { at, turn } = stampedBy(brush), { cells, angle } = tipOf(brush);
        return { id, turned: Math.abs(angle - turn), difference: differenceOf(cells, at) };
      });
      expect(measured.length).toBeGreaterThan(5);
      expect(measured.filter(({ turned, difference }) => turned > 1e-9 || difference > 0.03)).toEqual([]);
    });

    it("무늬 있는 도장은 엔진이 굽는 무늬만큼 성글고 진하다", () => {
      const measured = stampBrushes(true).map(({ id, brush }) => ({ id, stray: strayFrom(tipOf(brush).cells, bakedBy(brush)) }));
      expect(measured.length).toBeGreaterThan(10);
      expect(measured.filter(({ stray }) => stray > 0.06)).toEqual([]);
    });
  });
});

describe("제 촉이 있는 브러시", () => {
  it.each<[string, string, number]>([
    ["납작하고 고정된 그림 촉", "material-bamboo-joint", 0.06], ["세워서 획을 따르는 그림 촉", "material-split-reed", 0.06],
    ["촉을 두 겹 찍는 브러시", "brick-mortar-pattern", 0.1], ["작고 또렷한 둥근 촉을 덧찍는 브러시", "foliage-broad-canopy", 0.03],
    ["둘째 촉으로 결을 내는 브러시", "watercolor", 0.06],
    ["가는 가닥 다섯 줄로 갈라지는 마른 붓", "directional-flat", 0.1], ["가닥마다 세 겹을 찍는 갈퀴", "dry-rake", 0.1],
    ["부드러운 가장자리를 옅게 찍는 에어브러시", "airbrush", 0.2], ["획을 가로질러 눕는 키트의 붓", "web-calligraphy-ribbon", 0.06],
    ["엇갈린 도장 두 개로 가위표를 그리는 키트의 붓", "web-cross-hatch-pen", 0.06],
    ["나란한 털 다섯 가닥의 키트의 붓", "web-fur-strand", 0.06], ["점을 흩뿌리는 키트의 붓", "web-scatter-stamp", 0.06],
    ["옅은 빛무리에 심을 겹치는 키트의 붓", "web-neon-tube", 0.2],
  ])("%s(%s)의 붓끝은 그리기 엔진이 톡 찍은 자국 그대로다", async (_name, id, most) => {
    const brush = await picked(id), { cells, angle } = tipOf(brush);
    expect(differenceOf(cells, drawnBy(tapOf(brush), angle))).toBeLessThan(most);
  });
});

/** 질감 그림을 입힌 설정. */
const WOVEN: StudioBrushDynamicsSettings = {
  grain: { amount: 0.8, scale: 6, space: "canvas-fixed", tile: { kind: "builtin", id: "pattern:canvas-weave" } },
};
const STAR = { shape: "star", softness: 0.2 } as const;
const STAR_PICTURE = encodeStudioBrushTipAlphaMapBase64(
  Uint8Array.from(buildStudioBrushTipAlphaMap({ ...STAR, alphaMapSize: 64 }).alphas, (value) => Math.round(value * 255)),
);

describe("작가가 설정을 고친 브러시", () => {
  it.each<[string, string, StudioBrushDynamicsSettings, number]>([
    ["누를수록 납작해지는 에어브러시", "airbrush", { roundness: { base: 1, mappings: [{ source: "pressure", from: 1, to: 0.25 }] } }, 0.1],
    // 질감 그림을 입으면 엔진이 부드러운 촉을 적힌 대로 찍는다.
    ["질감 그림을 입힌 에어브러시", "airbrush", WOVEN, 0.1],
    // 둥근 촉은 덧찍을 때도 적힌 무르기를 쓰지 않고 또렷한 타원으로 찍는다.
    ["무르다고 적힌 둥근 촉을 덧찍는 도장", "airbrush", {
      grain: { amount: 0 }, tipLayers: [{ tip: { shape: "round", softness: 0.9 }, scale: 0.8, offsetX: 0.9 }],
    }, 0.1],
    ["좌우로 뒤집은 잎", "leaf-cluster", { tipFlipX: 1 }, 0.06], ["위아래로 뒤집은 잎", "leaf-cluster", { tipFlipY: 1 }, 0.06],
  ])("%s(%s)의 붓끝도 그리기 엔진이 톡 찍은 자국 그대로다", async (_name, id, extra, most) => {
    const brush = await picked(id), edited = withTip(brush, brush.brushDynamics.tip, extra), { cells, angle } = tipOf(edited);
    expect(differenceOf(cells, drawnBy(tapOf(edited), angle))).toBeLessThan(most);
  });
});

describe.each(STUDIO_DRY_MEDIA_CORE_IDS)("가는 가닥 다섯 줄로 그리는 마른 재료(%s)", (id) => {
  it.each([undefined, 0.1, 0.9])("가닥의 자리와 결이 엔진이 톡 찍은 자국 그대로다(무르기 %s)", async (softness) => {
    const brush = await picked(id), edited = softness === undefined ? brush : withTip(brush, { ...brush.brushDynamics.tip, softness });
    const { cells, follows, angle } = tipOf(edited), marks = tapOf(edited), most = Math.max(...marks.map(({ alpha }) => alpha));
    expect({ follows, angle }).toEqual({ follows: true, angle: 0 });
    // 엔진은 가닥마다 종이에 긁힌 자리를 셈해 통째로 옅게 하기도 한다. 그 우연은 붓끝에 넣지 않는다.
    expect(grainDifferenceOf(cells, drawnBy(marks.map((mark) => ({ ...mark, alpha: most })), angle))).toBeLessThan(0.07);
  });

  it("작가가 촉의 모양을 바꾸거나 촉에 그림을 넣으면 그 촉을 쓴다", async () => {
    const brush = await picked(id), edited = withTip(brush, STAR), { cells, angle } = tipOf(edited);
    // 이때부터는 엔진도 이 재료의 결 대신 바꾼 촉을 가닥마다 찍는다.
    expect(differenceOf(cells, drawnBy(tapOf(edited), angle))).toBeLessThan(0.1);
    // 적힌 모양은 그대로 두고 그림만 넣으면 엔진은 아직 제 결로 그리지만, 작가가 고른 것은 그림이다.
    const drawn = withTip(brush, { ...brush.brushDynamics.tip, alphaMapBase64: STAR_PICTURE, alphaMapSize: 64 });
    expect(drawn.brushDynamics.tip.alphaMapBase64).toBe(STAR_PICTURE);
    expect(apart(tipOf(drawn).cells, cells)).toBeLessThan(0.1);
  });

  it("엔진이 결을 찍기 전에 저장한 것은 지금도 리본으로 그려지므로, 비슷한 모양이라고 알리고 종이를 타지 않는다", async () => {
    const brush = await picked(id), stroke = await straightStroke(id), { dryMediaKernelProgram: _pin, ...before } = brush.brushDynamics;
    const old = stored("예전 붓", { ...brush, brushDynamics: before }), { brushDynamics } = old;
    const drawn = studioCommittedMarks({ ...stroke, brushDynamics });
    const onPaper = studioCommittedMarks({ ...stroke, brushDynamics, paperModel: STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V3 });
    expect(drawn[0]!.ribbon).toBeDefined();
    // 종이는 리본의 윤곽만 조금 흔들고 안쪽을 비우지는 않는다.
    expect(onPaper.map(({ alpha, texture }) => [alpha, texture])).toEqual(drawn.map(({ alpha, texture }) => [alpha, texture]));
    expect(tipOf(old)).toMatchObject({ lookalike: true, onPaper: false });

    // 촉에 그림을 넣어도 엔진은 리본으로 그리지만, 붓끝은 작가가 고른 그 그림이다. 비슷한 모양이라고 하지 않는다.
    const pictured = withTip(old, { ...before.tip, alphaMapBase64: STAR_PICTURE, alphaMapSize: 64 });
    expect(studioCommittedMarks({ ...stroke, brushDynamics: pictured.brushDynamics })[0]!.ribbon).toBeDefined();
    expect(tipOf(pictured)).toMatchObject({ lookalike: false, onPaper: false });
    expect(tipOf(pictured).cells).not.toEqual(tipOf(old).cells);

    // 질감 그림을 고르면 엔진이 다시 촉을 찍는다.
    const woven = withTip(old, before.tip, WOVEN);
    expect(studioCommittedMarks({ ...stroke, brushDynamics: woven.brushDynamics })[0]!.ribbon).toBeUndefined();
    expect(tipOf(woven)).toMatchObject({ lookalike: false, onPaper: false });
  });

  it("질감 그림을 고르면 엔진이 종이를 보지 않으므로 붓끝도 종이를 타지 않는다", async () => {
    const brush = await picked(id), stroke = await straightStroke(id), woven = withTip(brush, brush.brushDynamics.tip, WOVEN);
    const inks = [undefined, STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V3].map((paperModel) => (
      studioCommittedMarks({ ...stroke, brushDynamics: woven.brushDynamics, paperModel })
        .map(({ alpha, texture }) => [alpha, texture!.alphaMap.alphas.reduce((sum, value) => sum + value, 0)])
    ));
    expect(inks[1]).toEqual(inks[0]);
    expect([tipOf(brush).onPaper, tipOf(woven).onPaper]).toEqual([true, false]);
  });
});

describe("붓끝을 그대로 가져올 수 없는 브러시가 빌리는 모양", () => {
  it("캘리그래피 펜은 작가가 맞춘 촉의 각도와 납작한 정도를 따른다", async () => {
    const tip = tipOf({ ...await picked("calligraphy"), tipAngle: 20, tipRoundness: 0.5 });
    expect(tip).toMatchObject({ lookalike: true, follows: false });
    expect(tip.angle).toBeCloseTo((20 * Math.PI) / 180, 6);
    expect(differenceOf(tip.cells, (x, y) => Number(Math.hypot(x, y / 0.5) <= 1))).toBeLessThan(0.12);
  });

  it.each(["web-zigzag-edge", "web-spiro-orbit", "web-radial-burst"])("가는 동안에만 모양이 생기는 키트의 붓(%s)은 어느 쪽으로도 같은 둥근 모양을 빌린다", async (id) => {
    const { cells, lookalike, wander } = tipOf(await picked(id));
    expect({ lookalike, wander }).toEqual({ lookalike: true, wander: 0 });
    expect(apart(cells.map((_, at) => cells[(at % SIDE) * SIDE + Math.floor(at / SIDE)]!), cells)).toBeLessThan(0.02);
    expect(cells.reduce((sum, value) => sum + value, 0) / 255 / (Math.PI * RADIUS ** 2)).toBeGreaterThan(0.4);
  });
});

function sampleOf(side: number, isInked: (column: number, row: number) => boolean): SampleInfo {
  const alpha = Uint8Array.from({ length: side * side }, (_, at) => (isInked(at % side, Math.floor(at / side)) ? 255 : 0));
  return { id: "tip", bounds: { x: 0, y: 0, w: side, h: side }, alpha };
}

/** 왼쪽 위에서 아래로 내려와 오른쪽으로 꺾인 그림(ㄴ). 뒤집히거나 돌면 바로 드러난다. */
const CORNER = sampleOf(64, (column, row) => Math.min(column, row) >= 10 && Math.max(column, row) < 54 && (column < 22 || row >= 42));

/** 왼쪽 위, 왼쪽 아래, 오른쪽 아래, 오른쪽 위, 가운데의 진하기. ㄴ 자는 앞의 셋이 차 있고 뒤의 둘이 비어 있다. */
function cornersOf({ cells }: BrushRetouchTip): number[] {
  const at = (x: number, y: number) => cells[Math.round(MIDDLE + y * RADIUS) * SIDE + Math.round(MIDDLE + x * RADIUS)]!;
  return [at(-0.55, -0.55), at(-0.55, 0.55), at(0.55, 0.55), at(0.55, -0.55), at(0, 0)];
}

/** '내 브러시'로 저장한 뒤 저장소에서 다시 읽은 브러시. */
function stored(name: string, brush: StudioBrushSnapshot): StudioBrushSnapshot {
  const saved = normalizeStoredBrush(JSON.parse(JSON.stringify(createBrush(name, brush))));
  if (!saved) throw new Error(`저장한 브러시를 읽지 못했다: ${name}`);
  return saved;
}

/** 포토샵 브러시 파일을 가져와 '내 브러시'로 저장하고 손에 쥔 브러시. */
function imported(sample: SampleInfo, extra: Partial<Brush> = {}): StudioBrushSnapshot {
  const { brushes } = convertStudioAbrDocument({
    brushes: [{
      name: "가져온 붓", spacing: 0.25, noise: false, wetEdges: false, useBrushSize: true,
      shape: {
        type: "sampled", name: "tip", sampledData: "tip", size: 60, angle: 0, roundness: 1,
        spacingOn: true, spacing: 0.25, flipX: false, flipY: false,
      },
      ...extra,
    }],
    samples: [sample], patterns: [],
  });
  return stored("가져온 붓", brushes[0]!.snapshot);
}

describe("가져온 브러시와 저장한 브러시", () => {
  it.each<[string, Partial<Brush>, string, Partial<BrushRetouchTip>]>([
    ["도장으로 그리는", {}, "ink-particle", { follows: false }],
    ["유화 엔진으로 그리는", { toolOptions: { type: "mixer brush" } as Brush["toolOptions"] }, "oil", { follows: false }],
    // 키트는 이 촉을 네 크기로 겹쳐 잔상을 흉내 내지만, 파일의 그림은 뭉개지 않는다. 도는 방식은 키트를 따른다.
    ["잔상을 남기며 그리는", { toolOptions: { type: "smudge brush" } as Brush["toolOptions"] }, "web-smudge-trail", { follows: true }],
  ])("%s 브러시도 파일에 있던 촉 그림을 쓴다", (_name, extra, engine, turning) => {
    const brush = imported(CORNER, extra), tip = tipOf(brush);
    expect(brush.brushId).toBe(engine);
    expect(tip).toMatchObject({ lookalike: false, angle: 0, wander: 0, ...turning });
    expect(cornersOf(tip)).toEqual([255, 255, 255, 0, 0]);
  });

  it.each([[{ flipX: 1 }, [0, 255, 255, 255, 0]], [{ flipY: 1 }, [255, 255, 0, 255, 0]], [{ flipX: 1, flipY: 1 }, [255, 0, 255, 255, 0]]])(
    "촉을 늘 뒤집어 찍는 브러시(%o)는 붓끝도 뒤집혀 있다", (flips, corners) => {
      const brush = imported(CORNER), brushDynamics = updateStudioBrushDynamicsScatterCount(brush.brushDynamics, flips);
      expect(cornersOf(tipOf({ ...brush, brushDynamics }))).toEqual(corners);
    },
  );

  it("한 칸 걸러 줄을 그은 256칸 그림도 굵은 얼룩으로 뭉치지 않는다", () => {
    const { cells } = tipOf(imported(sampleOf(256, (column) => column % 2 === 0)));
    const blocks = Array.from({ length: 64 }, (_, block) => {
      const left = 32 + (block % 8) * 8, top = 32 + Math.floor(block / 8) * 8;
      let sum = 0;
      for (let at = 0; at < 64; at += 1) sum += cells[(top + Math.floor(at / 8)) * SIDE + left + (at % 8)]!;
      return sum / 64;
    });
    expect(Math.min(...blocks) / Math.max(...blocks)).toBeGreaterThan(0.95);
  });

  it("작은 점 하나만 찍힌 그림도 아무것도 찍지 않는 붓끝이 되지 않는다", () => {
    const peaks = [[53, 108], [106, 205], [62, 81], [115, 178], [200, 40], [128, 128]].map(([left, top]) => (
      fitOf(tipOf(imported(sampleOf(256, (column, row) => column === left && row === top))).cells).peak
    ));
    expect(peaks).toEqual([255, 255, 255, 255, 255, 255]);
  });

  it("작가가 저장한 내장 브러시는 고를 때와 같은 붓끝이다", async () => {
    const chalk = await picked("chalk");
    expect(tipOf(stored("내 분필", chalk))).toEqual(tipOf(chalk));
  });
});

const NOTHING = encodeStudioBrushTipAlphaMapBase64(new Uint8Array(64 * 64));
const BLANK = { shape: "round", softness: 0, alphaMapBase64: NOTHING, alphaMapSize: 64 } as const;

describe("보이는 것이 없는 브러시", () => {
  it.each<[string, string, StudioBrushDynamicsSettings]>([
    ["촉 그림이 빈 펜", "pen", { tip: BLANK }], ["촉 그림이 빈 도장", "airbrush", { tip: BLANK }],
    ["둘째 촉이 첫째 촉을 다 지우는 도장", "airbrush", { dualBrush: { enabled: true, tip: BLANK, blendMode: "multiply" } }],
  ])("%s(%s)은 던지지 않고 null 을 돌려준다", async (_name, id, { tip, ...extra }) => {
    const brush = await picked(id);
    expect(retouchTipOfBrush(withTip(brush, tip ?? brush.brushDynamics.tip, extra))).toBeNull();
  });
});

describe("붓끝이 도는 방식", () => {
  it.each<[string, string, Partial<BrushRetouchTip>]>([
    ["획을 따르며 더 기운", "rope-twist-stamp", { follows: true, angle: Math.PI / 2, wander: 0 }],
    ["도장마다 아무렇게나 도는", "spray", { follows: false, angle: 0, wander: Math.PI }],
    ["손이 떨리듯 조금만 흔들리는", "wide-rake", { follows: true, wander: 0 }],
    ["펜의 기울기로만 도는", "calligraphy-tilt-nib", { follows: false, wander: 0 }],
    ["키트가 획을 가로질러 눕히는", "web-calligraphy-ribbon", { follows: true, angle: Math.PI / 2, wander: 0 }],
    ["키트가 늘 비스듬히 두는", "web-hatch-color", { follows: false, angle: Math.PI / 4, wander: 0 }],
    ["적힌 각도를 키트가 쓰지 않는", "web-gravity-drip", { follows: false, angle: 0, wander: 0 }],
    ["획을 따른다고 적혀 있어도 키트가 바로 세우는", "web-lazy-ink", { follows: false, angle: 0, wander: 0 }],
    ["키트가 도장들을 펜 둘레에 흩뿌리는", "web-soft-cloud", { follows: false, angle: 0, wander: Math.PI }],
  ])("%s 브러시(%s)", async (_name, id, turning) => {
    expect(tipOf(await picked(id))).toMatchObject(turning);
  });

  it("그림 촉을 넣은 키트의 붓은 키트가 그림을 아무렇게나 돌려 놓을 때만 도장마다 돈다", async () => {
    const wrong: string[] = [];
    for (const id of STUDIO_WEB_DRAWING_KIT_OWNED_BRUSH_IDS) {
      const brush = await picked(id), pictured = withTip(brush, { ...brush.brushDynamics.tip, alphaMapBase64: STAR_PICTURE, alphaMapSize: 64 });
      const { dabs } = planOf(await studioCatalogStroke(id, { points: studioStraightPoints(40, 40, 90, 3), strokeWidth: brush.strokeWidth, pressure: 1 }));
      const [across, down] = [Math.cos, Math.sin].map((part) => dabs.reduce((sum, { angle }) => sum + part((angle * Math.PI) / 180), 0) / dabs.length);
      if ((Math.hypot(across!, down!) < 0.5) !== (tipOf(pictured).wander > 0)) wrong.push(id);
    }
    expect(wrong).toEqual([]);
  });
});

describe("한 번만 굽는 붓끝", () => {
  it("같은 브러시를 다시 물으면 굽지 않고 같은 것을 돌려준다. 붓끝이 없던 브러시도 그렇다", async () => {
    for (const brush of [await picked("chalk"), withTip(DEFAULT_STUDIO_BRUSH_SNAPSHOT, BLANK)]) {
      let looked = 0;
      const watched = new Proxy(brush, {
        get(target, key, receiver) {
          looked += 1;
          return Reflect.get(target, key, receiver) as unknown;
        },
      });
      const first = retouchTipOfBrush(watched), once = looked;
      expect(once).toBeGreaterThan(0);
      expect(retouchTipOfBrush(watched)).toBe(first);
      expect(looked).toBe(once);
    }
  });
});
