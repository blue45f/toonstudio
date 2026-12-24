/**
 * 자동채색 결과의 층 분리 보장 모델.
 *
 * 채색 경로는 둘이다. 기기 채색은 선화·음영·밑색을 나눌 수 있고,
 * 서버·후보 채색은 한 장으로 합쳐져 나온다. 합쳐진 결과를 층이 있는
 * 것처럼 보이지 않게, 경로마다 무엇이 분리되고 무엇이 합쳐졌는지를
 * 같은 모양으로 적는다. 만들 수 없는 층(하이라이트)은 사유와 함께
 * 빠진 것으로 표시한다.
 */

export type ColorizeLayerKind = "line" | "shading" | "flat-color" | "highlight";

export const COLORIZE_LAYER_ORDER: readonly ColorizeLayerKind[] = Object.freeze([
  "line",
  "shading",
  "flat-color",
  "highlight",
]);

export const COLORIZE_LAYER_LABELS_KO: Readonly<Record<ColorizeLayerKind, string>> =
  Object.freeze({
    line: "선화",
    shading: "음영",
    "flat-color": "밑색",
    highlight: "하이라이트",
  });

export const COLORIZE_LAYER_LABELS_EN: Readonly<Record<ColorizeLayerKind, string>> =
  Object.freeze({
    line: "Line art",
    shading: "Shading",
    "flat-color": "Base color",
    highlight: "Highlights",
  });

/** 기기 채색 분리 모듈의 층 id와 이 모델의 층 종류를 잇는다. */
const SPLIT_ID_TO_KIND: Readonly<Record<string, ColorizeLayerKind>> = Object.freeze({
  line: "line",
  shading: "shading",
  color: "flat-color",
});

export type ColorizeLayerSource = "on-device-split" | "cloud-flat" | "candidate-flat";

export type ColorizeLayerState = "separated" | "merged" | "missing";

export interface ColorizeLayerRow {
  readonly kind: ColorizeLayerKind;
  readonly labelKo: string;
  readonly state: ColorizeLayerState;
  readonly noteKo: string;
}

export interface ColorizeLayerGuarantee {
  readonly source: ColorizeLayerSource;
  readonly rows: readonly ColorizeLayerRow[];
  readonly separatedCount: number;
  readonly totalCount: number;
  /** full: 편집 가능한 층이 나뉨, partial: 일부만, flat: 한 장으로 합쳐짐 */
  readonly level: "full" | "partial" | "flat";
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly warningKo: string | null;
  readonly warningEn: string | null;
}

const HIGHLIGHT_MISSING_NOTE =
  "원본 선화에 하이라이트 정보가 없어 별도 층으로 만들지 않아요.";

export function buildColorizeLayerGuarantee(input: {
  readonly source: ColorizeLayerSource;
  /** 실제로 분리된 층. 기기 채색에서만 채운다. */
  readonly separatedKinds?: readonly ColorizeLayerKind[];
  readonly highlightSkipReason?: string;
}): ColorizeLayerGuarantee {
  const separated = new Set(input.separatedKinds ?? []);
  const rows = COLORIZE_LAYER_ORDER.map((kind): ColorizeLayerRow => {
    const labelKo = COLORIZE_LAYER_LABELS_KO[kind];
    if (input.source === "on-device-split") {
      if (separated.has(kind)) {
        return { kind, labelKo, state: "separated", noteKo: "따로 편집할 수 있어요." };
      }
      if (kind === "highlight") {
        return {
          kind,
          labelKo,
          state: "missing",
          noteKo: input.highlightSkipReason?.trim() || HIGHLIGHT_MISSING_NOTE,
        };
      }
      return { kind, labelKo, state: "missing", noteKo: "분리 결과가 없어요." };
    }
    if (kind === "line") {
      return {
        kind,
        labelKo,
        state: "merged",
        noteKo: "원래 선을 결과 위에 다시 얹지만 층으로는 남지 않아요.",
      };
    }
    if (kind === "highlight") {
      return { kind, labelKo, state: "missing", noteKo: HIGHLIGHT_MISSING_NOTE };
    }
    return { kind, labelKo, state: "merged", noteKo: "한 장에 합쳐져 따로 고칠 수 없어요." };
  });
  const separatedCount = rows.filter((row) => row.state === "separated").length;
  const level: ColorizeLayerGuarantee["level"] =
    separatedCount >= 3 ? "full" : separatedCount > 0 ? "partial" : "flat";
  return Object.freeze({
    source: input.source,
    rows: Object.freeze(rows),
    separatedCount,
    totalCount: rows.length,
    level,
    summaryKo:
      level === "flat"
        ? "층 분리 없음 · 한 장으로 합쳐진 결과예요"
        : `층 분리 ${separatedCount}/${rows.length} · 선화·음영·밑색을 따로 편집해요`,
    summaryEn:
      level === "flat"
        ? "No separate layers · one merged picture"
        : `Split into layers: ${separatedCount}/${rows.length} · edit lines, shading, and base color separately`,
    warningKo:
      level === "flat"
        ? "밑색·음영을 따로 고치려면 자동 채색 힌트로 밑색 레이어를 만들고 자동 명암으로 그림자 레이어를 더하세요."
        : null,
    warningEn:
      level === "flat"
        ? "To edit base color and shading separately, make a base color layer with auto color hints, then add a shadow layer with auto shading."
        : null,
  });
}

/* 분리 결과 검증: 내보내기 전에 보장 조건을 확인한다 */

export interface ColorizeSplitLayerInput {
  readonly id: string;
  readonly rgba: Uint8ClampedArray;
}

export interface ColorizeLayerSplitValidation {
  readonly ok: boolean;
  readonly issuesKo: readonly string[];
  readonly guarantee: ColorizeLayerGuarantee;
}

const REQUIRED_SPLIT_IDS = ["line", "shading", "color"] as const;

function hasVisiblePixel(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if ((rgba[i] ?? 0) > 0) return true;
  }
  return false;
}

/**
 * 분리 결과를 내보내기 전에 검증한다. 층 누락·중복·순서·크기·빈 층·
 * 하이라이트 생략 사유 누락을 문제로 적는다. 문제가 있으면 ok=false다.
 */
export function validateColorizeLayerSplit(input: {
  readonly width: number;
  readonly height: number;
  readonly layers: readonly ColorizeSplitLayerInput[];
  readonly skipped: readonly { readonly layer: string; readonly reason: string }[];
}): ColorizeLayerSplitValidation {
  const issues: string[] = [];
  const expectedBytes = input.width * input.height * 4;
  if (
    !Number.isSafeInteger(input.width) ||
    input.width < 1 ||
    !Number.isSafeInteger(input.height) ||
    input.height < 1
  ) {
    issues.push("캔버스 크기가 올바르지 않아요.");
  }
  const ids = input.layers.map((layer) => layer.id);
  for (const required of REQUIRED_SPLIT_IDS) {
    if (!ids.includes(required)) {
      const kind = SPLIT_ID_TO_KIND[required];
      issues.push(`${kind ? COLORIZE_LAYER_LABELS_KO[kind] : required} 층이 없어요.`);
    }
  }
  if (new Set(ids).size !== ids.length) issues.push("같은 층이 두 번 들어 있어요.");
  const order = ids.filter((id) => id in SPLIT_ID_TO_KIND);
  const expectedOrder = REQUIRED_SPLIT_IDS.filter((id) => ids.includes(id));
  if (order.join(",") !== expectedOrder.join(",")) {
    issues.push("층 순서가 선화·음영·밑색이 아니에요.");
  }
  for (const layer of input.layers) {
    const kind = SPLIT_ID_TO_KIND[layer.id];
    const label = kind ? COLORIZE_LAYER_LABELS_KO[kind] : layer.id;
    if (layer.rgba.length !== expectedBytes) {
      issues.push(`${label} 층 크기가 캔버스와 맞지 않아요.`);
    } else if (layer.id === "line" && !hasVisiblePixel(layer.rgba)) {
      issues.push("선화 층이 비어 있어요. 선이 있는 그림인지 확인하세요.");
    }
  }
  const highlightSkip = input.skipped.find((item) => item.layer === "highlight");
  if (!highlightSkip) {
    issues.push("하이라이트 층을 만들지 않은 사유가 없어요.");
  } else if (!highlightSkip.reason.trim()) {
    issues.push("하이라이트 생략 사유가 비어 있어요.");
  }

  const separatedKinds = ids
    .map((id) => SPLIT_ID_TO_KIND[id])
    .filter((kind): kind is ColorizeLayerKind => kind !== undefined);
  return Object.freeze({
    ok: issues.length === 0,
    issuesKo: Object.freeze(issues),
    guarantee: buildColorizeLayerGuarantee({
      source: "on-device-split",
      separatedKinds,
      highlightSkipReason: highlightSkip?.reason,
    }),
  });
}
