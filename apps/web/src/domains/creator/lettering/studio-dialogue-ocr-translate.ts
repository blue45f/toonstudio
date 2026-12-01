/**
 * 대사 OCR 초안의 번역 요청 — 읽은 **글자만** 기존 대사 번역 실행부로 보낸다(순수, 네트워크 없음).
 *
 * 대사 번역 실행부(studio-cuttoon-edit/studio-host-wave6-async-actions.ts의
 * runStudioExecuteGenerateTranslations)는 평소에 캔버스 대사(collectDialogueItems)를 청크로 나눠 AI 설정의
 * 텍스트 경로로 번역하고, AI 출처 기록(작업 시작·정산)을 남긴다. OCR 초안을 번역할 때는 같은 실행부에
 * 이 요청을 넘겨 캔버스 대사 대신 초안 목록을 보내고, 모은 결과를 초안에 돌려받는다(문서는 건드리지 않는다).
 *
 * 보내는 것은 DialogueBatchItem({id, pageId, pageIndex, elType, text, hidden, locked})뿐이다 — 그림 src나
 * 위치는 초안에 없으므로 요청에 들어갈 수 없다(그림은 기기를 떠나지 않는다).
 *
 * 번역은 수 초가 걸리고 그동안에도 원문·번역문을 고칠 수 있다. 그래서 요청은 보낼 때의 원문·번역문을 기억하고,
 * 결과는 지금 초안이 그때와 같을 때만 채운다(applyStudioDialogueOcrTranslations) — 고친 원문에 예전 원문의 번역이
 * 붙거나, 그사이 사람이 쓴 번역문이 조용히 덮이지 않는다. 채운 번역문은 번역한 대상 로케일을 함께 기억한다.
 */
import type { DialogueBatchItem } from "./studio-dialogue-batch";
import {
  applyOcrTranslationResults,
  ocrDraftsNeedingTranslation,
  type OcrImportDraft,
} from "./studio-dialogue-ocr-import";

/** 번역 실행부에 넘기는 OCR 덮어쓰기 인자. */
export interface StudioDialogueOcrTranslateRequest {
  /** 보낼 초안(미번역만). 실행부는 캔버스 대사 대신 이 목록을 청크로 나눠 보낸다. */
  readonly items: readonly DialogueBatchItem[];
  /** 보낼 초안이 없을 때 실행부가 보여 줄 오류 문구. */
  readonly nothingMessage: string;
  /**
   * 청크가 끝나면 모은 결과(초안 id → 번역문)와 번역한 대상 로케일을 받는다. 뒤 청크가 실패하거나 협업 잠금으로
   * 멈추면 그때까지 정산한 청크의 결과만 받는다.
   */
  onCollected(results: ReadonlyMap<string, string>, locale: string): void;
}

/**
 * 아직 번역이 없는 초안을 번역 실행부의 항목 형태로 바꾼다. 고르는 기준은
 * ocrDraftsNeedingTranslation과 같고(미번역만), 같은 id는 한 번만 보낸다 — 결과는 id로 다시 채우므로
 * 같은 id의 초안은 같은 번역을 받는다. 초안은 캔버스 요소가 아니므로 숨김·잠금이 없고, 말풍선으로
 * 들어갈 대사라 elType은 "bubble"이다.
 */
export function ocrDraftsToTranslationItems(drafts: readonly OcrImportDraft[]): DialogueBatchItem[] {
  const draftById = new Map<string, OcrImportDraft>();
  for (const draft of drafts) {
    if (draft.translation === null && !draftById.has(draft.id)) draftById.set(draft.id, draft);
  }
  const sent = new Set<string>();
  const items: DialogueBatchItem[] = [];
  for (const { id, text } of ocrDraftsNeedingTranslation(drafts)) {
    const draft = draftById.get(id);
    if (!draft || sent.has(id)) continue;
    sent.add(id);
    items.push({
      id,
      pageId: draft.pageId,
      pageIndex: draft.pageIndex,
      elType: "bubble",
      text,
      hidden: false,
      locked: false,
    });
  }
  return items;
}

/** 받은 번역 하나와, 요청할 때 그 초안의 원문·번역문(지금 초안이 이와 같을 때만 채운다). */
export interface StudioDialogueOcrTranslationResult {
  /** 받은 번역문. */
  readonly text: string;
  /** 보낸 원문. */
  readonly sourceText: string;
  /** 보낼 때의 번역문(미번역이면 null). */
  readonly translation: string | null;
}

export interface CreateStudioDialogueOcrTranslateRequestOptions {
  /** 보낼 초안이 없을 때의 문구(예: studio.dialogueOcr.translate.nothing 키의 문구). */
  readonly nothingMessage: string;
  /** 요청한 초안의 결과만, 보낼 때의 원문·번역문과 함께 받는다(실행부가 돌려준 다른 id는 걸러진다). */
  onCollected(results: ReadonlyMap<string, StudioDialogueOcrTranslationResult>, locale: string): void;
}

/**
 * 초안 목록으로 번역 요청을 만든다. 결과는 이 요청에 담은 id만 남겨, 보낼 때의 원문·번역문과 함께 넘긴다 — 요청
 * 뒤에 초안이 바뀌어도 보내지 않은 초안이나 그사이 고친 초안에 번역이 들어가지 않는다
 * (applyOcrTranslationResults와 같은 "요청한 것만" 태도, 채우기는 applyStudioDialogueOcrTranslations).
 */
export function createStudioDialogueOcrTranslateRequest(
  drafts: readonly OcrImportDraft[],
  options: CreateStudioDialogueOcrTranslateRequestOptions
): StudioDialogueOcrTranslateRequest {
  const items = ocrDraftsToTranslationItems(drafts);
  const sentById = new Map(items.map((item) => [item.id, item.text]));
  return {
    items,
    nothingMessage: options.nothingMessage,
    onCollected(results, locale) {
      const kept = new Map<string, StudioDialogueOcrTranslationResult>();
      for (const [id, text] of results) {
        const sourceText = sentById.get(id);
        if (sourceText !== undefined) kept.set(id, { text, sourceText, translation: null });
      }
      options.onCollected(kept, locale);
    },
  };
}

/**
 * 받은 번역을 초안에 채운다(번역 로케일 = locale). 원문·번역문이 보낼 때와 같은 초안만 채우고, 그사이 사람이 고친
 * 초안(원문을 고쳤거나 번역문을 직접 쓴 초안)은 건드리지 않는다. 채울 것이 없으면 입력 배열을 그대로 돌려준다.
 */
export function applyStudioDialogueOcrTranslations(
  drafts: readonly OcrImportDraft[],
  results: ReadonlyMap<string, StudioDialogueOcrTranslationResult>,
  locale: string
): readonly OcrImportDraft[] {
  const unchanged = new Map<string, string>();
  for (const draft of drafts) {
    const result = results.get(draft.id);
    if (result && draft.sourceText === result.sourceText && draft.translation === result.translation) {
      unchanged.set(draft.id, result.text);
    }
  }
  return applyOcrTranslationResults(drafts, unchanged, locale);
}
