/**
 * 대사 OCR 가져오기(번역 패널 E 화면)의 상태 훅. 지연 로드되는 모달 본문(canvas/StudioCanvasModalsBody.tsx)이 부르고
 * `{...panelProps}`를 대사 번역 패널에 펼쳐 넘긴다. 모달 본문은 한 번 로드되면 계속 마운트되므로 패널을 닫아도 초안이
 * 남는다. OCR 화면을 떠나면(다른 번역 화면·패널 닫기·협업 잠금) 진행 중인 읽기만 끊는다(반영은 끝까지 간다).
 *
 * 흐름: 그림 고르기 → 기기 안에서 읽기(취소 가능) → 읽은 글자만 무료 텍스트 AI로 번역 → 사람 검수 → 지울 그림의 권리
 * 확인 뒤 원래 글자 지우기 + 번역 식자를 한 번의 커밋으로 반영. 비동기 동작·판정은 studio-dialogue-ocr-actions.ts,
 * 보관함·화면 상태는 studio-dialogue-ocr-store.ts의 순수 도우미가 하고, 이 훅은 상태(보관함·읽기 진행·권리·백업·반영
 * 결과)와 화면 계약(StudioDialogueOcrDeviceState)만 든다. 번역문을 넣을 로케일은 패널의 대상 로케일이고, 다른 언어로
 * 번역된 초안은 넣지 않는다. 런타임에는 대기열이 없어 읽기·반영은 한 번에 하나다 — 새 작업은 앞 작업을 끊고,
 * 언마운트하면 진행 중인 작업을 끊는다.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { StudioComicOcrProgress } from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import type { PageState } from "../studio-page-state";
import type { StudioDialogueTranslatePanelProps, StudioDialogueTranslateSurface } from "../StudioDialogueTranslatePanel";

import {
  importStudioDialogueOcrApproved, isStudioDialogueOcrCancel, scanStudioDialogueOcrSource, studioDialogueOcrIssueOf,
  type StudioDialogueOcrImportSnapshot,
} from "./studio-dialogue-ocr-actions";
import { setOcrDraftReviewStatus, setOcrDraftSourceText, setOcrDraftTranslation, type OcrImportDraft } from "./studio-dialogue-ocr-import";
import {
  discardStudioDialogueOcrSource, EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, IDLE_STUDIO_DIALOGUE_OCR_SCAN,
  listStudioDialogueOcrCandidates, previewStudioDialogueOcrImport, resolveStudioDialogueOcrImportBlocker,
  resolveStudioDialogueOcrSourceId, storeStudioDialogueOcrDraftEdit, storeStudioDialogueOcrImport,
  storeStudioDialogueOcrPaste, storeStudioDialogueOcrScan, storeStudioDialogueOcrTranslations,
  studioDialogueOcrImportedDraftIds, studioDialogueOcrRightsCovered, studioDialogueOcrScanProgress,
  type StudioDialogueOcrDeviceState, type StudioDialogueOcrDraftStore, type StudioDialogueOcrEraseSource,
  type StudioDialogueOcrImportNotice, type StudioDialogueOcrScanState, type StudioDialogueOcrSourcePick,
} from "./studio-dialogue-ocr-store";
import {
  createStudioDialogueOcrTranslateRequest, ocrDraftsToTranslationItems, type StudioDialogueOcrTranslateRequest,
} from "./studio-dialogue-ocr-translate";
import { localeLabel } from "./studio-dialogue-translate";

import { useT } from "@/shared/lib/i18n";

export type {
  StudioDialogueOcrImportIssue, StudioDialogueOcrIssue, StudioDialogueOcrScanSummary,
} from "./studio-dialogue-ocr-actions";
export type { StudioDialogueOcrImageRef } from "./studio-dialogue-ocr-source";
export type {
  StudioDialogueOcrCandidate, StudioDialogueOcrCarryOver, StudioDialogueOcrDeviceState, StudioDialogueOcrImporterState,
  StudioDialogueOcrImportNotice, StudioDialogueOcrLocaleCount, StudioDialogueOcrScanState, StudioDialogueOcrTranslateState,
} from "./studio-dialogue-ocr-store";

type OcrPanelKeys = "ocrOpen" | "onOcrOpenChange" | "ocrDrafts" | "ocrSkippedEmpty" | "ocrBlocked" | "onOcrBuildDrafts"
  | "onOcrTranslationChange" | "onOcrReviewChange" | "onOcrImportApproved";

/** 대사 번역 패널에 펼칠 OCR prop 묶음(패널은 ocrDevice를 받아 OCR 섹션의 device로 넘긴다). */
export type StudioDialogueOcrPanelProps = Required<Pick<StudioDialogueTranslatePanelProps, OcrPanelKeys>> & {
  readonly ocrDevice: StudioDialogueOcrDeviceState;
};

/** 모달 본문이 이미 받는 props(이름·뜻 그대로). */
export interface UseStudioDialogueOcrImportInput {
  readonly pages: readonly PageState[];
  /** 지금 보는 페이지 — 읽을 그림 후보는 이 페이지에서 고른다. */
  readonly activePage: PageState;
  /** 캔버스에서 선택한 요소(이 페이지의 그림이면 읽을 그림의 기본값). */
  readonly selected: El | null;
  readonly masterEditMode: boolean;
  readonly collaborationDocumentLocked: boolean;
  readonly commitPages: (nextPages: PageState[]) => boolean;
  /** 호스트 switchToDialogueLocale(locale, base): base를 그 로케일로 바꿔 한 번에 커밋하고 성공 여부를 돌려준다. */
  readonly switchToDialogueLocale: (locale: string, base: readonly PageState[]) => boolean;
  /** 호스트 executeGenerateTranslations(cardContexts, ocr). */
  readonly executeGenerateTranslations: (cardContexts: undefined, ocr: StudioDialogueOcrTranslateRequest) => Promise<void>;
  /** 패널의 대상 로케일 — AI 번역의 대상이자 반영할 로케일(손으로 고친 번역문도 이 로케일로 기억한다). */
  readonly translateTargetLocale: string;
  readonly translateBusy: boolean;
  readonly translateProgress: { done: number; total: number } | null;
  readonly translateError: string | null;
  readonly dialogueTranslateOpen: StudioDialogueTranslateSurface;
  readonly setDialogueTranslateOpen: (next: StudioDialogueTranslateSurface) => void;
}

export interface UseStudioDialogueOcrImportResult {
  readonly panelProps: StudioDialogueOcrPanelProps;
  /** 진행 중인 읽기만 끊는다(패널을 닫을 때). 반영은 끝까지 간다. */
  readonly cancelScan: () => void;
}

type Job = { readonly kind: "scan" | "import"; readonly controller: AbortController };
type DraftEdit = (current: readonly OcrImportDraft[]) => readonly OcrImportDraft[];

export function useStudioDialogueOcrImport(input: UseStudioDialogueOcrImportInput): UseStudioDialogueOcrImportResult {
  const { pages, activePage, masterEditMode, collaborationDocumentLocked: locked, translateTargetLocale } = input;
  const t = useT();
  const [store, setStore] = useState<StudioDialogueOcrDraftStore>(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE);
  const [scan, setScan] = useState<StudioDialogueOcrScanState>(IDLE_STUDIO_DIALOGUE_OCR_SCAN);
  const [pick, setPick] = useState<StudioDialogueOcrSourcePick | null>(null);
  // 권리 확인은 확인할 때 지울 그림(요소 id + src)마다 기억한다 — 다른 그림이 끼거나 src가 바뀌면 다시 묻는다.
  const [rightsFor, setRightsFor] = useState<readonly StudioDialogueOcrEraseSource[] | null>(null);
  const [keepBackup, setKeepBackup] = useState(true);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<StudioDialogueOcrImportNotice | null>(null);
  const jobRef = useRef<Job | null>(null);
  const { drafts, sources } = store;
  // 반영은 지우는 동안(수 초) 바뀐 문서·초안으로 다시 계획하므로, 비동기 단계가 읽을 최신 값을 커밋 뒤에 남긴다.
  const latestRef = useRef<StudioDialogueOcrImportSnapshot>({ pages, drafts: [], sources, masterEditMode });
  useLayoutEffect(() => {
    latestRef.current = { pages, drafts: drafts ?? [], sources, masterEditMode };
  });
  useEffect(() => () => jobRef.current?.controller.abort(), []);

  const candidates = useMemo(() => listStudioDialogueOcrCandidates(activePage, masterEditMode), [activePage, masterEditMode]);
  const canvasSelectionId = input.selected?.id ?? null;
  const sourceElementId = resolveStudioDialogueOcrSourceId(candidates, canvasSelectionId, pick);
  const sourceReason = candidates.find((candidate) => candidate.elementId === sourceElementId)?.reason ?? null;
  const busy = scan.phase !== "idle" || importing;
  const ocrActive = input.dialogueTranslateOpen === "ocr" && !locked;
  const preview = useMemo(
    () => previewStudioDialogueOcrImport({ pages, drafts: drafts ?? [], sources, masterEditMode, targetLocale: translateTargetLocale, keepBackup }),
    [pages, drafts, sources, masterEditMode, translateTargetLocale, keepBackup],
  );
  const rightsConfirmed = studioDialogueOcrRightsCovered(rightsFor, preview.eraseSources);
  const blocker = resolveStudioDialogueOcrImportBlocker({ preview, busy, locked, rightsConfirmed });
  const importedDraftIds = useMemo(() => studioDialogueOcrImportedDraftIds(pages, drafts), [pages, drafts]);
  const pending = useMemo(() => ocrDraftsToTranslationItems(drafts ?? []).length, [drafts]);
  const canTranslate = pending > 0 && !input.translateBusy && !locked;
  const canScan = sourceElementId !== null && sourceReason === null && !busy && ocrActive;

  function startJob(kind: Job["kind"]): Job {
    jobRef.current?.controller.abort();
    const job: Job = { kind, controller: new AbortController() };
    jobRef.current = job;
    return job;
  }
  /** 이 작업이 아직 현재 작업이면 끝내고 true. 다른 작업이 앞을 끊었으면 false. */
  function endJob(job: Job): boolean {
    if (jobRef.current !== job) return false;
    jobRef.current = null;
    return true;
  }
  const editDrafts = (edit: DraftEdit) => setStore((current) => storeStudioDialogueOcrDraftEdit(current, edit));

  function runScan() {
    if (!canScan) return;
    const target = sourceElementId;
    const job = startJob("scan");
    setScan({ ...IDLE_STUDIO_DIALOGUE_OCR_SCAN, phase: "loading", sourceElementId: target });
    const onProgress = (progress: StudioComicOcrProgress) => {
      if (jobRef.current === job) setScan((current) => studioDialogueOcrScanProgress(current, progress));
    };
    void scanStudioDialogueOcrSource({ pages, sourceElementId: target, masterEditMode, signal: job.controller.signal, onProgress }).then(
      (result) => {
        if (!endJob(job)) return;
        setStore((current) => storeStudioDialogueOcrScan(current, result, latestRef.current.pages));
        setNotice(null);
        setScan({ ...IDLE_STUDIO_DIALOGUE_OCR_SCAN, sourceElementId: target, summary: result.summary });
      },
      (error: unknown) => {
        if (!endJob(job)) return;
        const issue = isStudioDialogueOcrCancel(error) ? null : studioDialogueOcrIssueOf(error);
        setScan({ ...IDLE_STUDIO_DIALOGUE_OCR_SCAN, sourceElementId: target, error: issue });
      },
    );
  }

  const cancelScan = useCallback(() => {
    const job = jobRef.current;
    if (job?.kind !== "scan") return;
    job.controller.abort();
    jobRef.current = null;
    setScan((current) => ({ ...IDLE_STUDIO_DIALOGUE_OCR_SCAN, sourceElementId: current.sourceElementId }));
  }, []);
  // OCR 화면을 떠나면(다른 번역 화면, 패널 닫기, 협업 잠금) 보이지 않는 곳에서 읽기가 메인 스레드를 잡지 않게 끊는다.
  useEffect(() => {
    if (!ocrActive) cancelScan();
  }, [ocrActive, cancelScan]);

  function runTranslate() {
    if (!canTranslate) return;
    const request = createStudioDialogueOcrTranslateRequest(drafts ?? [], {
      nothingMessage: t("studio.dialogueOcr.translate.nothing", "번역할 OCR 초안이 없어요."),
      onCollected: (results, locale) => setStore((current) => storeStudioDialogueOcrTranslations(current, results, locale)),
    });
    void input.executeGenerateTranslations(undefined, request);
  }

  function runImport() {
    if (blocker !== null) return;
    const job = startJob("import");
    setImporting(true);
    setNotice(null);
    void importStudioDialogueOcrApproved({
      getSnapshot: () => latestRef.current,
      targetLocale: translateTargetLocale,
      keepBackup,
      names: {
        backup: t("studio.dialogueOcr.backup.layerName", "OCR 전 원본"),
        line: (n) => t("studio.dialogueOcr.layerName", { n }, "OCR 대사 {n}"),
      },
      commitPages: input.commitPages,
      switchToDialogueLocale: input.switchToDialogueLocale,
      signal: job.controller.signal,
    }).then(
      (outcome) => {
        // 커밋까지 끝난 결과는 다른 작업이 끼어들었어도 출처 표에 남긴다(되돌린 뒤 다시 반영할 수 있게).
        endJob(job);
        setImporting(false);
        setStore((current) => storeStudioDialogueOcrImport(current, outcome));
        setNotice(outcome.ok ? { reason: "done", imported: outcome.imported, deviceImported: outcome.deviceImported } : outcome.issue);
        // 권리 확인은 이번 반영의 그림에 대한 것이었다 — 다음 반영은 다시 확인한다.
        if (outcome.ok) setRightsFor(null);
      },
      (error: unknown) => {
        endJob(job);
        setImporting(false);
        if (!isStudioDialogueOcrCancel(error)) {
          setNotice({ reason: "error", sourceElementId: null, image: null, ...studioDialogueOcrIssueOf(error) });
        }
      },
    );
  }

  const ocrDevice: StudioDialogueOcrDeviceState = {
    candidates,
    sourceElementId,
    sourceReason,
    onSourceChange: (elementId) => setPick({ elementId, canvasSelectionId }),
    scan,
    canScan,
    onScan: runScan,
    onCancelScan: cancelScan,
    translate: {
      pending,
      targetLocale: translateTargetLocale,
      localeLabel: localeLabel(translateTargetLocale),
      busy: input.translateBusy,
      progress: input.translateProgress,
      error: input.translateError,
      canRun: canTranslate,
    },
    onTranslate: runTranslate,
    rightsConfirmed,
    onRightsConfirmedChange: (next) => setRightsFor(next ? preview.eraseSources : null),
    keepBackup,
    onKeepBackupChange: setKeepBackup,
    importer: {
      busy: importing,
      approvedCount: preview.approvedCount,
      eraseCount: preview.eraseCount,
      locale: translateTargetLocale,
      localeLabel: localeLabel(translateTargetLocale),
      eraseImages: preview.eraseImages,
      otherLocales: preview.otherLocales,
      blocker,
      notice,
    },
    onImport: runImport,
    onSourceTextChange: (draftId, text) => editDrafts((current) => setOcrDraftSourceText(current, draftId, text)),
    importedDraftIds,
    carryOver: store.carryOver,
    onDiscardSource: (elementId) => {
      if (importing) return;
      setStore((current) => discardStudioDialogueOcrSource(current, elementId));
      setNotice(null);
    },
  };

  return {
    panelProps: {
      ocrOpen: input.dialogueTranslateOpen === "ocr",
      onOcrOpenChange: (open) => input.setDialogueTranslateOpen(open ? "ocr" : "translate"),
      ocrDrafts: drafts,
      ocrSkippedEmpty: store.skippedEmpty,
      ocrBlocked: store.blocked,
      onOcrBuildDrafts: (pageInput) => {
        setStore((current) => storeStudioDialogueOcrPaste(current, latestRef.current.pages, pageInput));
        setNotice(null);
      },
      onOcrTranslationChange: (draftId, text) =>
        editDrafts((current) => setOcrDraftTranslation(current, draftId, text, translateTargetLocale)),
      onOcrReviewChange: (draftId, status) => editDrafts((current) => setOcrDraftReviewStatus(current, draftId, status)),
      onOcrImportApproved: runImport,
      ocrDevice,
    },
    cancelScan,
  };
}
