/** 대사의 언어를 바꾸고 번역한 대사를 요소에 넣는다. 번역을 요청하는 글은 `studio-dialogue-translate.ts`가 만든다. */

import { isDialogueElement, type DialoguePageLike } from "./studio-dialogue-batch";
import { SOURCE_LOCALE } from "./studio-dialogue-source-locale";

export interface LocalePreset {
  code: string;
  label: string;
}

/** UI 드롭다운의 기본 제시 목록 — 자유 입력(커스텀 코드)도 항상 허용한다(select+직접입력 병행,
 *  studio-ai-client.ts 의 imageModel/textModel 자유 텍스트 입력과 동일 관례). */
export const DIALOGUE_LOCALE_PRESETS: LocalePreset[] = [
  { code: "en", label: "영어" },
  { code: "ja", label: "일본어" },
  { code: "zh-Hans", label: "중국어(간체)" },
  { code: "zh-Hant", label: "중국어(번체)" },
  { code: "es", label: "스페인어" },
  { code: "th", label: "태국어" },
  { code: "id", label: "인도네시아어" },
  { code: "fr", label: "프랑스어" },
];

// ── 데이터 모델 ───────────────────────────────────────────────────────────

/** elementId → localeCode(SOURCE_LOCALE 포함) → 텍스트. PageState.dialogueI18n 에 그대로 저장. */
export type DialogueLocaleMap = Record<string, Record<string, string>>;

/** studio-dialogue-batch.DialoguePageLike + 번역 저장소. StudioPage 의 PageState 가 구조적으로
 *  만족한다(dialogueI18n? 필드 하나만 추가하면 캐스팅 없이 대입 가능). */
export interface DialogueTranslatePageLike extends DialoguePageLike {
  dialogueI18n?: DialogueLocaleMap;
}

/** 생성 결과 1건 — 어느 페이지 소속인지 함께 들고 있어 applyDialogueTranslations 가 페이지를
 *  다시 찾아 순회하지 않아도 된다(collectDialogueItems 결과의 pageId 를 그대로 흘려보냄). */
export interface DialogueTranslationResultItem {
  id: string;
  pageId: string;
  text: string;
}

// ── 병합·전환(순수, 입력 배열 불변 — studio-dialogue-batch.ts 와 동일 규율) ─

/**
 * 번역 결과를 페이지의 dialogueI18n 에 병합한다. 대상 요소에 dialogueI18n 엔트리가 아직 없으면
 * 이 요소의 **현재 el.text**(호출 시점 캔버스 텍스트, 즉 원문)를 SOURCE_LOCALE 로 함께 시딩한다
 * (그래야 나중에 "원문 보기"가 항상 가능 — 첫 번역 그 순간의 원문만 스냅샷하면 충분). el.text 자체는
 * 바꾸지 않는다(활성 로케일 전환은 별도 단계 — switchDialogueLocale). 변경 없는 페이지는 참조 유지.
 */
export function applyDialogueTranslations<P extends DialogueTranslatePageLike>(
  pages: readonly P[],
  results: readonly DialogueTranslationResultItem[],
  locale: string
): readonly P[] {
  if (results.length === 0) return pages;

  const textByPageEl = new Map<string, Map<string, string>>();
  for (const r of results) {
    let byEl = textByPageEl.get(r.pageId);
    if (!byEl) {
      byEl = new Map();
      textByPageEl.set(r.pageId, byEl);
    }
    byEl.set(r.id, r.text);
  }

  let changed = false;
  const next = pages.map((page): P => {
    const textById = textByPageEl.get(page.id);
    if (!textById || textById.size === 0) return page;

    let pageChanged = false;
    const dialogueI18n: DialogueLocaleMap = { ...(page.dialogueI18n ?? {}) };
    for (const el of page.elements) {
      const text = textById.get(el.id);
      if (text === undefined || !isDialogueElement(el)) continue;
      const existing = dialogueI18n[el.id];
      const alreadySeeded = existing?.[SOURCE_LOCALE] !== undefined;
      if (alreadySeeded && existing?.[locale] === text) continue; // 실질 변경 없음 — 참조 유지.
      dialogueI18n[el.id] = {
        ...existing,
        [SOURCE_LOCALE]: existing?.[SOURCE_LOCALE] ?? el.text, // 최초 1회만 원문 스냅샷.
        [locale]: text,
      };
      pageChanged = true;
    }
    if (!pageChanged) return page;
    changed = true;
    // dialogueI18n 은 DialogueTranslatePageLike 제약이 보장하는 필드만 덮어쓰므로, P 의 다른 필드는
    // 스프레드로 그대로 보존된다 — 제네릭 P 를 구체 타입으로 재구성했음을 여기서만 단언한다.
    return { ...page, dialogueI18n } as P;
  });
  return changed ? next : pages;
}

/**
 * 문서 전체에서 dialogueI18n[el.id]?.[locale] 이 있는 요소만 el.text 를 그 값으로 바꾼다.
 * **해당 로케일 번역이 없는 요소는 그대로 둔다**(부분 번역이 나머지를 빈 텍스트로 지우지 않음 —
 * 정직성 규약). locale===SOURCE_LOCALE 이면 원문으로 되돌리는 동작이 된다(대칭적으로 동일 함수).
 */
export function switchDialogueLocale<P extends DialogueTranslatePageLike>(
  pages: readonly P[],
  locale: string
): readonly P[] {
  let changed = false;
  const next = pages.map((page): P => {
    const dialogueI18n = page.dialogueI18n;
    if (!dialogueI18n) return page;

    let pageChanged = false;
    const elements = page.elements.map((el) => {
      if (!isDialogueElement(el)) return el;
      const text = dialogueI18n[el.id]?.[locale];
      if (text === undefined || el.text === text) return el;
      pageChanged = true;
      return { ...el, text };
    });
    if (!pageChanged) return page;
    changed = true;
    return { ...page, elements } as P;
  });
  return changed ? next : pages;
}
