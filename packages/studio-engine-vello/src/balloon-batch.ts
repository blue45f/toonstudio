import {
  layout_balloon_batch_json,
  verify_svg_safety_json,
} from "../../../crates/studio-engine-vello/pkg/studio_engine_vello.js";

import { layoutBalloonPreview, validateBalloonInputs } from "./balloon-preview";
import { auditSvgWithDom } from "./svg-safety";

import type { SvgSafetyAuditReport } from "./svg-safety";

export type { SvgSafetyAuditReport } from "./svg-safety";

export type BalloonShapeKind =
  | "ellipse"
  | "rectangle"
  | "thought"
  | "shout"
  | "self-talk"
  | "squircle"
  | "caption";

export type BalloonWritingMode = "horizontal" | "vertical";

export interface BalloonLayoutItemInput {
  readonly id: string;
  readonly shape?: BalloonShapeKind;
  readonly emotion?: string;
  readonly writingMode?: BalloonWritingMode;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fontSize?: number;
  readonly minFontSize?: number;
  readonly maxFontSize?: number;
  readonly paddingPx?: number;
  readonly tailThickness?: number;
  readonly tailTarget?: readonly [number, number] | null;
  readonly spikeDepthPx?: number;
  readonly squircleExponent?: number;
  readonly numPoints?: number;
}

export interface BalloonSafeZone {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly insetX: number;
  readonly insetY: number;
}

export interface BalloonTailAnchor {
  readonly contourAnchor: readonly [number, number];
  readonly baseLeft: readonly [number, number];
  readonly baseRight: readonly [number, number];
  readonly tip: readonly [number, number];
  readonly svgPathD: string;
}

export interface BalloonLineBox {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface BalloonLayoutItemResult {
  readonly id: string;
  readonly shape: BalloonShapeKind;
  readonly writingMode: BalloonWritingMode;
  readonly safeZone: BalloonSafeZone;
  readonly fittedFontSize: number;
  readonly lineCount: number;
  readonly columnCount: number;
  readonly glyphCount: number;
  readonly measuredWidth: number;
  readonly measuredHeight: number;
  readonly overflowed: boolean;
  readonly lines: readonly BalloonLineBox[];
  readonly tailAnchor: BalloonTailAnchor | null;
  readonly bodySvgPathD: string;
  readonly itemSnapshotHashHex: string;
}

export interface BatchProfileMetrics {
  readonly totalItems: number;
  readonly horizontalCount: number;
  readonly verticalCount: number;
  readonly overflowedCount: number;
  readonly totalLines: number;
  readonly totalGlyphs: number;
  readonly elapsedUs: number;
  readonly usedFontShaper: boolean;
}

export interface BatchBalloonLayoutResult {
  readonly items: readonly BalloonLayoutItemResult[];
  readonly profile: BatchProfileMetrics;
  readonly batchSnapshotHashHex: string;
}

/** WASM 실패는 호출자에게 전달하고, 개략 미리보기는 useWasm: false로 명시한 경우에만 계산한다. */
export function layoutBalloonBatch(
  items: readonly BalloonLayoutItemInput[],
  options?: { readonly fontBytes?: Uint8Array | null; readonly useWasm?: boolean },
): BatchBalloonLayoutResult {
  validateBalloonInputs(items);
  if (options?.useWasm === false) return layoutBalloonPreview(items);
  const json = layout_balloon_batch_json(JSON.stringify(items), options?.fontBytes ?? null);
  return JSON.parse(json) as BatchBalloonLayoutResult;
}

/** CPU WASM 또는 브라우저 XML 파서가 확인한 정적 SVG만 안전하다고 반환한다. */
export function verifySvgSafety(
  svgSource: string,
  options?: { readonly useWasm?: boolean },
): SvgSafetyAuditReport {
  if (options?.useWasm === false) return auditSvgWithDom(svgSource);
  return JSON.parse(verify_svg_safety_json(svgSource)) as SvgSafetyAuditReport;
}
