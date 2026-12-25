/**
 * 채색 층 분리 PSD 다리(M7).
 * 실제로 있는 층만 PSD 층 순서로 적는다. 자동채색 결과 묶음에는 명암 층이
 * 없고, 서버 채색은 한 장으로 합쳐져 오므로 없는 층을 있는 것처럼 적지 않는다.
 */

export type PsdBridgeLayerKind = "background" | "flat-color" | "shading" | "line";
export type PsdBridgeLayerState = "separated" | "merged" | "missing";

export interface PsdBridgeLayer {
  readonly kind: PsdBridgeLayerKind;
  readonly labelKo: string;
  readonly state: PsdBridgeLayerState;
  readonly noteKo: string;
}

export interface ColorizePsdBridgePlan {
  /** PSD에 아래에서 위 순서로 들어갈 층. */
  readonly layers: readonly PsdBridgeLayer[];
  readonly separatedCount: number;
  readonly canExportLayered: boolean;
  readonly summaryKo: string;
}

const LABELS: Record<PsdBridgeLayerKind, string> = {
  background: "배경", "flat-color": "밑색", shading: "명암", line: "선화",
};
const ORDER: readonly PsdBridgeLayerKind[] = ["background", "flat-color", "shading", "line"];

export function buildColorizePsdBridgePlan(input: {
  /** 페이지에 실제로 연결된 자동채색 결과 역할. */
  readonly autoColorRoles?: readonly ("color" | "lineart" | "background")[];
  /** 기기 채색 층 분리로 명암 층이 실제로 있을 때만 true. */
  readonly deviceShadingSeparated?: boolean;
  /** 서버·후보 채색처럼 한 장으로 합쳐진 결과만 있을 때 true. */
  readonly flatOnly?: boolean;
}): ColorizePsdBridgePlan {
  const roles = new Set(input.autoColorRoles ?? []);
  const present: Record<PsdBridgeLayerKind, boolean> = {
    background: roles.has("background"),
    "flat-color": roles.has("color"),
    shading: input.deviceShadingSeparated === true,
    line: roles.has("lineart"),
  };
  const layers = ORDER.map((kind): PsdBridgeLayer => {
    if (present[kind]) {
      return { kind, labelKo: LABELS[kind], state: "separated", noteKo: "PSD 층으로 따로 들어가요." };
    }
    if (input.flatOnly && kind !== "background") {
      return { kind, labelKo: LABELS[kind], state: "merged", noteKo: "한 장에 합쳐져 있어 층으로 나눌 수 없어요." };
    }
    return {
      kind, labelKo: LABELS[kind], state: "missing",
      noteKo: kind === "shading"
        ? "자동채색 묶음에는 명암 층이 없어요. 명암은 자동 명암으로 그림자 레이어를 따로 만들어 주세요."
        : "연결된 결과 층이 없어요.",
    };
  });
  const separatedCount = layers.filter((layer) => layer.state === "separated").length;
  return {
    layers,
    separatedCount,
    canExportLayered: separatedCount >= 2,
    summaryKo: separatedCount >= 2
      ? `분리된 층 ${separatedCount}개로 PSD를 만들 수 있어요.`
      : "분리된 층이 부족해 층 PSD로 내보낼 수 없어요. 한 장 결과로 저장해요.",
  };
}
