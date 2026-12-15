/**
 * 기기 안 만화 글자 인식의 대상 검사와 좌표 변환(순수·결정적, DOM 없음).
 *
 * - inspectStudioComicOcrSource: 그림 요소를 읽거나 지울 수 있는지 검사해 거절 사유(문구 키)를 돌려준다.
 *   픽셀 좌표를 그대로 페이지에 옮기므로 회전·기울임·움직이는 그림·조정 레이어·레이어 마스크는 받지 않는다.
 *   팀 문서의 공유 에셋 원본(work-asset://)과 연결된 3D 패스 원본(studio-opfs-cas:·bg3d-lt-artifact:)은 브라우저가
 *   픽셀로 읽을 수 없고 호스트 커밋도 원본 src 바꾸기를 거절하므로 읽기·지우기 모두 거절한다.
 * - studioComicOcrReservedSourceCode: src 문자열만으로 그런 문서 이름공간 원본인지 본다(런타임이 그림 로더에
 *   넘기기 전에 쓴다).
 * - studioComicOcrNaturalToPageBox: 원본 그림(자연 픽셀) 상자를 페이지 좌표로 옮긴다. 좌우·상하 반전은
 *   선택 마스크(studio-selection-tools.ts의 buildSelectionMaskPlan)와 같은 규약이다: 반전된 그림의 자연 좌표
 *   u는 화면에서 W − u에 보인다.
 * - buildStudioComicOcrPageInput: 인식 결과를 대사 OCR 가져오기 코어(lettering/studio-dialogue-ocr-import.ts)의
 *   페이지 입력으로 만든다. 블록 id는 `${요소 id}-ocr-${n}`(읽기 순서 1부터)이라 같은 결과면 늘 같다.
 */
import type { OcrPageInput, OcrTextBlock } from "../lettering/studio-dialogue-ocr-import";
import { parseStudioWorkAssetSourceUri } from "@/shared/lib/studio-work-asset-contract";

import type { El, ImageEl } from "../studio-element-model";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import {
  isStudioLinked3dReservedRasterSource,
  studioLinked3dPassDestructiveEditReason,
} from "../workspace/linked-3d-raster-edit-policy";
import { studioWorkAssetDestructiveEditReason } from "../project/work-asset-edit-guard";
import {
  STUDIO_COMIC_OCR_LIMITS,
  StudioComicOcrError,
  type StudioComicOcrBlock,
  type StudioComicOcrBlockKind,
  type StudioComicOcrBox,
  type StudioComicOcrErrorCode,
} from "./studio-comic-ocr-types";

/** 그림의 자연 크기(px). */
export interface StudioComicOcrNaturalSize {
  readonly width: number;
  readonly height: number;
}

/** 대상 검사 목적: 읽기(문서를 바꾸지 않음) 또는 지우기(원본 src를 바꿈). */
export type StudioComicOcrSourcePurpose = "read" | "erase";

export interface StudioComicOcrSourceContext {
  readonly purpose: StudioComicOcrSourcePurpose;
  /** 지울 때 원본을 바로 아래에 숨김·잠금 레이어로 남기는지. */
  readonly keepBackup: boolean;
  /** 마스터 페이지를 편집하는 중인지. */
  readonly masterEditMode: boolean;
  /** 요소가 속한 페이지의 레이어 그룹(실효 숨김·잠금 판정). */
  readonly groups: readonly LayerGroup[];
  /** 자연 크기를 알면 읽기·지우기 픽셀 상한도 검사한다. */
  readonly natural?: StudioComicOcrNaturalSize;
}

/** 이보다 작은 회전·기울임 각도(도)는 부동소수 잔차로 보고 0으로 친다. */
const ANGLE_EPSILON = 1e-6;

function angleOf(value: number | undefined): number {
  return value === undefined ? 0 : value;
}

function isIdentityRotation(rotation: number | undefined): boolean {
  const value = angleOf(rotation);
  if (!Number.isFinite(value)) return false;
  const turn = ((value % 360) + 360) % 360;
  return turn < ANGLE_EPSILON || 360 - turn < ANGLE_EPSILON;
}

function isZeroSkew(skew: number | undefined): boolean {
  const value = angleOf(skew);
  return Number.isFinite(value) && Math.abs(value) < ANGLE_EPSILON;
}

function isGifSource(src: unknown): boolean {
  if (typeof src !== "string") return false;
  const value = src.trim().toLowerCase();
  if (value.startsWith("data:")) return value.startsWith("data:image/gif");
  const path = value.split(/[?#]/u, 1)[0] ?? "";
  return path.endsWith(".gif");
}

export function isMovingImage(el: ImageEl): boolean {
  // 셀 애니메이션은 src를 현재 프레임 src와 같게 유지하므로 src만 바꾸면 프레임과 어긋난다.
  if (el.frames !== undefined || el.frameFps !== undefined || el.activeFrameId !== undefined) return true;
  return el.isAnimatedGif === true || isGifSource(el.src);
}

export function isThreeDimensionalCapture(el: ImageEl): boolean {
  // 다시 렌더하면 src를 새로 만드는 3D·VRM 캡처는 지운 결과가 남지 않는다.
  return el.bg3dScene !== undefined
    || el.vrmScene !== undefined
    || el.bg3dLtBundleId !== undefined
    || el.bg3dLtRole !== undefined
    || el.bg3dLtRenderMode !== undefined
    || el.bg3dLtBundleReference !== undefined;
}

function hasActiveLayerMask(el: El): boolean {
  return typeof el.maskSrc === "string" && el.maskSrc.trim() !== "" && el.maskEnabled !== false;
}

function isUsableNaturalSize(natural: StudioComicOcrNaturalSize): boolean {
  return Number.isFinite(natural.width) && Number.isFinite(natural.height) && natural.width >= 1 && natural.height >= 1;
}

function pixelLimitFor(purpose: StudioComicOcrSourcePurpose): number {
  return purpose === "erase" ? STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels : STUDIO_COMIC_OCR_LIMITS.readMaxPixels;
}

/** work-asset 이름공간(형식이 어긋난 것 포함). URL 스킴은 대소문자를 가리지 않는다. */
const WORK_ASSET_SCHEME = /^work-asset:/iu;

/**
 * src가 브라우저 그림 로더로 읽을 수 없는 문서 이름공간 원본이면 그 사유, 아니면 null.
 * - teamAsset: 팀 문서의 공유 에셋 원본(work-asset://…, 형식이 어긋난 것 포함).
 * - linked3d: 연결된 3D 패스 원본(studio-opfs-cas:…·bg3d-lt-artifact:…).
 * 앞뒤 공백과 스킴 대소문자는 무시한다(브라우저 URL 해석과 같다).
 */
export function studioComicOcrReservedSourceCode(src: unknown): "teamAsset" | "linked3d" | null {
  if (typeof src !== "string") return null;
  const value = src.trim();
  if (WORK_ASSET_SCHEME.test(value) || parseStudioWorkAssetSourceUri(value) !== null) return "teamAsset";
  const lowered = value.toLowerCase();
  if (isStudioLinked3dReservedRasterSource(value) || isStudioLinked3dReservedRasterSource(lowered)) return "linked3d";
  return null;
}

/** 그림 요소가 팀 에셋·연결된 3D 패스 원본이면 그 사유(호스트 픽셀 도구와 같은 판정 + src 이름공간), 아니면 null. */
function reservedSourceCodeOf(el: ImageEl): "teamAsset" | "linked3d" | null {
  if (studioWorkAssetDestructiveEditReason(el) !== null) return "teamAsset";
  if (studioLinked3dPassDestructiveEditReason(el) !== null) return "linked3d";
  return studioComicOcrReservedSourceCode(el.src);
}

function naturalSizeReason(context: StudioComicOcrSourceContext): StudioComicOcrErrorCode | null {
  const natural = context.natural;
  if (natural === undefined) return null;
  if (!isUsableNaturalSize(natural)) return "unreadable";
  if (natural.width * natural.height > pixelLimitFor(context.purpose)) {
    return context.purpose === "erase" ? "tooLargeErase" : "tooLargeRead";
  }
  return null;
}

/**
 * 그림 요소를 읽거나(purpose "read") 지울(purpose "erase") 수 있는지 검사한다. 되면 null, 아니면 거절
 * 사유(문구 키 `studio.dialogueOcr.error.<code>`)를 돌려준다. 여러 사유가 겹치면 먼저 풀어야 할 것부터
 * 알린다: 마스터 편집 → 그림 종류 → 숨김·잠금 → 회전·기울임 → 마스크·클리핑 → src·요소 크기 → 자연 크기 상한 →
 * 문서 이름공간 원본(팀 에셋 teamAsset, 연결된 3D 패스 linked3d — 읽기·지우기 모두).
 */
export function inspectStudioComicOcrSource(
  el: El | null | undefined,
  context: StudioComicOcrSourceContext,
): StudioComicOcrErrorCode | null {
  if (context.masterEditMode) return "masterEdit";
  if (!el || el.type !== "image") return "notImage";
  // 조정 레이어의 src는 투명 자리표시라 읽을 그림이 없다.
  if (el.adjustmentLayer !== undefined) return "adjustment";
  if (isMovingImage(el)) return "animated";
  if (isThreeDimensionalCapture(el)) return "capture3d";
  const groups = [...context.groups];
  if (isEffectivelyHidden(el, groups)) return "hidden";
  if (isEffectivelyLocked(el, groups)) return "locked";
  if (!isIdentityRotation(el.rotation)) return "rotated";
  if (!isZeroSkew(el.skewX) || !isZeroSkew(el.skewY)) return "skewed";
  if (hasActiveLayerMask(el)) return "masked";
  // 백업을 바로 아래에 끼우면 아래로 클리핑하는 기준 레이어가 바뀐다.
  if (context.purpose === "erase" && context.keepBackup && el.clipBelow === true) return "clipped";
  if (typeof el.src !== "string" || el.src.trim() === "") return "unreadable";
  // 크기가 없는 요소는 페이지 좌표로 옮길 수 없다(studioComicOcrNaturalToPageBox가 거절한다).
  if (!hasUsablePlacement(el)) return "unreadable";
  // 팀 에셋·연결된 3D 원본은 그림 로더에 넘기지 않는다(work-asset:// 그대로면 "다른 사이트 그림"으로 잘못 안내된다).
  return naturalSizeReason(context) ?? reservedSourceCodeOf(el);
}

/**
 * inspectStudioComicOcrSource와 같은 검사를 하고, 거절이면 문구 틀 값을 채운 오류를 돌려준다.
 * 크기 사유는 `{ pixels, limit }`(자연 픽셀 수와 상한)를 담는다.
 */
export function inspectStudioComicOcrSourceError(
  el: El | null | undefined,
  context: StudioComicOcrSourceContext,
): StudioComicOcrError | null {
  const code = inspectStudioComicOcrSource(el, context);
  if (code === null) return null;
  if ((code === "tooLargeRead" || code === "tooLargeErase") && context.natural !== undefined) {
    return new StudioComicOcrError(code, {
      pixels: context.natural.width * context.natural.height,
      limit: pixelLimitFor(context.purpose),
    });
  }
  return new StudioComicOcrError(code);
}

/** 페이지 좌표 사각형(코어 자동 배치 패널과 같은 {x, y, w, h}). */
export interface StudioComicOcrPageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 좌표 변환에 필요한 그림 요소의 위치·크기·반전. */
export type StudioComicOcrPlacedImage = Pick<ImageEl, "x" | "y" | "width" | "height" | "flipped" | "flippedY">;

function hasUsablePlacement(el: StudioComicOcrPlacedImage): boolean {
  return [el.x, el.y, el.width, el.height].every(Number.isFinite) && el.width > 0 && el.height > 0;
}

function assertPlacement(el: StudioComicOcrPlacedImage, natural: StudioComicOcrNaturalSize): void {
  if (!isUsableNaturalSize(natural)) {
    throw new RangeError("글자 인식에 쓴 그림의 자연 크기가 올바르지 않아요.");
  }
  if (!hasUsablePlacement(el)) {
    throw new RangeError("글자 인식에 쓴 그림 요소의 위치나 크기가 올바르지 않아요.");
  }
}

/**
 * 원본 그림(자연 픽셀) 상자를 페이지 좌표로 옮긴다. 축척은 요소 크기 / 자연 크기이고, flipped·flippedY면
 * 그 축을 W − u(H − v)로 뒤집는다. 회전·기울임은 다루지 않는다(inspectStudioComicOcrSource가 먼저 거절한다).
 * 자연 크기나 요소 크기가 올바르지 않으면 RangeError.
 */
export function studioComicOcrNaturalToPageBox(
  box: StudioComicOcrBox,
  el: StudioComicOcrPlacedImage,
  natural: StudioComicOcrNaturalSize,
): StudioComicOcrPageRect {
  assertPlacement(el, natural);
  const scaleX = el.width / natural.width;
  const scaleY = el.height / natural.height;
  const left = Math.min(box.x1, box.x2);
  const right = Math.max(box.x1, box.x2);
  const top = Math.min(box.y1, box.y2);
  const bottom = Math.max(box.y1, box.y2);
  const u = el.flipped === true ? natural.width - right : left;
  const v = el.flippedY === true ? natural.height - bottom : top;
  return { x: el.x + u * scaleX, y: el.y + v * scaleY, w: (right - left) * scaleX, h: (bottom - top) * scaleY };
}

/** 대사 OCR 가져오기 코어가 쓰는 페이지 좌표 상자({x, y, width, height}). */
export interface StudioComicOcrPageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 코어 OcrTextBlock에 말풍선 상자(container, 페이지 좌표·패널 안으로 자름)와 종류(kind)를 더한 블록.
 * 코어가 같은 이름의 선택 필드(`container?: {x, y, width, height}`, `kind?: "bubble-text" | "free-text"`)를
 * 갖게 되면 그대로 맞물린다.
 */
export type StudioComicOcrPageBlockInput = OcrTextBlock & {
  container?: StudioComicOcrPageBox;
  kind: StudioComicOcrBlockKind;
};

/** buildOcrImportDrafts에 그대로 넘길 수 있는 페이지 입력(OcrPageInput과 구조가 맞는다). */
export type StudioComicOcrPageInput = Omit<OcrPageInput, "blocks"> & {
  blocks: readonly StudioComicOcrPageBlockInput[];
};

/** 페이지 입력을 만드는 데 쓰는 인식 결과 블록의 필드. */
export type StudioComicOcrPageSourceBlock = Pick<
  StudioComicOcrBlock,
  "order" | "kind" | "textBox" | "container" | "text" | "confidence"
>;

export interface BuildStudioComicOcrPageInputOptions {
  readonly pageId: string;
  readonly element: StudioComicOcrPlacedImage & Pick<ImageEl, "id">;
  /** 인식 결과가 읽은 자연 크기(StudioComicOcrResult.width·height). */
  readonly natural: StudioComicOcrNaturalSize;
  readonly blocks: readonly StudioComicOcrPageSourceBlock[];
}

/** 인식 결과 블록에서 만든 초안 블록 id. ordinal은 읽기 순서(1부터)다. */
export function studioComicOcrDraftBlockId(elementId: string, ordinal: number): string {
  return `${elementId}-ocr-${ordinal}`;
}

function orderKey(order: number): number {
  return Number.isFinite(order) ? order : Number.POSITIVE_INFINITY;
}

/** 읽기 순서(order 오름차순, 같으면 입력 순서)로 정렬한 새 배열. */
function inReadingOrder<B extends { readonly order: number }>(blocks: readonly B[]): B[] {
  return blocks
    .map((block, index) => ({ block, index }))
    .sort((a, b) => orderKey(a.block.order) - orderKey(b.block.order) || a.index - b.index)
    .map(({ block }) => block);
}

function clipToPanel(rect: StudioComicOcrPageRect, panel: StudioComicOcrPageRect): StudioComicOcrPageBox | null {
  const left = Math.max(rect.x, panel.x);
  const top = Math.max(rect.y, panel.y);
  const right = Math.min(rect.x + rect.w, panel.x + panel.w);
  const bottom = Math.min(rect.y + rect.h, panel.y + panel.h);
  if (!(right > left) || !(bottom > top)) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * 인식 결과를 대사 OCR 가져오기 코어의 페이지 입력으로 만든다.
 * - panel은 그림 요소의 사각형이다(코어가 박스 클램프와 자동 배치에 쓴다).
 * - 블록은 읽기 순서로 내보내고 id는 `${element.id}-ocr-${n}`(n은 1부터)이다.
 * - box는 글자 상자(textBox), container는 말풍선 상자를 페이지 좌표로 옮겨 패널 안으로 자른 것이다.
 *   잘라서 넓이가 없어지면 그 필드를 뺀다(코어는 box 없는 블록을 자동 배치로 추정한다).
 */
export function buildStudioComicOcrPageInput(options: BuildStudioComicOcrPageInputOptions): StudioComicOcrPageInput {
  const { element, natural } = options;
  assertPlacement(element, natural);
  const panel: StudioComicOcrPageRect = { x: element.x, y: element.y, w: element.width, h: element.height };
  const blocks = inReadingOrder(options.blocks).map((source, index): StudioComicOcrPageBlockInput => {
    const box = clipToPanel(studioComicOcrNaturalToPageBox(source.textBox, element, natural), panel);
    const container = source.container
      ? clipToPanel(studioComicOcrNaturalToPageBox(source.container, element, natural), panel)
      : null;
    return {
      id: studioComicOcrDraftBlockId(element.id, index + 1),
      text: source.text,
      confidence: source.confidence,
      kind: source.kind,
      ...(box ? { box } : {}),
      ...(container ? { container } : {}),
    };
  });
  return { pageId: options.pageId, panel, blocks };
}

/**
 * 초안 블록 id → 인식 결과 블록. buildStudioComicOcrPageInput과 같은 읽기 순서·id 규칙을 쓰므로, 반영할 때
 * 초안 id로 자연 좌표 블록(글자·줄 상자, 색, 줄 높이)을 다시 찾는 데 쓴다.
 */
export function mapStudioComicOcrDraftBlocks<B extends { readonly order: number }>(
  elementId: string,
  blocks: readonly B[],
): ReadonlyMap<string, B> {
  return new Map(inReadingOrder(blocks).map((block, index) => [studioComicOcrDraftBlockId(elementId, index + 1), block]));
}
