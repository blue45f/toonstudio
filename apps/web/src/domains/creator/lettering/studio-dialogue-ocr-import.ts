/**
 * Studio Dialogue OCR Import — 외국어 회차 이미지에서 뽑은 대사(OCR 결과)를
 * "번역 초안 → 자동 배치 → 사람 검수 → 승인분만 캔버스 반영"까지 잇는 순수 코어.
 *
 * 왜 이 모듈이 따로 있어야 하는가
 * ------------------------------
 * 기존 번역 동선(studio-dialogue-translate.ts)은 "이미 캔버스에 있는 대사"를 AI 설정의
 * 텍스트 경로로 다른 언어로 옮기는 흐름이고, 검수(studio-dialogue-review.ts)는 적용된 번역의
 * 사후 대조다. 그런데 해외 작품을 들여오거나 이미지로만 남은 회차를 현지화할 때는
 * 출발점이 캔버스 요소가 아니라 **이미지 속 글자**다. OCR 결과(텍스트+위치+신뢰도)를
 * 받아 읽기 순서 초안으로 정리하고, 번역이 붙을 자리와 말풍선 배치까지 계산해
 * "검수 대기" 큐로 넘기는 진입 계층이 없었다.
 *
 * 이 모듈이 추가하는 것:
 *  · OCR 블록 정규화 — 빈 블록 제거, 줄 단위 공백 정리, 읽기 순서(위→아래 행 밴드,
 *    같은 행이면 왼쪽→오른쪽) 정렬, 신뢰도 정규화(0~1 밖·NaN은 "모름"=null).
 *    공급자가 말풍선 상자(container)와 말풍선 안/밖 구분(kind)을 주면 초안에 그대로 옮기고,
 *    주지 않으면 그 키 자체를 만들지 않는다(없는 정보를 지어내지 않는다).
 *  · 자동 배치 — 위치 박스가 있는 블록은 그 박스를(패널이 주어지면 패널 안으로
 *    클램프해) 그대로 쓰고, 박스가 없는 블록은 기존 자동 배치 코어
 *    (studio-bubble-auto-layout.ts의 autoLayoutBalloons)에 위임한다. 패널 크기를
 *    모르면 결정적 세로 쌓기(stack)로 대체하고 배치 출처를 초안에 그대로 남긴다.
 *  · 번역 연결점 — 번역이 필요한 초안을 기존 번역 코어의 입력 형태
 *    (DialogueTranslatableItem)로 내보내고, 결과(Map)를 다시 초안에 채운다.
 *    이 모듈은 네트워크를 호출하지 않는다 — 실제 번역 생성은 기존 studio-ai-client.ts의
 *    AI 설정의 텍스트 경로가 사용자 실행으로만 담당한다(비용 단계 분리).
 *  · 사람 검수 게이트 — 초안은 전부 "검수 대기"로 시작한다. 번역문을 고치면 검수
 *    상태는 자동으로 사라지고(고쳐진 문장을 예전 승인으로 통과시키지 않는다 —
 *    studio-dialogue-review.ts와 같은 정직성 규칙), 번역이 없는 초안은 승인할 수
 *    없다. OCR 원문을 고치면 그 원문으로 만든 번역과 검수도 함께 사라진다.
 *    번역문은 그 언어(번역 로케일)를 함께 기억하고(알 때만), 반영할 대상 로케일을 주면 다른 언어로 번역된
 *    초안은 넣지 않는다(other-locale — 영어 번역문을 일본어 자리에 넣지 않는다).
 *    캔버스 반영(buildOcrImportElements)은 승인된 초안만 완전한 말풍선 요소로 만들고
 *    (요소 모양은 studio-dialogue-ocr-element.ts, 호출부가 createElement로 바꿀 수 있다),
 *    나머지는 사유와 함께 blocked로 돌려준다(조용히 버리지 않는다).
 *
 * 정직성 규칙:
 *  · OCR이 읽지 못한 것은 지어내지 않는다. 빈 텍스트 블록은 초안이 되지 않고
 *    skippedEmpty로 셈만 남는다. 신뢰도가 없으면 null이지 1.0이 아니다.
 *  · 배치는 추정이면 추정이라고 말한다(placementSource). 패널을 모르는 상태의
 *    쌓기 배치를 "OCR 위치"처럼 보이지 않는다.
 *  · 배치 크기는 번역 전 원문 길이 기준 추정이다 — 번역문 길이가 달라지면 넘침은
 *    기존 현지화 QA(studio-localization-qa.ts)의 몫으로 남는다.
 *
 * 규칙(번역·검수 코어와 동일 규율):
 *  - Konva/DOM 의존 없음(전부 순수·결정적). 사용자 노출 문자열은 한글.
 *  - 입력 배열/객체는 절대 변형하지 않는다. 바뀐 초안·페이지만 새 객체로 만들고,
 *    바뀐 것이 하나도 없으면 입력 배열을 그대로(참조 동일) 돌려준다.
 */

import {
  autoLayoutBalloons,
  estimateBalloonSize,
  type AutoLayoutPanel,
} from "./studio-bubble-auto-layout";
import type { DialogueElementLike, DialoguePageLike } from "./studio-dialogue-batch";
import { createOcrImportBubbleElement } from "./studio-dialogue-ocr-element";
import type { DialogueReviewStatus } from "./studio-dialogue-review";
import type { DialogueTranslatableItem } from "./studio-dialogue-translate";

// ── 입력(OCR 공급자 결과 — 공급자는 이 모듈 밖에 있다) ─────────────────────

/** 글자 덩어리가 말풍선 안 글자인지(bubble-text), 말풍선 밖(그림 위) 글자인지(free-text). */
export type OcrTextBlockKind = "bubble-text" | "free-text";

/** OCR 블록 1건. box·container는 페이지 좌표(px) — 없는 공급자(텍스트만)도 허용한다. */
export interface OcrTextBlock {
  /** 공급자가 준 식별자. 없으면 페이지·순번으로 결정적으로 만든다. */
  id?: string;
  text: string;
  box?: { x: number; y: number; width: number; height: number };
  /** 0~1 인식 신뢰도. 없거나 숫자가 아니면 "모름"으로 다룬다. */
  confidence?: number;
  /** 글자를 둘러싼 말풍선 상자. 패널을 알면 box와 같은 규칙으로 패널 안에 클램프한다. */
  container?: { x: number; y: number; width: number; height: number };
  /** 말풍선 안/밖 구분. 공급자가 모르면 없다. */
  kind?: OcrTextBlockKind;
}

/** 페이지 1장의 OCR 입력. panel을 알면 박스 클램프·자동 배치에 쓰고, 모르면 쌓기 배치. */
export interface OcrPageInput {
  pageId: string;
  panel?: AutoLayoutPanel;
  blocks: readonly OcrTextBlock[];
}

export interface OcrImportOptions {
  /** 이 값보다 낮은 신뢰도는 lowConfidence로 표시한다. 기본 0.6. */
  lowConfidenceThreshold?: number;
  /** 읽기 순서 행 밴드 높이(px) — y를 이 값으로 나눈 몫이 같은 블록은 같은 행. 기본 24. */
  rowBandPx?: number;
  /** 박스 없는 블록의 크기 추정·자동 배치용 폰트 크기. 기본 24. */
  fontSize?: number;
}

// ── 초안 모델 ─────────────────────────────────────────────────────────────

export type OcrPlacementSource = "ocr-box" | "auto-layout" | "stacked" | "unplaced";

export interface OcrPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  source: OcrPlacementSource;
}

/** 검수 대기 번역 초안 1건. status가 없으면(null) 미검수다. */
export interface OcrImportDraft {
  readonly id: string;
  readonly pageId: string;
  /** 0 기준 페이지 순번(입력 페이지 순서). */
  readonly pageIndex: number;
  /** OCR 원문(정규화됨). */
  readonly sourceText: string;
  /** 번역문. 없으면 null = 미번역(빈 문자열로 채우지 않는다). */
  readonly translation: string | null;
  /**
   * 번역문의 언어(번역 로케일, dialogueI18n 키). 번역과 함께 로케일을 알려 준 경우에만 키가 있다 — AI 번역은
   * 요청한 대상 로케일, 손으로 고친 번역은 그때의 대상 로케일이다. 번역이 없으면 키도 없다.
   */
  readonly translationLocale?: string;
  /** 인식 신뢰도 0~1. 공급자가 주지 않았으면 null. */
  readonly confidence: number | null;
  /** 신뢰도가 임계 미만이라 사람이 원문을 특히 확인할 차례인지. */
  readonly lowConfidence: boolean;
  /** 자동 배치 결과. 배치할 수 없었으면 null이고 source 판정은 placementSource가 한다. */
  readonly placement: OcrPlacement | null;
  readonly placementSource: OcrPlacementSource;
  /** 검수 상태. null = 미검수. */
  readonly status: DialogueReviewStatus | null;
  /** 공급자가 준 말풍선 상자(패널 안으로 클램프). 공급자가 주지 않았으면 키 자체가 없다. */
  readonly container?: { x: number; y: number; width: number; height: number };
  /** 말풍선 안/밖. 공급자가 주지 않았으면 키 자체가 없다. */
  readonly kind?: OcrTextBlockKind;
}

// ── 정규화 헬퍼 ───────────────────────────────────────────────────────────

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** OCR 텍스트 정리 — 줄마다 공백을 접고 빈 줄을 버린다. 결과가 비면 빈 문자열. */
export function normalizeOcrText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

function normalizeConfidence(value: number | undefined): number | null {
  const n = finite(value);
  if (n === null) return null;
  return Math.min(1, Math.max(0, n));
}

/** 알려진 두 값만 받는다 — 그 밖의 값은 "모름"(키 없음)으로 다룬다. */
function normalizeKind(kind: unknown): OcrTextBlockKind | null {
  return kind === "bubble-text" || kind === "free-text" ? kind : null;
}

function normalizeBox(
  box: OcrTextBlock["box"],
  panel: AutoLayoutPanel | undefined
): { x: number; y: number; width: number; height: number } | null {
  if (!box) return null;
  const x = finite(box.x);
  const y = finite(box.y);
  const width = finite(box.width);
  const height = finite(box.height);
  if (x === null || y === null || width === null || height === null || width <= 0 || height <= 0) {
    return null;
  }
  if (!panel) return { x, y, width, height };
  const clampedWidth = Math.min(width, panel.w);
  const clampedHeight = Math.min(height, panel.h);
  return {
    x: Math.min(Math.max(x, panel.x), panel.x + panel.w - clampedWidth),
    y: Math.min(Math.max(y, panel.y), panel.y + panel.h - clampedHeight),
    width: clampedWidth,
    height: clampedHeight,
  };
}

// ── 초안 만들기(OCR → 읽기 순서 → 자동 배치 → 검수 대기) ───────────────────

export interface OcrImportBuildResult {
  drafts: OcrImportDraft[];
  /** 텍스트가 비어 초안이 되지 못한 블록 수(페이지 전체 합). */
  skippedEmpty: number;
}

/**
 * OCR 페이지 입력들을 검수 대기 초안 목록으로 만든다.
 * 순서는 페이지 입력 순서 → 페이지 안 읽기 순서(박스 있는 블록은 행 밴드→x,
 * 박스 없는 블록은 그 뒤에 입력 순서)다. 초안 id는 블록 id가 있으면 그것을,
 * 없으면 `${pageId}:ocr:${읽기 순서}`로 결정적으로 만든다.
 */
export function buildOcrImportDrafts(
  pages: readonly OcrPageInput[],
  options: OcrImportOptions = {}
): OcrImportBuildResult {
  const threshold = options.lowConfidenceThreshold ?? 0.6;
  const rowBandPx = Math.max(1, options.rowBandPx ?? 24);
  const fontSize = options.fontSize ?? 24;
  const drafts: OcrImportDraft[] = [];
  let skippedEmpty = 0;

  pages.forEach((pageInput, pageIndex) => {
    type Prepared = {
      block: OcrTextBlock;
      text: string;
      box: { x: number; y: number; width: number; height: number } | null;
      inputIndex: number;
    };
    const prepared: Prepared[] = [];
    pageInput.blocks.forEach((block, inputIndex) => {
      const text = normalizeOcrText(block.text);
      if (!text) {
        skippedEmpty += 1;
        return;
      }
      prepared.push({
        block,
        text,
        box: normalizeBox(block.box, pageInput.panel),
        inputIndex,
      });
    });

    const boxed = prepared
      .filter((p) => p.box !== null)
      .sort(
        (a, b) =>
          Math.floor((a.box?.y ?? 0) / rowBandPx) - Math.floor((b.box?.y ?? 0) / rowBandPx) ||
          (a.box?.x ?? 0) - (b.box?.x ?? 0) ||
          a.inputIndex - b.inputIndex
      );
    const unboxed = prepared.filter((p) => p.box === null);
    const ordered = [...boxed, ...unboxed];

    // 박스 없는 블록의 배치 — 패널을 알면 기존 자동 배치 코어, 모르면 결정적 쌓기.
    const placementById = new Map<string, OcrPlacement>();
    if (unboxed.length > 0) {
      if (pageInput.panel) {
        const result = autoLayoutBalloons(
          unboxed.map((p, i) => ({
            id: draftIdFor(pageInput.pageId, p.block, ordered.indexOf(p)),
            text: p.text,
            fontSize,
            order: i,
          })),
          [],
          pageInput.panel
        );
        for (const balloon of result.balloons) {
          placementById.set(balloon.id, {
            x: balloon.x,
            y: balloon.y,
            width: balloon.width,
            height: balloon.height,
            source: "auto-layout",
          });
        }
      } else {
        let cursorY = 24;
        for (const p of unboxed) {
          const id = draftIdFor(pageInput.pageId, p.block, ordered.indexOf(p));
          const size = estimateBalloonSize(p.text, fontSize);
          placementById.set(id, {
            x: 24,
            y: cursorY,
            width: size.width,
            height: size.height,
            source: "stacked",
          });
          cursorY += size.height + 12;
        }
      }
    }

    ordered.forEach((p, orderIndex) => {
      const id = draftIdFor(pageInput.pageId, p.block, orderIndex);
      const confidence = normalizeConfidence(p.block.confidence);
      const placement: OcrPlacement | null = p.box
        ? { ...p.box, source: "ocr-box" }
        : (placementById.get(id) ?? null);
      const container = normalizeBox(p.block.container, pageInput.panel);
      const kind = normalizeKind(p.block.kind);
      drafts.push({
        id,
        pageId: pageInput.pageId,
        pageIndex,
        sourceText: p.text,
        translation: null,
        confidence,
        lowConfidence: confidence !== null && confidence < threshold,
        placement,
        placementSource: p.box ? "ocr-box" : placement ? placement.source : "unplaced",
        status: null,
        // 공급자가 준 경우에만 키를 만든다(붙여넣기 초안의 모양은 예전 그대로).
        ...(container ? { container } : {}),
        ...(kind ? { kind } : {}),
      });
    });
  });

  return { drafts, skippedEmpty };
}

function draftIdFor(pageId: string, block: OcrTextBlock, orderIndex: number): string {
  return block.id && block.id.trim() ? block.id : `${pageId}:ocr:${orderIndex}`;
}

/**
 * 붙여넣은 평문(외부 OCR 도구 결과 등)을 블록 목록으로 바꾼다 — 빈 줄로 나뉜
 * 덩어리가 블록 하나, 덩어리 안 줄바꿈은 그대로 둔다. 위치·신뢰도는 없다
 * (지어내지 않는다 — 자동 배치가 추정으로 메운다).
 */
export function ocrBlocksFromPlainText(text: string): OcrTextBlock[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((chunk) => normalizeOcrText(chunk))
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => ({ text: chunk }));
}

// ── 번역 연결(기존 번역 코어와 같은 {id, text} 형태) ───────────────────────

/** 아직 번역이 없는 초안만 기존 번역 생성 입력 형태로 내보낸다. */
export function ocrDraftsNeedingTranslation(
  drafts: readonly OcrImportDraft[]
): DialogueTranslatableItem[] {
  return drafts
    .filter((draft) => draft.translation === null)
    .map((draft) => ({ id: draft.id, text: draft.sourceText }));
}

/** 번역문·번역 로케일을 바꾼 새 초안(검수 상태는 지운다). 로케일을 모르면 translationLocale 키를 만들지 않는다. */
function withTranslation(
  draft: OcrImportDraft,
  translation: string | null,
  translationLocale: string | undefined
): OcrImportDraft {
  const { translationLocale: _previousLocale, ...rest } = draft;
  return {
    ...rest,
    translation,
    status: null,
    ...(translation !== null && translationLocale !== undefined ? { translationLocale } : {}),
  };
}

/**
 * 번역 결과(id → 번역문)를 초안에 채운다. 요청하지 않은 id는 무시하고(환각 방어 —
 * parseTranslationResponse와 같은 태도), 공백뿐인 결과는 미번역으로 둔다.
 * locale을 주면 그 번역의 언어로 기억한다(translationLocale). 주지 않으면 번역문이 그대로일 때만 기억한 언어를
 * 두고, 번역문이 바뀌면 언어를 모르는 것으로 둔다(지어내지 않는다).
 * 번역문이나 그 언어가 실제로 바뀌면 그 초안의 검수 상태는 사라진다(미검수로 복귀).
 * 바뀐 것이 없으면 입력 배열을 그대로 돌려준다.
 */
export function applyOcrTranslationResults(
  drafts: readonly OcrImportDraft[],
  results: ReadonlyMap<string, string>,
  locale?: string
): readonly OcrImportDraft[] {
  if (results.size === 0) return drafts;
  let changed = false;
  const next = drafts.map((draft) => {
    const raw = results.get(draft.id);
    if (raw === undefined) return draft;
    const text = raw.trim() ? raw : null;
    const translationLocale =
      text === null ? undefined : (locale ?? (text === draft.translation ? draft.translationLocale : undefined));
    if (text === draft.translation && translationLocale === draft.translationLocale) return draft;
    changed = true;
    return withTranslation(draft, text, translationLocale);
  });
  return changed ? next : drafts;
}

/** 검수 화면에서 번역문 하나를 손으로 고친다(locale = 고칠 때의 대상 로케일) — applyOcrTranslationResults와 같은 규칙. */
export function setOcrDraftTranslation(
  drafts: readonly OcrImportDraft[],
  draftId: string,
  text: string,
  locale?: string
): readonly OcrImportDraft[] {
  return applyOcrTranslationResults(drafts, new Map([[draftId, text]]), locale);
}

/**
 * 검수 화면에서 OCR 원문 하나를 손으로 고친다(인식이 틀렸을 때). 원문이 바뀌면 그 원문으로 만든
 * 번역과 검수 판정은 더 이상 맞지 않으므로 둘 다 지운다(미번역·미검수 복귀 — 번역문 수정과 같은
 * 정직성 규칙). 줄 공백은 normalizeOcrText로 정리하고, 정리한 결과가 비면 무시한다(빈 초안은
 * 만들지 않는다). 인식 신뢰도는 인식기의 값이므로 그대로 둔다. 바뀐 것이 없으면 입력 배열을 그대로
 * 돌려준다.
 */
export function setOcrDraftSourceText(
  drafts: readonly OcrImportDraft[],
  draftId: string,
  text: string
): readonly OcrImportDraft[] {
  const sourceText = normalizeOcrText(text);
  if (!sourceText) return drafts;
  let changed = false;
  const next = drafts.map((draft) => {
    if (draft.id !== draftId || draft.sourceText === sourceText) return draft;
    changed = true;
    return withTranslation({ ...draft, sourceText }, null, undefined);
  });
  return changed ? next : drafts;
}

// ── 사람 검수 ─────────────────────────────────────────────────────────────

/**
 * 초안의 검수 상태를 남긴다. 번역이 없는 초안은 판정할 수 없다 — 그런 편집은
 * 조용히 무시해 입력 배열을 그대로 돌려준다(미번역의 "승인"은 없다,
 * studio-dialogue-review.ts의 setDialogueReviewStatus와 같은 규칙).
 * null이면 상태를 지운다(미검수 복귀).
 */
export function setOcrDraftReviewStatus(
  drafts: readonly OcrImportDraft[],
  draftId: string,
  status: DialogueReviewStatus | null
): readonly OcrImportDraft[] {
  let changed = false;
  const next = drafts.map((draft) => {
    if (draft.id !== draftId) return draft;
    if (status !== null && draft.translation === null) return draft;
    if (draft.status === status) return draft;
    changed = true;
    return { ...draft, status };
  });
  return changed ? next : drafts;
}

/** 검수 진척 요약 — 패널 머리말의 숫자. */
export function summarizeOcrImport(drafts: readonly OcrImportDraft[]): {
  total: number;
  translated: number;
  untranslated: number;
  approved: number;
  needsEdit: number;
  unreviewed: number;
  lowConfidence: number;
  unplaced: number;
} {
  let translated = 0;
  let approved = 0;
  let needsEdit = 0;
  let lowConfidence = 0;
  let unplaced = 0;
  for (const draft of drafts) {
    if (draft.lowConfidence) lowConfidence += 1;
    if (draft.placement === null) unplaced += 1;
    if (draft.translation === null) continue;
    translated += 1;
    if (draft.status === "approved") approved += 1;
    else if (draft.status === "needs-edit") needsEdit += 1;
  }
  return {
    total: drafts.length,
    translated,
    untranslated: drafts.length - translated,
    approved,
    needsEdit,
    unreviewed: translated - approved - needsEdit,
    lowConfidence,
    unplaced,
  };
}

/** 초안을 페이지 단위로 묶는다(연속된 같은 pageId를 한 그룹으로 — 패널 표시 전용). */
export function groupOcrDrafts(
  drafts: readonly OcrImportDraft[]
): { pageId: string; pageIndex: number; drafts: OcrImportDraft[] }[] {
  const groups: { pageId: string; pageIndex: number; drafts: OcrImportDraft[] }[] = [];
  for (const draft of drafts) {
    const last = groups[groups.length - 1];
    if (last && last.pageId === draft.pageId) last.drafts.push(draft);
    else groups.push({ pageId: draft.pageId, pageIndex: draft.pageIndex, drafts: [draft] });
  }
  return groups;
}

// ── 캔버스 반영(승인분만) ─────────────────────────────────────────────────

/** 반영이 막힌 사유. other-locale은 승인됐지만 반영할 대상 로케일과 다른 언어로 번역된 초안이다. */
export type OcrImportBlockReason =
  | "untranslated"
  | "unreviewed"
  | "needs-edit"
  | "unplaced"
  | "duplicate-id"
  | "other-locale";

export interface OcrImportBlocked {
  draftId: string;
  reason: OcrImportBlockReason;
}

/** 반영이 막힌 사유의 사용자 표시 문구. */
export const OCR_IMPORT_BLOCK_REASON_LABEL: Record<OcrImportBlockReason, string> = {
  untranslated: "아직 번역이 없어요",
  unreviewed: "아직 검수 승인이 없어요",
  "needs-edit": "수정 필요로 표시됐어요",
  unplaced: "배치 위치를 정하지 못했어요",
  "duplicate-id": "같은 id의 말풍선이 이미 있어요",
  "other-locale": "넣을 언어와 다른 언어로 번역됐어요",
};

/** 반영 판정 선택 사항. */
export interface OcrImportPlanOptions {
  /**
   * 반영할 번역 로케일. 주면 번역 로케일을 아는 초안 가운데 이와 다른 초안은 other-locale로 막는다(그 언어의
   * 번역문을 이 로케일 자리에 넣지 않는다). 없으면 로케일을 보지 않는다(예전 동작).
   */
  readonly targetLocale?: string;
}

/** 승인된 초안이 만들 새 말풍선 요소의 id — 초안 id와 충돌하지 않게 접두를 단다. */
export function ocrElementIdForDraft(draftId: string): string {
  return `ocr:${draftId}`;
}

/** 반영이 확정된 초안 — 번역문과 배치가 있고 승인됐다. */
export type OcrImportApprovedDraft = OcrImportDraft & {
  readonly translation: string;
  readonly placement: OcrPlacement;
  readonly status: "approved";
};

/** 이번 반영에 실제로 들어갈 초안 1건과 그 초안이 만들 요소 id. */
export interface OcrImportAcceptedDraft {
  readonly draft: OcrImportApprovedDraft;
  /** ocrElementIdForDraft(draft.id). */
  readonly elementId: string;
}

/** 승인 게이트를 통과했으면 좁힌 초안을, 아니면 막힌 사유를 돌려준다. */
function approveOcrDraft(draft: OcrImportDraft): OcrImportApprovedDraft | OcrImportBlockReason {
  const { translation, placement, status } = draft;
  if (translation === null) return "untranslated";
  if (status === "needs-edit") return "needs-edit";
  if (status !== "approved") return "unreviewed";
  if (placement === null) return "unplaced";
  return { ...draft, translation, placement, status };
}

/**
 * 이번 반영에 실제로 들어갈 초안을 정한다(요소는 만들지 않는다 — 순수 판정). 승인되지 않았거나
 * (미번역·미검수·수정 필요) 다른 언어로 번역됐거나(options.targetLocale을 줄 때) 배치·페이지·id가 막힌 초안은
 * 사유와 함께 blocked로 돌려준다. buildOcrImportElements가 이 결과 그대로 요소를 만들므로, 반영 전에 같은
 * 판정이 필요한 단계(예: 들어갈 초안의 원래 글자만 지우기)가 같은 options로 먼저 부를 수 있다.
 */
export function planOcrImportElements(
  pages: readonly DialoguePageLike[],
  drafts: readonly OcrImportDraft[],
  options: OcrImportPlanOptions = {}
): { accepted: OcrImportAcceptedDraft[]; blocked: OcrImportBlocked[] } {
  const accepted: OcrImportAcceptedDraft[] = [];
  const blocked: OcrImportBlocked[] = [];
  const acceptedIdsByPage = new Map<string, Set<string>>();

  for (const draft of drafts) {
    const approved = approveOcrDraft(draft);
    if (typeof approved === "string") {
      blocked.push({ draftId: draft.id, reason: approved });
      continue;
    }
    const locale = approved.translationLocale;
    if (options.targetLocale !== undefined && locale !== undefined && locale !== options.targetLocale) {
      blocked.push({ draftId: draft.id, reason: "other-locale" });
      continue;
    }
    const page = pages.find((candidate) => candidate.id === approved.pageId);
    if (!page) {
      blocked.push({ draftId: draft.id, reason: "unplaced" });
      continue;
    }
    const elementId = ocrElementIdForDraft(approved.id);
    const acceptedIds = acceptedIdsByPage.get(approved.pageId) ?? new Set<string>();
    if (acceptedIds.has(elementId) || page.elements.some((el) => el.id === elementId)) {
      blocked.push({ draftId: draft.id, reason: "duplicate-id" });
      continue;
    }
    acceptedIds.add(elementId);
    acceptedIdsByPage.set(approved.pageId, acceptedIds);
    accepted.push({ draft: approved, elementId });
  }
  return { accepted, blocked };
}

export interface BuildOcrImportElementsOptions<E extends DialogueElementLike = DialogueElementLike>
  extends OcrImportPlanOptions {
  /**
   * 승인된 초안 하나를 캔버스 요소로 만든다(elementId = ocrElementIdForDraft 결과). 없으면 자동 배치
   * 자리에 보이는 speech 말풍선(text = 번역문)을 만든다. 돌려준 요소의 id는 elementId로 맞춘다
   * (중복 검사와 같은 id여야 문서에 같은 id가 두 번 들어가지 않는다).
   */
  createElement?(draft: OcrImportApprovedDraft, elementId: string): E;
}

/**
 * 승인된 초안만 새 말풍선 요소로 만들어 해당 페이지 끝에 덧붙인다.
 * 승인되지 않았거나(미번역·미검수·수정 필요) 배치·id가 막힌 초안은 blocked로
 * 사유와 함께 돌려준다 — 하나라도 반영되면 새 페이지 배열, 아니면 입력 그대로.
 * 기본 요소는 완전한 BubbleEl(보이는 speech 말풍선, 꼬리 없음)이고 text는 번역문이다
 * (원문은 요소가 아니라 초안에 남는다). createElement로 요소 모양을 바꿀 수 있다.
 */
export function buildOcrImportElements<P extends DialoguePageLike>(
  pages: readonly P[],
  drafts: readonly OcrImportDraft[],
  options: BuildOcrImportElementsOptions<P["elements"][number]> = {}
): { pages: readonly P[]; imported: number; blocked: OcrImportBlocked[] } {
  const { accepted, blocked } = planOcrImportElements(
    pages,
    drafts,
    options.targetLocale === undefined ? {} : { targetLocale: options.targetLocale }
  );
  if (accepted.length === 0) return { pages, imported: 0, blocked };

  const elementsByPage = new Map<string, DialogueElementLike[]>();
  for (const { draft, elementId } of accepted) {
    const created: DialogueElementLike = options.createElement
      ? options.createElement(draft, elementId)
      : createOcrImportBubbleElement({ id: elementId, draft });
    const list = elementsByPage.get(draft.pageId) ?? [];
    list.push(created.id === elementId ? created : { ...created, id: elementId });
    elementsByPage.set(draft.pageId, list);
  }

  let imported = 0;
  const next = pages.map((page): P => {
    const additions = elementsByPage.get(page.id);
    if (!additions || additions.length === 0) return page;
    imported += additions.length;
    // 새 요소는 P의 요소 형태(createElement 반환형)이거나 완전한 BubbleEl이다 — 제네릭 P를 다시
    // 조립했음을 여기서만 단언한다(studio-dialogue-translate.ts의 병합과 같은 관례).
    return { ...page, elements: [...page.elements, ...additions] } as P;
  });
  return { pages: next, imported, blocked };
}
