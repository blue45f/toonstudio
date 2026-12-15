/**
 * 대사 OCR 가져오기의 그림 대상 검사와 그림 가리키기(순수·결정적, DOM·네트워크 없음).
 *
 * 읽기(actions의 scanStudioDialogueOcrSource)·지우기 계획(commit-plan)·후보 목록(store)이 같은 검사를 쓴다.
 *  · inspectStudioDialogueOcrSource — 기하 검사(onnx-comic-ocr/studio-comic-ocr-geometry.ts의
 *    inspectStudioComicOcrSource)에 더해, 팀 문서의 공유 에셋 원본(work-asset://)과 연결된 3D 패스 원본을
 *    런타임을 불러오기 전에 거절한다. 그런 src는 브라우저가 픽셀로 읽을 수 없고(work-asset:// 그대로 넘기면 읽기
 *    실패가 "다른 사이트 그림"으로 잘못 안내된다), 호스트의 커밋도 원본 src 바꾸기를 늘 거절하므로 지운 뒤에야
 *    실패한다. 호스트의 픽셀 도구와 같은 판정(studioWorkAssetDestructiveEditReason·
 *    studioLinked3dPassDestructiveEditReason)을 쓰고, 같은 이름공간의 형식이 어긋난 src도 함께 막는다.
 *  · describeStudioDialogueOcrImage — 반영을 막은 그림을 화면이 가리킬 수 있게(지금 페이지에 없거나 지워진 그림도)
 *    페이지 순번·그림 순번·레이어 이름·문서에 남아 있는지를 돌려준다.
 */
import {
  inspectStudioComicOcrSource,
  type StudioComicOcrSourceContext,
} from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import { StudioComicOcrError, type StudioComicOcrErrorCode } from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import {
  isStudioLinked3dReservedRasterSource,
  studioLinked3dPassDestructiveEditReason,
} from "../workspace/linked-3d-raster-edit-policy";
import type { PageState } from "../project/page-state";
import { studioWorkAssetDestructiveEditReason } from "../project/work-asset-edit-guard";

type ImageLayer = Extract<El, { type: "image" }>;

/** 원본 백업 레이어 id(반영할 때 지운 그림 바로 아래에 넣는 숨김·잠금 사본). */
export function studioDialogueOcrBackupId(sourceElementId: string): string {
  return `${sourceElementId}-ocr-original`;
}

/** work-asset 이름공간의 src(형식이 어긋난 것 포함) — 런타임에 그대로 넘기면 안 된다. */
const WORK_ASSET_SCHEME = /^work-asset:/iu;

/**
 * 팀 문서·연결된 3D 원본이라 기기 안에서 읽거나 지울 수 없는 그림이면 그 사유(teamAsset·linked3d), 아니면 null.
 * 그림 요소가 아니면 null이다(그 판정은 기하 검사의 notImage가 한다).
 */
export function studioDialogueOcrSourceRestriction(el: El | null | undefined): "teamAsset" | "linked3d" | null {
  if (!el || el.type !== "image") return null;
  const src = typeof el.src === "string" ? el.src.trim() : "";
  if (studioWorkAssetDestructiveEditReason(el) !== null || WORK_ASSET_SCHEME.test(src)) return "teamAsset";
  if (studioLinked3dPassDestructiveEditReason(el) !== null || isStudioLinked3dReservedRasterSource(src)) return "linked3d";
  return null;
}

/**
 * 그림 요소를 읽거나 지울 수 있는지 검사한다. 기하 검사의 거절이 먼저이고(먼저 풀 수 있는 사유부터), 그것을
 * 통과하면 팀 에셋·연결된 3D 원본을 거절한다. 되면 null, 아니면 문구 키 `studio.dialogueOcr.error.<code>`의 사유.
 */
export function inspectStudioDialogueOcrSource(
  el: El | null | undefined,
  context: StudioComicOcrSourceContext,
): StudioComicOcrErrorCode | null {
  return inspectStudioComicOcrSource(el, context) ?? studioDialogueOcrSourceRestriction(el);
}

/** 팀 에셋·연결된 3D 원본이면 그 사유의 오류(읽기 전에 던진다), 아니면 null. */
export function studioDialogueOcrSourceRestrictionError(el: El | null | undefined): StudioComicOcrError | null {
  const code = studioDialogueOcrSourceRestriction(el);
  return code === null ? null : new StudioComicOcrError(code);
}

/** 페이지의 그림 요소(아래 레이어부터) 가운데 이전 반영이 남긴 원본 백업 레이어를 뺀 것 — 후보 목록과 순번의 기준. */
export function studioDialogueOcrPageImages(page: Pick<PageState, "elements">): ImageLayer[] {
  const images = page.elements.filter((el): el is ImageLayer => el.type === "image");
  const backupIds = new Set(images.map((el) => studioDialogueOcrBackupId(el.id)));
  return images.filter((el) => !backupIds.has(el.id));
}

/** 반영을 막은(또는 지울) 그림을 화면이 가리키는 값. */
export interface StudioDialogueOcrImageRef {
  readonly sourceElementId: string;
  /** 그림이 있는 페이지 id. 그림이 지워졌으면 읽을 때의 페이지 id, 그것도 모르면 null. */
  readonly pageId: string | null;
  /** 그 페이지의 0 기준 문서 순번. 페이지도 없으면 -1. */
  readonly pageIndex: number;
  /** 그 페이지 그림 가운데 몇 번째인지(1부터, 후보 목록과 같은 규칙). 그림이 문서에 없으면 null. */
  readonly ordinal: number | null;
  /** 레이어 이름(없거나 비었거나 그림이 없으면 null). */
  readonly name: string | null;
  /** 그림이 지금 문서에 있는지. false면 읽은 뒤 지워졌다(다시 읽을 수 없으니 그 그림의 초안을 버려야 한다). */
  readonly present: boolean;
}

/**
 * 그림 id로 화면이 가리킬 값을 만든다. 문서 어느 페이지에 있든 찾고, 없으면 readPageId(읽을 때의 페이지)로
 * 페이지 순번만 채운다.
 */
export function describeStudioDialogueOcrImage(
  pages: readonly PageState[],
  sourceElementId: string,
  readPageId: string | null,
): StudioDialogueOcrImageRef {
  for (const [pageIndex, page] of pages.entries()) {
    const element = page.elements.find((el) => el.id === sourceElementId);
    if (!element) continue;
    const index = studioDialogueOcrPageImages(page).findIndex((el) => el.id === sourceElementId);
    return {
      sourceElementId,
      pageId: page.id,
      pageIndex,
      ordinal: index >= 0 ? index + 1 : null,
      name: element.name?.trim() ? element.name.trim() : null,
      present: true,
    };
  }
  const pageIndex = readPageId === null ? -1 : pages.findIndex((page) => page.id === readPageId);
  return { sourceElementId, pageId: readPageId, pageIndex, ordinal: null, name: null, present: false };
}
