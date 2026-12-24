/**
 * 자동 채색 층 분리 계획 — 선·밑색·명암 층 쌓기 순서와 편집 가능 여부.
 *
 * 보장 판정은 기존 모델(ai/colorize-layer-guarantee)이 맡는다. 서버 채색은
 * 한 장으로 합쳐져 층 분리 없음으로 정직하게 표시하고, 기기 채색에서
 * 실제로 분리된 층만 편집 가능한 층으로 쌓는다.
 */
import {
  buildColorizeLayerGuarantee,
  type ColorizeLayerGuarantee,
  type ColorizeLayerKind,
  type ColorizeLayerSource,
} from "../ai/colorize-layer-guarantee";

export interface AutoColorLayerRow {
  readonly kind: ColorizeLayerKind;
  readonly labelKo: string;
  /** 아래에서 위 순서. 클수록 위에 쌓인다. */
  readonly stackOrder: number;
  readonly blendMode: "normal" | "multiply" | "overlay";
  readonly editable: boolean;
  readonly noteKo: string;
}

export interface AutoColorLayerPlan {
  readonly guarantee: ColorizeLayerGuarantee;
  /** 아래 층부터 위 층 순서. */
  readonly layers: readonly AutoColorLayerRow[];
  readonly summaryKo: string;
}

const STACK: readonly {
  readonly kind: ColorizeLayerKind;
  readonly blendMode: AutoColorLayerRow["blendMode"];
}[] = Object.freeze([
  { kind: "flat-color", blendMode: "normal" },
  { kind: "shading", blendMode: "multiply" },
  { kind: "highlight", blendMode: "overlay" },
  { kind: "line", blendMode: "multiply" },
]);

export function buildAutoColorLayerPlan(input: {
  readonly source: ColorizeLayerSource;
  readonly separatedKinds?: readonly ColorizeLayerKind[];
}): AutoColorLayerPlan {
  const guarantee = buildColorizeLayerGuarantee(input);
  const rowByKind = new Map(guarantee.rows.map((row) => [row.kind, row]));
  const layers = STACK.map((entry, index): AutoColorLayerRow => {
    const row = rowByKind.get(entry.kind)!;
    return Object.freeze({
      kind: entry.kind,
      labelKo: row.labelKo,
      stackOrder: index,
      blendMode: entry.blendMode,
      editable: row.state === "separated",
      noteKo: row.noteKo,
    });
  });
  return Object.freeze({
    guarantee,
    layers: Object.freeze(layers),
    summaryKo: guarantee.level === "flat"
      ? "층 분리 없음 · 한 장으로 합쳐진 결과예요. 밑색·명암을 따로 고치려면 자동 채색 힌트와 자동 명암을 쓰세요."
      : `선·밑색·명암 ${guarantee.separatedCount}개 층을 따로 편집할 수 있어요.`,
  });
}
