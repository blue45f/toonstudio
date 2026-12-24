import { beforeAll, describe, expect, it } from "vitest";

import { studioCatalogStroke } from "../__fixtures__/studio-catalog-stroke.test-support";
import { STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS, STUDIO_PAINT_BRUSH_CATALOG_ITEMS } from "../brush/studio-brush-catalog";
import {
  updateStudioBrushDynamicsJitter, updateStudioBrushDynamicsMapping, updateStudioBrushDynamicsPropertyBase, updateStudioBrushDynamicsScatterCount,
} from "../brush/studio-brush-dynamics-editor";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioBrushSnapshot } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import { resolveStudioDynamicBrushMaterialIdentity } from "../brush/studio-dry-media-dynamic-bridge";
import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";
import { dodgeBurnStroke } from "./dodge-burn";
import { retouchTipOfBrush } from "./retouch-tip-brush";
import { retouchDabsOf } from "./retouch-tip-dabs";
import { placeRetouchTip } from "./retouch-tip-place";
import { smudgeStroke } from "./smudge";
import { studioWebDrawingKitOwnsStrokeGeometry } from "./web-drawing-stroke-bridge";

import type { NormalizedStudioBrushDynamicsSettings as Settings } from "../brush/studio-brush-dynamics";
import type { RetouchTip } from "./retouch-tip";

const IDS = [...new Set([...STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS, ...STUDIO_PAINT_BRUSH_CATALOG_ITEMS].map(({ id }) => id))];

/** 목록에서 고른 브러시. 도장을 하나씩 놓지 않는 브러시와 고를 수 없는 줄은 null. */
async function pick(id: string): Promise<StudioBrushSnapshot | null> {
  const selection = await materializeStudioBrushCatalogSelection(id);
  if (!selection?.brushDynamics) return null;
  const { runtimeBrushId: brushId, defaultWidth: strokeWidth, defaultOpacity: brushOpacity } = selection;
  return studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, { brushId, strokeWidth, brushOpacity, color: "#16100c" });
}

/** 끝까지 눌러 heading(도) 쪽으로 곧게 그은 획에서 엔진이 가운데에 놓는 도장. 도장마다 흔들리는 몫은 뺀다. */
async function drawnDab(id: string, settings: Settings, heading = 0) {
  const still = <Property extends object>(property: Property) => ({ ...property, jitter: null }), { angle, roundness, opacity, flow } = settings;
  const dynamics = { ...settings, angle: still(angle), roundness: still(roundness), opacity: still(opacity), flow: still(flow) };
  const along = (heading * Math.PI) / 180, steps = Array.from({ length: 101 }, (_, step) => step * 8);
  const points = steps.flatMap((far) => [900 + far * Math.cos(along), 900 + far * Math.sin(along)]);
  const element = await studioCatalogStroke(id, { points, strokeWidth: 40, pressure: 1, dynamics });
  const stroke = planStudioDynamicBrushRender(element, element.brush!, false);
  if (stroke.status !== "ready") throw new Error(`획 계획이 거절됐다: ${id}`);
  const [laid] = stroke.plan.dabVariations, dabs = "segments" in laid! ? laid.segments.flat() : laid!;
  return dabs[Math.floor(dabs.length / 2)]!;
}

/** 두 각도(도)가 벌어진 만큼. 한 바퀴를 돈 것은 같은 쪽이다. */
function apart(one: number, other: number): number {
  return Math.abs(((((one - other) % 360) + 540) % 360) - 180);
}

describe("끝까지 누른 펜에 엔진이 놓는 도장", () => {
  it("모든 내장 브러시의 도장이 획에 놓이는 도장만큼 진하고 납작하다", async () => {
    const wrong: unknown[] = [];
    let compared = 0;
    for (const id of IDS) {
      const brush = await pick(id);
      if (!brush || studioWebDrawingKitOwnsStrokeGeometry(brush.brushId)) continue;
      const { dabs } = retouchDabsOf(brush), [own] = dabs, drawn = await drawnDab(id, brush.brushDynamics);
      // 마른 재료의 가닥은 흐름과 납작함을 가닥마다 따로 받는다. 그 결은 붓끝의 시험에서 본다.
      const keys = dabs.length > 1 ? ["opacity"] as const : ["opacity", "flow", "roundness"] as const;
      const off = keys.filter((key) => Math.abs(own![key] - drawn[key]) > 1e-6);
      if (off.length > 0) wrong.push({ id, ...Object.fromEntries(off.map((key) => [key, [own![key], drawn[key]]])) });
      compared += 1;
    }
    expect(compared).toBeGreaterThan(230);
    expect(wrong).toEqual([]);
  }, 60_000);

  describe("작가가 고친 브러시", () => {
    let marker: StudioBrushSnapshot;

    beforeAll(async () => {
      marker = (await pick("clean-flat-marker"))!;
    });

    it.each<[string, (settings: Settings) => Settings]>([
      ["획 방향을 -90도부터 재는", (settings) => updateStudioBrushDynamicsMapping(settings, "angle", "direction", { from: -90, to: 270 })],
      ["획 방향을 90도부터 재는", (settings) => updateStudioBrushDynamicsMapping(settings, "angle", "direction", { from: 90, to: 450 })],
      ["누를수록 기우는", (settings) => updateStudioBrushDynamicsMapping(settings, "angle", "pressure", { mode: "add", from: -20, to: 20 })],
      ["누를수록 둥글어지는", (settings) => (
        updateStudioBrushDynamicsMapping(updateStudioBrushDynamicsPropertyBase(settings, "roundness", 0.3), "roundness", "pressure", { from: 0.3, to: 1.7 })
      )],
      ["누를수록 옅어지는", (settings) => updateStudioBrushDynamicsMapping(settings, "opacity", "pressure", { from: 1, to: 0.4 })],
    ])("%s 촉은 그릴 때와 같은 쪽을 보고 같은 만큼 진하고 납작하다", async (_name, edit) => {
      const brushDynamics = edit(marker.brushDynamics), { dabs: [own], degrees, follows } = retouchDabsOf({ ...marker, brushDynamics });
      for (const heading of [0, 90, 200]) {
        const { angle, opacity, flow, roundness } = await drawnDab("clean-flat-marker", brushDynamics, heading);
        expect(apart(angle, degrees + (follows ? heading : 0))).toBeLessThan(1e-6);
        for (const [mine, drawn] of [[own!.opacity, opacity], [own!.flow, flow], [own!.roundness, roundness]] as const) expect(mine).toBeCloseTo(drawn, 6);
      }
    });

    // 붓끝은 획을 온전히 따르거나 서 있을 뿐이다.
    it.each<[string, Parameters<typeof updateStudioBrushDynamicsMapping>[3]]>([
      ["반만 따라 도는", { amount: 0.5 }], ["거꾸로 도는", { invert: true }], ["따르는 정도가 0인", { amount: 0 }],
    ])("획을 %s 촉은 오른쪽으로 그을 때의 각도로 서 있다", async (_name, mapping) => {
      const brushDynamics = updateStudioBrushDynamicsMapping(marker.brushDynamics, "angle", "direction", mapping);
      const { degrees, follows } = retouchDabsOf({ ...marker, brushDynamics }), { angle } = await drawnDab("clean-flat-marker", brushDynamics);
      expect(follows).toBe(false);
      expect(apart(angle, degrees)).toBeLessThan(1e-6);
    });

    it.each([[{ flipX: 1 }, true, false], [{ flipY: 1 }, false, true], [{ flipX: 1, flipY: 1 }, true, true], [{ flipX: 0.3, flipY: 0.7 }, false, true]])(
      "촉을 뒤집을 확률이 %o 이면 더 잦은 쪽으로 뒤집혀 있다", (flips, flipX, flipY) => {
        const { dabs: [own] } = retouchDabsOf({ ...marker, brushDynamics: updateStudioBrushDynamicsScatterCount(marker.brushDynamics, flips) });
        expect([Boolean(own!.flipX), Boolean(own!.flipY)]).toEqual([flipX, flipY]);
      },
    );

    it("각도를 크게 흔들어야 도장마다 돈다", () => {
      const turned = [40, 60, 180].map((amount) => (
        retouchDabsOf({ ...marker, brushDynamics: updateStudioBrushDynamicsJitter(marker.brushDynamics, "angle", amount, "add") }).wanderDegrees
      ));
      expect(turned).toEqual([0, 60, 180]);
    });
  });
});

/** 그림의 크기와 붓의 반지름, 그림을 왼쪽에서 오른쪽으로 가로지르는 획. */
const W = 420, H = 160, RADIUS = 40, ACROSS = Array.from({ length: 101 }, (_, step) => ({ x: 60 + step * 3, y: H / 2 }));

/** 종이의 결을 뺀 붓끝. */
function tipOf(brush: StudioBrushSnapshot): RetouchTip {
  return placeRetouchTip({ ...retouchTipOfBrush(brush)!, onPaper: false }, brush, { width: W }, W, H);
}

function pictureOf(inkAt: (x: number) => number): Uint8ClampedArray {
  return Uint8ClampedArray.from({ length: W * H * 4 }, (_, at) => (at % 4 === 3 ? 255 : inkAt((at >> 2) % W)));
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 회색 그림을 가로질러 태웠을 때 줄마다 어두워진 만큼(0~255). 붓끝을 주지 않으면 둥근 붓이다. */
function burned(tip?: RetouchTip): number[] {
  const picture = pictureOf(() => 190);
  dodgeBurnStroke(picture, W, H, ACROSS, { radiusPx: RADIUS, hardness: 0.5, exposure: 60, mode: "burn", range: "midtones", sponge: "saturate", tip });
  return Array.from({ length: H }, (_, y) => mean(Array.from({ length: 140 }, (__, x) => 190 - picture[(y * W + 140 + x) * 4]!)));
}

/** 왼쪽의 어두운 색이 흰 바탕으로 끌려간 길이(px). */
function dragged(tip: RetouchTip): number {
  const picture = pictureOf((x) => (x < 150 ? 40 : 255));
  smudgeStroke(picture, W, H, ACROSS, RADIUS, 0.8, { tip });
  return picture.reduce((sum, value, at) => (at % 4 === 0 && (at >> 2) % W >= 155 ? sum + (255 - value) / 215 : sum), 0) / (2 * RADIUS);
}

describe("도장들을 모은 붓끝으로 태우고 문지르기", () => {
  // 이 붓들은 표본마다 점을 새로 뿌린다. 한 번 뿌린 점 몇 개로는 거의 듣지 않는다.
  it.each<[string, number, number]>([
    ["web-multi-agent", 0.6, 40], ["web-rough-ink", 1.05, 95], ["web-soft-cloud", 0.2, 7], ["web-scatter-stamp", 0.7, 50], ["web-fur-strand", 0.3, 40],
    ["web-radial-burst", 0.6, 35], ["web-spiro-orbit", 0.6, 35],
  ])("%s 의 붓끝은 둥근 붓의 %s배 넘게 태우고 %spx 넘게 끌고 간다", async (id, share, far) => {
    const tip = tipOf((await pick(id))!), inner = (rows: readonly number[]) => mean(rows.slice(H / 2 - 24, H / 2 + 24));
    expect(inner(burned(tip)) / inner(burned())).toBeGreaterThan(share);
    expect(dragged(tip)).toBeGreaterThan(far);
  });

  it("마른 붓이 지나간 띠의 안쪽에는 빈 줄이 남지 않는다", async () => {
    const faintest: { readonly id: string; readonly share: number }[] = [];
    for (const id of IDS) {
      const brush = await pick(id);
      if (!brush || !resolveStudioDynamicBrushMaterialIdentity(brush.brushId, id)?.dryMediaPresetId || retouchTipOfBrush(brush)?.lookalike) continue;
      const rows = burned(tipOf(brush)), darkest = Math.max(...rows), seen = rows.flatMap((ink, y) => (ink > darkest / 10 ? [y] : []));
      const [first, last] = [seen[0]!, seen.at(-1)!], edge = Math.round((last - first) * 0.12);
      faintest.push({ id, share: Math.min(...rows.slice(first + edge, last - edge + 1)) / darkest });
    }
    expect(faintest.length).toBeGreaterThan(40);
    expect(faintest.filter(({ share }) => share < 0.1)).toEqual([]);
  }, 60_000);
});
