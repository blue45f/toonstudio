/**
 * 컷 백플레이트 평탄화 — 셰이퍼를 연 연결 컷 자리에서, 연결된 캐릭터 레이어만 뺀 원고의 보이는 레이어를
 * 한 장으로 굽는다.
 *
 * - 원고 스테이지를 문서 보기(`readStudioStageInDocumentView`)로 되돌린 뒤 컷 요소의 사각형만 잘라 읽는다.
 *   보기 전용 회전·반전은 굽지 않는다. 읽기가 끝나면(실패해도) 스테이지 배치와 숨긴 노드를 되돌린다.
 * - 결과 크기는 컷 PNG 의 원래 픽셀 크기다. 컷 갱신이 같은 크기로 다시 찍으므로 백플레이트 픽셀과
 *   출력 픽셀이 1:1 로 대응한다.
 * - 연결 캐릭터 레이어와 선택 표시(변형 핸들 · 그룹 선택 상자)는 읽는 동안만 숨긴다. 캐릭터에 자기 레이어
 *   마스크가 있으면 마스크와 내용을 함께 담은 마스크 그룹째 숨긴다(내용만 숨기면 마스크 픽셀이 남고, 내용만 든
 *   합성 그룹은 빈 채로 다시 캐시할 수 없어 읽기가 막힌다). 문서는 바꾸지 않는다.
 * - 캐시된 바깥 그룹(보정 레이어 · 합성 그룹 등)은 자식의 표시 변화를 스스로 알지 못한다. 숨긴 뒤와 되돌린 뒤에
 *   조상 캐시를 다시 만들어, 읽기에는 캐릭터가 빠지고 읽은 뒤 원고에는 캐릭터가 다시 보이게 한다.
 * - 결과는 셰이퍼 화면에만 쓰고 저장 · 전송하지 않는다.
 */
import { readStudioStageInDocumentView, type StudioDocumentViewStage } from "../../canvas/studio-stage-document-view";
import { refreshStudioRasterPresentationCaches } from "../../render/studio-raster-presentation-cache";
import { readLinkedCutPngSize } from "../../vrm/studio-vrm-linked-cut-frame";

import type { StudioNodeLike } from "../../canvas/studio-stage-handle-types";
import type { StudioCutBackplateStagePort } from "../../studio-cuttoon-editor/studio-cut-backplate-stage-port";

interface FlattenStage extends StudioDocumentViewStage {
  findOne(selector: (node: StudioNodeLike) => boolean): StudioNodeLike | null | undefined;
  find(selector: string): ArrayLike<StudioNodeLike>;
  toCanvas(config: { readonly pixelRatio: number }): HTMLCanvasElement;
}

export type CutBackplateFlatten =
  | {
    readonly ok: true;
    readonly canvas: HTMLCanvasElement;
    readonly width: number;
    readonly height: number;
    readonly elementId: string;
    /** 숨긴 연결 캐릭터 노드를 스테이지에서 찾았는지. */
    readonly characterExcluded: boolean;
  }
  | { readonly ok: false; readonly message: string };

const SELECTION_SELECTORS = ["Transformer", ".studio-group-selection-overlay", ".studio-group-uniform-resize-proxy"] as const;

function isFlattenStage(value: unknown): value is FlattenStage {
  if (!value || typeof value !== "object") return false;
  const stage = value as Partial<Record<keyof FlattenStage, unknown>>;
  return ["findOne", "find", "toCanvas", "size", "position", "rotation", "scale", "draw", "width", "height", "x", "y", "scaleX", "scaleY"]
    .every((key) => typeof stage[key as keyof FlattenStage] === "function");
}

/** 캐릭터 레이어 전체: 자기 레이어 마스크 그룹이 있으면 그 그룹(PSD 내보내기 `psdLayerCaptureNode` 와 같은 경계). */
function characterLayerRoot(node: StudioNodeLike, elementId: string): StudioNodeLike {
  for (let ancestor = node.getParent(); ancestor; ancestor = ancestor.getParent()) {
    if (ancestor.getAttr("studioLayerMaskOwnerId") === elementId) return ancestor;
  }
  return node;
}

function exactSize(canvas: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  if (canvas.width === width && canvas.height === height) return canvas;
  if (typeof document === "undefined") return canvas;
  const resized = document.createElement("canvas");
  resized.width = width;
  resized.height = height;
  const context = resized.getContext("2d");
  if (!context) return canvas;
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, width, height);
  return resized;
}

export function flattenCutBackplate(port: StudioCutBackplateStagePort): CutBackplateFlatten {
  const target = port.targetElement();
  if (!target) return { ok: false, message: "원고에서 연 컷이 아니라서 컷 배경을 깔 수 없어요." };
  if (Math.abs(target.rotation ?? 0) > 1e-6) {
    return { ok: false, message: "회전한 컷은 배경을 깔 수 없어요. 원고에서 회전을 0°로 바꾼 뒤 다시 열어 주세요." };
  }
  if (!(target.width > 0 && target.height > 0)) return { ok: false, message: "컷 크기를 읽지 못했어요." };
  const stage = port.stage();
  if (!isFlattenStage(stage)) return { ok: false, message: "원고 캔버스가 준비되지 않아 컷 배경을 만들지 못했어요." };
  const geometry = port.geometry();
  const scale = geometry.effectiveScale;
  if (!(scale > 0)) return { ok: false, message: "원고 화면 배율을 읽지 못했어요." };
  const pixels = readLinkedCutPngSize(target.src)
    ?? { width: Math.max(1, Math.round(target.width)), height: Math.max(1, Math.round(target.height)) };

  const hidden: StudioNodeLike[] = [];
  const hide = (node: StudioNodeLike | null | undefined) => {
    if (!node || hidden.includes(node) || !node.visible()) return;
    node.visible(false);
    hidden.push(node);
  };
  // 숨기거나 되돌린 노드의 조상 캐시를 다시 만든다. 캐릭터만 담은 합성 그룹은 비어서 캐시가 풀리는 것(false)이
  // 정상이라 결과로 막지 않는다.
  const refreshAncestorCaches = () => { for (const node of hidden) refreshStudioRasterPresentationCaches(node); };
  try {
    const character = stage.findOne((node) => node.getAttr("studioElementId") === target.id);
    hide(character ? characterLayerRoot(character, target.id) : null);
    for (const selector of SELECTION_SELECTORS) Array.from(stage.find(selector)).forEach(hide);
    refreshAncestorCaches();
    const canvas = readStudioStageInDocumentView(stage, {
      documentWidth: geometry.documentWidth,
      documentHeight: geometry.documentHeight,
      effectiveScale: scale,
      capturePixelRatio: pixels.width / target.width,
      captureRegion: { x: target.x * scale, y: target.y * scale, width: target.width * scale, height: target.height * scale },
    }, () => stage.toCanvas({ pixelRatio: pixels.width / (target.width * scale) }));
    return {
      ok: true,
      canvas: exactSize(canvas, pixels.width, pixels.height),
      width: pixels.width,
      height: pixels.height,
      elementId: target.id,
      characterExcluded: Boolean(character),
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? `컷 배경을 만들지 못했어요. ${error.message}` : "컷 배경을 만들지 못했어요." };
  } finally {
    for (const node of hidden) node.visible(true);
    refreshAncestorCaches();
    if (hidden.length > 0) stage.draw();
  }
}
