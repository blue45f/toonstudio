/**
 * 카탈로그 브러시로 그은 획과 그 자국을 만드는 시험 도우미.
 *
 * 편집기에서 브러시를 고르고 긋는 것과 같은 길을 지난다: 카탈로그 → 정규화한 설정 → 문서의 획 → 떼고 난 뒤의 자국.
 */
import { normalizeStudioBrushDynamicsSettings, type StudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { planStudioDynamicBrushCoverageAndLegacyMarks } from "../studio-dynamic-brush-coverage-renderer";
import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";

import type { DrawEl } from "../studio-element-model";

export interface StudioCatalogStrokeInput {
  readonly id?: string;
  /** 문서 좌표의 점들(x, y가 번갈아 온다). */
  readonly points: readonly number[];
  readonly strokeWidth?: number;
  readonly opacity?: number;
  readonly stroke?: string;
  readonly pressure?: number;
  /** 카탈로그 설정에 덮어쓸 질감. */
  readonly grain?: StudioBrushDynamicsSettings["grain"];
  /** 카탈로그 설정에 덮어쓸 나머지. */
  readonly dynamics?: Partial<StudioBrushDynamicsSettings>;
}

export async function studioCatalogStroke(brush: string, input: StudioCatalogStrokeInput): Promise<DrawEl> {
  const picked = await materializeStudioBrushCatalogSelection(brush);
  if (!picked?.brushDynamics) throw new Error(`카탈로그에 없는 브러시: ${brush}`);
  const sampleCount = input.points.length / 2;
  const channel = (value: number) => new Array<number>(sampleCount).fill(value);
  return {
    id: input.id ?? "catalog-stroke", type: "draw", kind: "freehand", mode: "pen", points: [...input.points],
    stroke: input.stroke ?? "#22334a", strokeWidth: input.strokeWidth ?? 16, opacity: input.opacity ?? 0.9,
    brush: picked.runtimeBrushId, brushCatalogId: picked.catalogId, sampleSpacing: 1, paintModel: "bounded-flow-v2",
    pressures: channel(input.pressure ?? 0.7), tangentialPressures: channel(0), speeds: channel(0),
    tiltXs: channel(0), tiltYs: channel(0), twists: channel(0),
    brushDynamics: normalizeStudioBrushDynamicsSettings({
      ...picked.brushDynamics, ...input.dynamics, grain: { ...picked.brushDynamics.grain, ...input.grain },
    }),
  };
}

/** 가로로 곧게 그은 점들. */
export function studioStraightPoints(x: number, y: number, length: number, step = 8): number[] {
  return Array.from({ length: Math.round(length / step) + 1 }, (_, index) => [x + index * step, y]).flat();
}

/** 떼고 난 뒤 문서에 그리는 자국. `StudioDrawNode`와 같은 두 단계다. */
export function studioCommittedMarks(element: DrawEl) {
  const result = planStudioDynamicBrushRender(element, element.brush!, false);
  if (result.status !== "ready") throw new Error(`획 계획이 거절됐다: ${result.reason}`);
  const { dabVariations, dynamics, materialIdentity, seed, renderBudget, markBudget, paper } = result.plan;
  const { coveragePlan } = planStudioDynamicBrushCoverageAndLegacyMarks({
    dabVariations, dynamics, materialIdentity, dynamicSeed: seed, stroke: element.stroke, stampGrid: renderBudget.stampGrid, markBudget,
    ...(paper ? { paper } : {}),
  });
  if (!coveragePlan.ok) throw new Error(`자국 계획이 거절됐다: ${coveragePlan.reason}`);
  return coveragePlan.marks;
}
