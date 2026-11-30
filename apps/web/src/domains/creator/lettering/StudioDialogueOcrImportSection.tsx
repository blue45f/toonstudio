/**
 * Studio Dialogue OCR Import Section — 이미지 속 대사를 번역 초안으로 받아 "읽기 → 번역 → 사람 검수 → 승인분만
 * 캔버스 반영"을 한 화면에서 끝내는 섹션. 대사 번역 패널의 다섯 번째 화면(E)이다.
 *
 * 초안은 두 길로 들어온다:
 *  · 기기 안 읽기(device가 있을 때) — 상태 훅(useStudioDialogueOcrImport.ts)이 그림을 브라우저 안에서 읽어 초안을
 *    만들고, 읽은 글자만 무료 텍스트 AI로 번역하며, 반영할 때 원래 글자를 지우고 번역문을 넣는다. 그 컨트롤은
 *    StudioDialogueOcrDeviceControls.tsx가 그리고, 이 섹션은 흐름 순서대로 자리만 잡는다.
 *  · 붙여넣기 — 외부 OCR 도구의 결과를 붙여 넣으면 순수 코어(studio-dialogue-ocr-import.ts)가 읽기 순서·자동
 *    배치까지 끝낸 검수 대기 초안을 만든다. device가 없으면 이 길만 있는 예전 화면이다.
 * 상태·문서 변경은 전부 콜백으로 위임하고, 이 컴포넌트는 붙여넣기 입력과 행 단위 편집 초안(번역문·원문)만 든다.
 * 초안 묶음이 바뀌면(다시 읽기·버리기) 사라진 초안의 편집 중 글도 버린다.
 *
 * 배치: 요약부터 초안 목록과 반영 설정(권리 확인·백업)까지 한 스크롤 영역에 두고, 반영 버튼과 그 알림만 아래 띠에
 * 고정한다. 스크롤 영역은 8rem 밑으로 줄지 않고 그보다 좁아지면 섹션 전체가 스크롤된다. 낮은 창(높이 32rem 이하,
 * 200% 확대 포함)에서는 띠도 함께 스크롤해 어느 컨트롤도 잘리지 않는다.
 *
 * 없는 데이터는 지어내지 않는다: 신뢰도가 없으면 배지를 그리지 않고, 배치 출처(OCR 위치/자동 배치/쌓기 추정)와
 * 말풍선 안/밖은 알려진 때만 행마다 보인다. 승인되지 않은 초안은 반영 버튼이 세지 않으며, 반영에서 막힌 초안은
 * 돌려받은 사유를 보여 준다. 넣을 언어와 다른 언어로 번역된 초안에는 그 언어를 붙인다. 원문·번역문에는 lang을
 * 달아 화면 읽기 프로그램이 그 언어의 음성으로 읽게 한다. 문구는 studio.dialogueOcr.* 키(studio-dialogue-ocr-i18n.ts)로만 쓴다.
 */
import { Check, PencilLine, TriangleAlert, X } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { studioDialogueOcrLangTag, studioDialogueOcrTextLang, useStudioDialogueOcrFormat } from "./studio-dialogue-ocr-format";
import {
  groupOcrDrafts,
  ocrBlocksFromPlainText,
  ocrElementIdForDraft,
  summarizeOcrImport,
  OCR_IMPORT_BLOCK_REASON_LABEL,
  type OcrImportBlockReason,
  type OcrImportBlocked,
  type OcrImportDraft,
  type OcrPageInput,
  type OcrPlacementSource,
  type OcrTextBlockKind,
} from "./studio-dialogue-ocr-import";
import type { DialogueReviewStatus } from "./studio-dialogue-review";
import { localeLabel } from "./studio-dialogue-translate";
import {
  StudioDialogueOcrDeviceControls,
  StudioDialogueOcrDeviceImportControls,
  StudioDialogueOcrDeviceImportOptions,
  StudioDialogueOcrDeviceTranslateControls,
} from "./StudioDialogueOcrDeviceControls";
import type { StudioDialogueOcrDeviceState } from "./useStudioDialogueOcrImport";

import { cx } from "@/shared/lib/cx";
import { useT } from "@/shared/lib/i18n";

import "./studio-dialogue-ocr-i18n";

export type StudioDialogueOcrImportSectionProps = {
  /** 페이지 선택지(붙여넣기 대상). 요소 id가 있으면 "캔버스에 넣음" 표시에도 쓴다(device가 없을 때). */
  pages: readonly { readonly id: string; readonly elements?: readonly { readonly id: string }[] }[];
  /** 검수 대기 초안. null이면 아직 OCR 입력을 받지 않은 상태다. */
  drafts: readonly OcrImportDraft[] | null;
  /** 초안을 만들 때 비어 버려진 블록 수(마지막 읽기·붙여넣기 결과). */
  skippedEmpty?: number;
  /** 지난 반영에서 막힌 초안과 사유. */
  blocked?: readonly OcrImportBlocked[];
  /** 붙여넣은 OCR 결과로 초안을 만든다(같은 페이지의 예전 붙여넣기 초안은 호스트 판단으로 교체). */
  onBuildDrafts: (input: OcrPageInput) => void;
  /** 행 단위 번역문 저장 — 호스트가 초안 상태를 갱신한다(검수 상태는 코어가 되돌린다). */
  onTranslationChange: (draftId: string, text: string) => void;
  /** 승인/수정 필요 판정 — null은 미검수 복귀. */
  onReviewChange: (draftId: string, status: DialogueReviewStatus | null) => void;
  /** 승인된 초안만 캔버스에 반영한다(device가 있으면 device.onImport와 같은 함수). */
  onImportApproved: () => void;
  /** 기기 안 읽기·번역·반영 컨트롤. 없으면 붙여넣기만 있는 화면이다. */
  device?: StudioDialogueOcrDeviceState;
};

type Copy = readonly [key: string, ko: string];

const PLACEMENT_COPY: Readonly<Record<OcrPlacementSource, Copy>> = {
  "ocr-box": ["studio.dialogueOcr.placement.ocrBox", "OCR 위치"],
  "auto-layout": ["studio.dialogueOcr.placement.autoLayout", "자동 배치"],
  stacked: ["studio.dialogueOcr.placement.stacked", "쌓기 추정"],
  unplaced: ["studio.dialogueOcr.placement.unplaced", "배치 없음"],
};

const KIND_COPY: Readonly<Record<OcrTextBlockKind, Copy>> = {
  "bubble-text": ["studio.dialogueOcr.kind.bubbleText", "말풍선 안"],
  "free-text": ["studio.dialogueOcr.kind.freeText", "말풍선 밖"],
};

/** 막힌 사유의 키 — 한국어 폴백은 코어의 OCR_IMPORT_BLOCK_REASON_LABEL과 짝을 이룬다. */
const BLOCK_REASON_KEYS: Readonly<Record<OcrImportBlockReason, string>> = {
  untranslated: "studio.dialogueOcr.blockReason.untranslated",
  unreviewed: "studio.dialogueOcr.blockReason.unreviewed",
  "needs-edit": "studio.dialogueOcr.blockReason.needsEdit",
  unplaced: "studio.dialogueOcr.blockReason.unplaced",
  "duplicate-id": "studio.dialogueOcr.blockReason.duplicateId",
  "other-locale": "studio.dialogueOcr.blockReason.otherLocale",
};

function draftStatusCopy(draft: OcrImportDraft): Copy {
  if (draft.translation === null) return ["studio.dialogueOcr.status.untranslated", "미번역"];
  if (draft.status === "approved") return ["studio.dialogueOcr.status.approved", "승인"];
  if (draft.status === "needs-edit") return ["studio.dialogueOcr.status.needsEdit", "수정 필요"];
  return ["studio.dialogueOcr.status.unreviewed", "미검수"];
}

/** device가 없을 때의 "캔버스에 넣음" — 그 페이지에 `ocr:<초안 id>` 요소가 있는 초안. */
function importedDraftIdsFromPages(
  pages: StudioDialogueOcrImportSectionProps["pages"],
  drafts: readonly OcrImportDraft[] | null,
): ReadonlySet<string> {
  const imported = new Set<string>();
  if (!drafts || drafts.length === 0) return imported;
  const elementIdsByPage = new Map(pages.map((page) => [page.id, new Set((page.elements ?? []).map((el) => el.id))]));
  for (const draft of drafts) {
    if (elementIdsByPage.get(draft.pageId)?.has(ocrElementIdForDraft(draft.id))) imported.add(draft.id);
  }
  return imported;
}

/** 아직 있는 초안의 편집 중 글만 남긴다(바뀐 것이 없으면 같은 표). */
function keepLiveEdits(edits: ReadonlyMap<string, string>, liveIds: ReadonlySet<string>): ReadonlyMap<string, string> {
  const kept = [...edits].filter(([draftId]) => liveIds.has(draftId));
  return kept.length === edits.size ? edits : new Map(kept);
}

const statusBadgeClass = (draft: OcrImportDraft) =>
  cx(
    "shrink-0 rounded-full border px-1.5 py-px text-[0.7rem] font-semibold",
    draft.translation === null
      ? "border-line bg-card text-fg-3"
      : draft.status === "approved"
        ? "border-good/40 bg-good/10 text-good"
        : draft.status === "needs-edit"
          ? "border-warn/40 bg-warn/10 text-warn"
          : "border-line bg-card text-fg-2"
  );

const ACTION_BASE = cx(
  "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border px-2.5 text-[0.7rem] font-semibold transition-colors",
  "disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
);
const SECONDARY_ACTION_CLASS = cx(ACTION_BASE, "border-line bg-card text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING);
// 고대비 선호(어두운 테마)에서는 accent 글자가 accent-soft 면 위에서 4.5:1에 못 미쳐 글자만 fg로 올린다.
const PRIMARY_ACTION_CLASS = cx(ACTION_BASE, "border-accent/40 bg-accent-soft text-accent contrast-more:text-fg", STUDIO_FOCUS_RING);
const statusButtonClass = (active: boolean) =>
  cx(ACTION_BASE, active ? "border-accent/40 bg-accent-soft text-accent contrast-more:text-fg" : "border-line bg-card text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING);
const FIELD_CLASS = cx(
  "w-full resize-y rounded-lg border border-line bg-panel px-2 py-1.5 text-xs leading-relaxed text-fg placeholder:text-fg-3",
  STUDIO_FOCUS_RING,
);
const SELECT_CLASS = cx("min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg", STUDIO_FOCUS_RING);
const BADGE_CLASS = "shrink-0 rounded-full border px-1.5 py-px text-[0.7rem] font-semibold";
/** 낮은 창(높이 32rem 이하)에서는 스크롤 영역을 풀어 반영 띠까지 섹션 하나로 스크롤한다. */
const SHORT_VIEWPORT_FLAT = "[@media(max-height:32rem)]:min-h-0 [@media(max-height:32rem)]:flex-none [@media(max-height:32rem)]:overflow-visible";

export function StudioDialogueOcrImportSection({
  pages,
  drafts,
  skippedEmpty = 0,
  blocked = [],
  onBuildDrafts,
  onTranslationChange,
  onReviewChange,
  onImportApproved,
  device,
}: StudioDialogueOcrImportSectionProps) {
  const t = useT();
  const format = useStudioDialogueOcrFormat();
  const tc = ([key, ko]: Copy) => t(key, ko);
  const baseId = useId();
  const pasteId = `${baseId}-paste`;
  const pastePageSelectId = `${baseId}-page`;
  const [pasteText, setPasteText] = useState("");
  const [pastePageId, setPastePageId] = useState<string | null>(null);
  const [editDrafts, setEditDrafts] = useState<ReadonlyMap<string, string>>(new Map());
  // 열려 있는 원문 편집기(초안 id → 고치는 중인 원문). 저장·취소하면 닫고 "원문 고치기" 버튼으로 초점을 돌려준다.
  const [sourceEdits, setSourceEdits] = useState<ReadonlyMap<string, string>>(new Map());
  const sourceToggleButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusSourceEditorOf = useRef<string | null>(null);

  // 초안 묶음이 바뀌면(다시 읽기·버리기) 사라진 초안의 편집 중 글을 버린다 — 버린 뒤 같은 id가 다시 쓰여도 남지 않게.
  const draftIdsKey = (drafts ?? []).map((draft) => draft.id).join("\n");
  const [editIdsKey, setEditIdsKey] = useState(draftIdsKey);
  if (editIdsKey !== draftIdsKey) {
    setEditIdsKey(draftIdsKey);
    const liveIds = new Set((drafts ?? []).map((draft) => draft.id));
    setEditDrafts((prev) => keepLiveEdits(prev, liveIds));
    setSourceEdits((prev) => keepLiveEdits(prev, liveIds));
  }

  const targetPageId =
    pastePageId && pages.some((page) => page.id === pastePageId)
      ? pastePageId
      : (pages[0]?.id ?? null);

  const summary = useMemo(
    () =>
      drafts
        ? summarizeOcrImport(drafts)
        : {
            total: 0,
            translated: 0,
            untranslated: 0,
            approved: 0,
            needsEdit: 0,
            unreviewed: 0,
            lowConfidence: 0,
            unplaced: 0,
          },
    [drafts]
  );
  const groups = useMemo(() => (drafts ? groupOcrDrafts(drafts) : []), [drafts]);
  const blockedById = useMemo(
    () => new Map(blocked.map((entry) => [entry.draftId, entry.reason])),
    [blocked]
  );
  const pasteBlockCount = useMemo(() => ocrBlocksFromPlainText(pasteText).length, [pasteText]);
  const hasDevice = device !== undefined;
  const pageImportedIds = useMemo(
    () => (hasDevice ? null : importedDraftIdsFromPages(pages, drafts)),
    [hasDevice, pages, drafts]
  );
  const importedIds = device?.importedDraftIds ?? pageImportedIds;
  const hasDrafts = drafts !== null && drafts.length > 0;
  // 번역문을 넣을 언어 — 기기 화면에서만 안다(붙여넣기만 있는 화면은 초안이 기억한 언어만 쓴다).
  const targetLocale = device?.importer.locale;
  const canBuild = targetPageId !== null && pasteBlockCount > 0;
  const carried = device?.carryOver.carried ?? 0;
  const dropped = device?.carryOver.dropped ?? 0;

  const setDraft = (draftId: string, text: string | null) => {
    setEditDrafts((prev) => {
      const next = new Map(prev);
      if (text === null) next.delete(draftId);
      else next.set(draftId, text);
      return next;
    });
  };
  const setSourceEdit = (draftId: string, text: string | null) => {
    setSourceEdits((prev) => {
      const next = new Map(prev);
      if (text === null) next.delete(draftId);
      else next.set(draftId, text);
      return next;
    });
  };
  const closeSourceEdit = (draftId: string) => {
    setSourceEdit(draftId, null);
    sourceToggleButtons.current.get(draftId)?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      <div data-ocr-drafts-scroll="" className={cx("min-h-32 flex-1 overflow-y-auto overscroll-contain", SHORT_VIEWPORT_FLAT)}>
        <div className="space-y-1.5 border-b border-line/60 px-3 py-2">
          <p className="text-[0.7rem] leading-relaxed text-fg-2" role="status">
            {drafts === null
              ? device
                ? t("studio.dialogueOcr.summary.empty", "이미지에서 글자를 읽거나 읽은 대사를 붙여 넣으면 읽기 순서대로 검수 대기 초안이 만들어져요.")
                : t("studio.dialogueOcr.summary.emptyPaste", "이미지에서 읽은 대사를 붙여 넣으면 읽기 순서대로 검수 대기 초안이 만들어져요.")
              : t("studio.dialogueOcr.summary.counts", summary, "초안 {total} · 번역 {translated} · 승인 {approved} · 수정 필요 {needsEdit} · 미검수 {unreviewed} · 미번역 {untranslated}")}
            {drafts !== null && summary.lowConfidence > 0 ? (
              <span className="font-semibold text-warn">
                {" "}
                {t("studio.dialogueOcr.summary.lowConfidence", { count: summary.lowConfidence }, "· 인식 신뢰도 낮음 {count}")}
              </span>
            ) : null}
            {drafts !== null && summary.unplaced > 0 ? (
              <span className="font-semibold text-warn">
                {" "}
                {t("studio.dialogueOcr.summary.unplaced", { count: summary.unplaced }, "· 배치 없음 {count}")}
              </span>
            ) : null}
          </p>
          <p className="text-[0.7rem] leading-relaxed text-fg-3">
            {t("studio.dialogueOcr.note.reviewReset", "번역문이나 원문을 고치면 그 초안은 미검수로 돌아가요. 캔버스에는 승인된 초안만 들어가요.")}
          </p>
        </div>

        <div className="space-y-3 px-3 py-2.5">
          {device ? <StudioDialogueOcrDeviceControls device={device} /> : null}

          <div className="space-y-1.5 rounded-lg border border-line bg-card px-2.5 py-2.5">
            <label className="block text-[0.7rem] font-medium text-fg-2" htmlFor={pasteId}>
              {t("studio.dialogueOcr.paste.label", "OCR 결과 붙여넣기 (빈 줄로 대사 구분)")}
            </label>
            <div className="flex items-center gap-1.5">
              <label className="text-[0.7rem] text-fg-2" htmlFor={pastePageSelectId}>
                {t("studio.dialogueOcr.paste.page", "넣을 페이지")}
              </label>
              <select
                id={pastePageSelectId}
                value={targetPageId ?? ""}
                onChange={(e) => setPastePageId(e.target.value)}
                className={SELECT_CLASS}
              >
                {pages.map((page, index) => (
                  <option key={page.id} value={page.id}>
                    {t("studio.dialogueOcr.paste.pageOption", { n: index + 1 }, "{n}페이지")}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              id={pasteId}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              placeholder={t("studio.dialogueOcr.paste.placeholder", "첫 번째 대사\n\n두 번째 대사")}
              className={FIELD_CLASS}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[0.7rem] text-fg-3">
                {pasteBlockCount > 0
                  ? t("studio.dialogueOcr.paste.count", { count: pasteBlockCount }, "{count}개 대사로 나뉘어요. 위치 정보가 없어 자동 배치로 추정해요.")
                  : t("studio.dialogueOcr.paste.hint", "OCR 도구에서 복사한 텍스트를 그대로 붙여 넣으세요.")}
              </span>
              <button
                type="button"
                aria-disabled={!canBuild}
                onClick={() => {
                  if (!canBuild || targetPageId === null) return;
                  onBuildDrafts({
                    pageId: targetPageId,
                    blocks: ocrBlocksFromPlainText(pasteText),
                  });
                  setPasteText("");
                }}
                className={cx(PRIMARY_ACTION_CLASS, "shrink-0")}
              >
                {t("studio.dialogueOcr.paste.build", "검수 대기 초안 만들기")}
              </button>
            </div>
          </div>

          {skippedEmpty > 0 ? (
            <p className="text-[0.7rem] text-fg-3">
              {t("studio.dialogueOcr.skippedEmpty", { count: skippedEmpty }, "글자가 없거나 잡음으로 보인 덩어리 {count}개는 초안에서 뺐어요.")}
            </p>
          ) : null}

          {device ? (
            <div role="status" aria-live="polite" aria-atomic="true" className={cx("space-y-0.5 text-[0.7rem] leading-relaxed", carried === 0 && dropped === 0 && "sr-only")}>
              {carried > 0 ? (
                <p className="text-fg-3">{t("studio.dialogueOcr.result.carriedOver", { count: format.integer(carried) }, "예전 초안 {count}개에서 번역과 검수를 이어받았어요.")}</p>
              ) : null}
              {dropped > 0 ? (
                <p className="font-semibold text-warn">{t("studio.dialogueOcr.result.dropped", { count: format.integer(dropped) }, "예전 초안 {count}개는 같은 글자를 찾지 못해 번역과 검수를 옮기지 못했어요. 새 초안을 확인해 주세요.")}</p>
              ) : null}
            </div>
          ) : null}

          {device && hasDrafts ? <StudioDialogueOcrDeviceTranslateControls device={device} /> : null}

          {drafts !== null && drafts.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-2 py-4 text-center text-xs leading-relaxed text-fg-3">
              {t("studio.dialogueOcr.empty", "읽을 수 있는 대사가 없었어요.")}
            </p>
          ) : null}

          {groups.map((group, groupIndex) => (
            <section key={group.pageId} aria-label={t("studio.dialogueOcr.page.groupLabel", { n: group.pageIndex + 1 }, "{n}페이지 OCR 초안")}>
              <p className="mb-1 text-[0.7rem] font-semibold uppercase tracking-wide text-fg-3">
                {t("studio.dialogueOcr.page.title", { n: group.pageIndex + 1 }, "{n}페이지")}
              </p>
              <ul className="space-y-1.5">
                {group.drafts.map((draft, draftIndex) => {
                  const rowId = `${baseId}-${groupIndex}-${draftIndex}`;
                  const untranslated = draft.translation === null;
                  const draftText = editDrafts.get(draft.id);
                  const shownText = draftText ?? draft.translation ?? "";
                  const dirty =
                    draftText !== undefined && draftText !== (draft.translation ?? "");
                  const blockedReason = blockedById.get(draft.id);
                  const sourceEdit = sourceEdits.get(draft.id);
                  const kindCopy = draft.kind ? KIND_COPY[draft.kind] : null;
                  const otherLocale =
                    targetLocale !== undefined && draft.translationLocale !== undefined && draft.translationLocale !== targetLocale
                      ? draft.translationLocale
                      : null;
                  return (
                    <li
                      key={draft.id}
                      className="space-y-1.5 rounded-lg border border-line bg-card px-2.5 py-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p id={`${rowId}-source`} lang={studioDialogueOcrTextLang(draft.sourceText)} className="min-w-0 whitespace-pre-wrap text-xs leading-relaxed text-fg-2">
                          {draft.sourceText}
                        </p>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className={statusBadgeClass(draft)}>{tc(draftStatusCopy(draft))}</span>
                          {importedIds?.has(draft.id) ? (
                            <span className={cx(BADGE_CLASS, "border-cool/40 bg-cool/10 text-cool")}>
                              {t("studio.dialogueOcr.status.imported", "캔버스에 넣음")}
                            </span>
                          ) : null}
                          {otherLocale !== null ? (
                            <span className={cx(BADGE_CLASS, "border-warn/40 bg-warn/10 text-warn")}>
                              {t("studio.dialogueOcr.translationLocale", { locale: format.localeName(otherLocale, localeLabel(otherLocale)) }, "{locale} 번역")}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.7rem] text-fg-3">
                        <span>{tc(PLACEMENT_COPY[draft.placementSource])}</span>
                        {kindCopy ? (
                          <span className="rounded border border-line px-1 text-fg-2">{tc(kindCopy)}</span>
                        ) : null}
                        {draft.confidence !== null ? (
                          <span className={draft.lowConfidence ? "font-semibold text-warn" : undefined}>
                            {t("studio.dialogueOcr.confidence", { percent: Math.round(draft.confidence * 100) }, "· 인식 신뢰도 {percent}%")}
                            {draft.lowConfidence ? ` ${t("studio.dialogueOcr.confidence.low", "— 원문을 꼭 확인하세요")}` : ""}
                          </span>
                        ) : null}
                        {blockedReason ? (
                          <span className="font-semibold text-warn">
                            {t("studio.dialogueOcr.blocked", { reason: t(BLOCK_REASON_KEYS[blockedReason], OCR_IMPORT_BLOCK_REASON_LABEL[blockedReason]) }, "· 반영 보류: {reason}")}
                          </span>
                        ) : null}
                      </p>
                      {device && sourceEdit !== undefined ? (
                        <div className="space-y-1.5 rounded-lg border border-accent/30 bg-panel px-2 py-2">
                          <textarea
                            id={`${rowId}-source-editor`}
                            ref={(node) => {
                              if (node && focusSourceEditorOf.current === draft.id) {
                                focusSourceEditorOf.current = null;
                                node.focus();
                              }
                            }}
                            lang={studioDialogueOcrTextLang(sourceEdit)}
                            aria-label={t("studio.dialogueOcr.source.label", "OCR 원문")}
                            aria-describedby={`${rowId}-source-hint`}
                            value={sourceEdit}
                            onChange={(e) => setSourceEdit(draft.id, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== "Escape") return;
                              e.preventDefault();
                              closeSourceEdit(draft.id);
                            }}
                            rows={Math.min(4, Math.max(2, sourceEdit.split("\n").length))}
                            className={FIELD_CLASS}
                          />
                          <p id={`${rowId}-source-hint`} className="text-[0.7rem] leading-relaxed text-fg-3">
                            {t("studio.dialogueOcr.source.hint", "원문을 저장하면 이 초안의 번역문과 검수 판정이 지워져요.")}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={sourceEdit.trim() === "" || sourceEdit === draft.sourceText}
                              onClick={() => {
                                device.onSourceTextChange(draft.id, sourceEdit);
                                closeSourceEdit(draft.id);
                              }}
                              className={PRIMARY_ACTION_CLASS}
                            >
                              {t("studio.dialogueOcr.source.save", "원문 저장")}
                            </button>
                            <button type="button" onClick={() => closeSourceEdit(draft.id)} className={SECONDARY_ACTION_CLASS}>
                              {t("studio.dialogueOcr.source.cancel", "취소")}
                            </button>
                          </div>
                        </div>
                      ) : null}
                      <textarea
                        lang={studioDialogueOcrLangTag(draft.translationLocale ?? targetLocale)}
                        aria-label={t("studio.dialogueOcr.translation.label", "번역문")}
                        aria-describedby={`${rowId}-source`}
                        value={shownText}
                        onChange={(e) => setDraft(draft.id, e.target.value)}
                        rows={2}
                        placeholder={t("studio.dialogueOcr.translation.placeholder", "번역문을 입력하거나 번역 결과를 기다리세요")}
                        className={FIELD_CLASS}
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          aria-disabled={!dirty}
                          onClick={() => {
                            if (!dirty) return;
                            onTranslationChange(draft.id, shownText);
                            setDraft(draft.id, null);
                          }}
                          className={SECONDARY_ACTION_CLASS}
                        >
                          {t("studio.dialogueOcr.action.saveTranslation", "번역문 저장")}
                        </button>
                        <button
                          type="button"
                          disabled={untranslated}
                          aria-pressed={draft.status === "approved"}
                          onClick={() =>
                            onReviewChange(
                              draft.id,
                              draft.status === "approved" ? null : "approved"
                            )
                          }
                          className={statusButtonClass(draft.status === "approved")}
                        >
                          <Check size={12} aria-hidden />
                          {t("studio.dialogueOcr.action.approve", "승인")}
                        </button>
                        <button
                          type="button"
                          disabled={untranslated}
                          aria-pressed={draft.status === "needs-edit"}
                          onClick={() =>
                            onReviewChange(
                              draft.id,
                              draft.status === "needs-edit" ? null : "needs-edit"
                            )
                          }
                          className={statusButtonClass(draft.status === "needs-edit")}
                        >
                          {draft.status === "needs-edit" ? (
                            <X size={12} aria-hidden />
                          ) : (
                            <TriangleAlert size={12} aria-hidden />
                          )}
                          {t("studio.dialogueOcr.action.needsEdit", "수정 필요")}
                        </button>
                        {device ? (
                          <button
                            type="button"
                            ref={(node) => {
                              if (node) sourceToggleButtons.current.set(draft.id, node);
                              else sourceToggleButtons.current.delete(draft.id);
                            }}
                            aria-expanded={sourceEdit !== undefined}
                            aria-controls={sourceEdit !== undefined ? `${rowId}-source-editor` : undefined}
                            onClick={() => {
                              if (sourceEdit !== undefined) {
                                closeSourceEdit(draft.id);
                                return;
                              }
                              focusSourceEditorOf.current = draft.id;
                              setSourceEdit(draft.id, draft.sourceText);
                            }}
                            className={SECONDARY_ACTION_CLASS}
                          >
                            <PencilLine size={12} aria-hidden />
                            {t("studio.dialogueOcr.source.edit", "원문 고치기")}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {device && hasDrafts ? <StudioDialogueOcrDeviceImportOptions device={device} /> : null}
        </div>
      </div>

      {hasDrafts ? (
        <div data-ocr-import-bar="" className="shrink-0 border-t border-line/60 bg-panel px-3 py-2">
          {device ? (
            <StudioDialogueOcrDeviceImportControls device={device} onImport={onImportApproved} />
          ) : (
            <button
              type="button"
              disabled={summary.approved === 0}
              onClick={onImportApproved}
              className={cx(PRIMARY_ACTION_CLASS, "w-full text-xs")}
            >
              {t("studio.dialogueOcr.action.import", { count: summary.approved }, "승인된 {count}개 캔버스에 말풍선으로 넣기")}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
