/**
 * `.clip` 색조 보정 레이어의 설정(`Layer.FilterLayerInfo`)에서 머리와 설정 바이트를 읽는다. 사실의 출처와 근거 수준은 설계 문서 3.10절에 있다.
 *
 * - 머리는 `u32 BE 종류`, `u32 BE 설정 크기`이고 그 뒤가 설정이다(S1 스키마 목록과 S2 10절이 같게 적었다).
 * - 종류 번호 1~9의 이름은 S2 10절과 R1(CSP 5.1.5의 종류별 객체를 만드는 함수)이 같고, 10~12는 R1만 알려 준다(13차 개정). 모르는 번호는 이름
 *   없이 번호만 남긴다.
 * - 보정은 적용하지 않는다. 설정 바이트의 사본과 함께 종류별 값(`parameters`, `chunked-sqlite-adjustment-parameters.ts`)을 싣는다(13차 개정).
 */

import { parseClipAdjustmentParameters } from "./chunked-sqlite-adjustment-parameters";
import { ClipDocumentError } from "./chunked-sqlite-document-types";
import { clipDiagnosticText } from "./chunked-sqlite-issues";
import { readClipLayerCell } from "./chunked-sqlite-layer-cells";

import type { ClipReaderContext } from "./chunked-sqlite-document-reader";
import type { ClipAdjustment, ClipAdjustmentKind, ClipSqliteValue } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";

/** 설정 BLOB 하나(머리 포함)의 상한. S1 스키마 목록에서 가장 긴 값은 4,168바이트(톤 커브)다. 판독기에게는 이보다 1 큰 값을 요청한다. */
export const CLIP_ADJUSTMENT_INFO_MAX_BYTES = 65_536;
/** 결과에 싣는 설정 바이트의 문서 전체 상한. 넘으면 그 레이어부터 종류만 싣는다(톤 커브 설정 4,160바이트로 약 4,000개). */
export const CLIP_ADJUSTMENT_DOCUMENT_MAX_BYTES = 16 * 1024 * 1024;
const HEADER_BYTES = 8;
/** 설정 칸을 한 번에 묻는 레이어 수. 칸 하나가 한도까지 와도 조회 하나가 1 MiB를 조금 넘는다. */
const ADJUSTMENT_BATCH = 16;

const KINDS: ReadonlyMap<number, ClipAdjustmentKind> = new Map([
  [1, "brightness-contrast"],
  [2, "levels"],
  [3, "tone-curve"],
  [4, "hue-saturation-value"],
  [5, "color-balance"],
  [6, "invert"],
  [7, "posterize"],
  [8, "threshold"],
  [9, "gradient-map"],
  [10, "texture-map"],
  [11, "grayscale"],
  [12, "binary-trace"],
]);

/** 설정 칸 하나를 푼 결과. `issue`는 알릴 것이 있을 때만 있다(`resource`면 한도 진단이다). */
export interface ClipAdjustmentParse {
  readonly adjustment: ClipAdjustment | null;
  readonly issue: { readonly code: string; readonly message: string; readonly resource: boolean } | null;
}

/**
 * `FilterLayerInfo` 칸 하나를 푼다. 판독기는 `CLIP_ADJUSTMENT_INFO_MAX_BYTES + 1`바이트까지 돌려주므로 그보다 길면 한도를 넘은 것이다.
 * 머리를 읽을 수 있으면 종류를 돌려주고, 설정 크기가 BLOB 길이와 맞을 때만 설정 바이트의 사본을 붙인다.
 */
export function parseClipAdjustmentInfo(cell: ClipSqliteValue): ClipAdjustmentParse {
  if (cell === null) {
    return { adjustment: null, issue: { code: "clip-adjustment-info-missing", message: "색조 보정 레이어에 FilterLayerInfo가 없어 보정 종류를 모른다", resource: false } };
  }
  if (!(cell instanceof Uint8Array)) {
    return { adjustment: null, issue: { code: "clip-adjustment-info-invalid", message: "FilterLayerInfo가 BLOB이 아니라서 읽지 않았다", resource: false } };
  }
  if (cell.byteLength < HEADER_BYTES) {
    return { adjustment: null, issue: { code: "clip-adjustment-info-invalid", message: `FilterLayerInfo가 머리(8바이트)보다 짧다(${cell.byteLength}바이트)`, resource: false } };
  }
  const view = new DataView(cell.buffer, cell.byteOffset, cell.byteLength);
  const typeCode = view.getUint32(0, false);
  const settingsBytes = view.getUint32(4, false);
  const kind = KINDS.get(typeCode) ?? null;
  const unknown = kind === null ? { code: "clip-adjustment-kind-unknown", message: `색조 보정 종류 번호 ${typeCode}는 명세에 없다(설정 바이트는 그대로 싣는다)`, resource: false } : null;
  if (cell.byteLength > CLIP_ADJUSTMENT_INFO_MAX_BYTES) {
    return {
      adjustment: { typeCode, kind, settings: null, parameters: null },
      issue: { code: "clip-adjustment-info-too-large", message: `FilterLayerInfo가 한도 ${CLIP_ADJUSTMENT_INFO_MAX_BYTES}바이트를 넘어 설정 바이트를 읽지 않았다`, resource: true },
    };
  }
  if (HEADER_BYTES + settingsBytes !== cell.byteLength) {
    return {
      adjustment: { typeCode, kind, settings: null, parameters: null },
      issue: {
        code: "clip-adjustment-info-invalid",
        message: `FilterLayerInfo 머리의 설정 크기(${settingsBytes}바이트)가 BLOB 길이(${cell.byteLength}바이트)에서 머리를 뺀 값과 맞지 않아 설정 바이트를 읽지 않았다`,
        resource: false,
      },
    };
  }
  const settings = cell.slice(HEADER_BYTES);
  const parameters = kind === null ? null : parseClipAdjustmentParameters(kind, settings);
  if (typeof parameters === "string") {
    return {
      adjustment: { typeCode, kind, settings, parameters: null },
      issue: { code: "clip-adjustment-settings-invalid", message: `색조 보정 설정을 종류에 맞게 풀지 못했다(설정 바이트는 그대로 싣는다): ${parameters}`, resource: false },
    };
  }
  return { adjustment: { typeCode, kind, settings, parameters }, issue: unknown };
}

/** 설정을 읽을 레이어: 결과 배열의 위치, `Layer.MainId`, 진단에 붙일 경로. */
export interface ClipAdjustmentTarget {
  readonly index: number;
  readonly id: number;
  readonly path: string;
}

/**
 * 대상 레이어(색조 보정 레이어)의 `FilterLayerInfo`를 레이어 16개씩 레이어 행에서 다시 읽어 푼다(`readClipLayerCell`). 결과는 대상의
 * `index`로 찾는다. 열이 없거나 칸을 읽지 못한 레이어는 결과에 없다(`ClipLayer.adjustment`가 null). 결과에 싣는 설정 바이트의 합이
 * `documentMaxBytes`를 넘으면 그 레이어부터 설정과 값 없이 종류만 싣고 한 번 알린다. 판독기가 실패해도 가져오기를 멈추지 않고 알린다(중단
 * 신호는 그대로 던진다).
 */
export async function readClipLayerAdjustments(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipAdjustmentTarget[],
  documentMaxBytes: number = CLIP_ADJUSTMENT_DOCUMENT_MAX_BYTES,
): Promise<Map<number, ClipAdjustment>> {
  const adjustments = new Map<number, ClipAdjustment>();
  if (targets.length === 0) return adjustments;
  const byId = new Map<number, ClipAdjustmentTarget>();
  for (const target of targets) if (!byId.has(target.id)) byId.set(target.id, target);
  const report = (target: ClipAdjustmentTarget, issue: ClipAdjustmentParse["issue"]): void => {
    if (issue === null) return;
    if (issue.resource) unsupported.add("resource", issue.code, issue.message, target.path);
    else ctx.warnings.add("semantic", issue.code, issue.message, target.path);
  };
  let settingsBytes = 0;
  let capped = false;
  /** 문서 상한 안이면 설정을 그대로, 넘으면 설정 없이 돌려준다(처음 넘은 레이어에서 한 번 알린다). */
  const withinDocumentLimit = (target: ClipAdjustmentTarget, adjustment: ClipAdjustment): ClipAdjustment => {
    if (adjustment.settings === null) return adjustment;
    if (!capped && settingsBytes + adjustment.settings.byteLength <= documentMaxBytes) {
      settingsBytes += adjustment.settings.byteLength;
      return adjustment;
    }
    if (!capped) {
      capped = true;
      unsupported.add(
        "resource",
        "clip-adjustment-document-limit",
        `문서의 색조 보정 설정 바이트가 한도 ${documentMaxBytes}바이트를 넘어 이 레이어부터 설정 없이 종류만 싣는다`,
        target.path,
      );
    }
    return { ...adjustment, settings: null, parameters: null };
  };
  try {
    const present = await readClipLayerCell(
      ctx,
      "색조 보정 설정",
      { name: "FilterLayerInfo", limit: CLIP_ADJUSTMENT_INFO_MAX_BYTES + 1, textLimit: 0 },
      [...byId.keys()],
      ADJUSTMENT_BATCH,
      (id, cell) => {
        const target = byId.get(id);
        if (target === undefined) return;
        const parsed = parseClipAdjustmentInfo(cell);
        report(target, parsed.issue);
        if (parsed.adjustment !== null) adjustments.set(target.index, withinDocumentLimit(target, parsed.adjustment));
      },
    );
    if (!present) for (const target of byId.values()) report(target, parseClipAdjustmentInfo(null).issue);
  } catch (error) {
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-adjustment-unreadable", `색조 보정 설정을 끝까지 읽지 못해 남은 레이어의 adjustment는 null이다: ${clipDiagnosticText(error.message, 200)}`);
      return adjustments;
    }
    throw error;
  }
  return adjustments;
}
