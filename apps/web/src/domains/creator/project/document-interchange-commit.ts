import { throwIfStudioPsdImportAborted } from "../export/psd-import-progress";
import type { StudioPsdSource } from "../export/studio-psd-source";
import { studioGroupsFromPsdElements } from "../export/studio-psd-folder-structure";
import {
  mergePsdElementsWithAdjustments,
  psdAdjustmentElFromImported,
} from "../export/psd-adjustment-commit";
import type {
  StudioArchiveImportApplyOptions,
  StudioArchiveImportPageDraft,
} from "../studio-archive-import-apply";
import type {
  StudioCbzImportResult,
  StudioCbzLimits,
} from "../workspace/cbz-interchange";
import type { StudioClipImportResult } from "../workspace/clip-interchange";
import type { StudioClipWorkImportResult } from "../workspace/clip-work-import";
import type { El } from "../studio-element-model";
import type { StudioInterchangeLossPreviewInput } from "../workspace/interchange-loss-preview";
import type {
  StudioOpenRasterImportResult,
  StudioOpenRasterLimits,
} from "../studio-openraster-interchange";
import type { PageState } from "./page-state";
import { STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER, STUDIO_PROJECT_MAX_PAGES } from "./project-file";
import type { PsdImportResult } from "../studio-psd-import";

export type StudioInterchangeImportChoice = "new-page" | "current-page";

export type PendingStudioInterchangeImport =
  | {
      readonly kind: "psd";
      readonly fileName: string;
      readonly result: PsdImportResult;
      readonly preview: StudioInterchangeLossPreviewInput;
    }
  | {
      readonly kind: "ora";
      readonly fileName: string;
      readonly result: StudioOpenRasterImportResult;
      readonly preview: StudioInterchangeLossPreviewInput;
    }
  | {
      readonly kind: "cbz";
      readonly fileName: string;
      readonly result: StudioCbzImportResult;
      readonly preview: StudioInterchangeLossPreviewInput;
    }
  | {
      readonly kind: "clip";
      readonly fileName: string;
      readonly result: StudioClipImportResult;
      readonly preview: StudioInterchangeLossPreviewInput;
    }
  | {
      readonly kind: "clip-work";
      readonly fileName: string;
      readonly result: StudioClipWorkImportResult;
      readonly preview: StudioInterchangeLossPreviewInput;
    };

export interface StudioDocumentInterchangeInspectionOptions {
  readonly extension: ".cbz" | ".clip" | ".ora";
  readonly signal: AbortSignal;
  readonly canvasWidth: number;
  readonly createId: () => string;
  readonly maxEmbeddedBytes: number;
  /** 지금 열려 있는 원고의 페이지와 공통 요소. 가져온 것과 한 본문으로 저장된다. */
  readonly openDocument: unknown;
  readonly currentPageCount: number;
  readonly canAddPage: boolean;
  readonly openRasterLimits: Partial<StudioOpenRasterLimits>;
  readonly cbzLimits: Partial<StudioCbzLimits>;
}

export interface StudioDocumentInterchangeInspection {
  readonly pending: PendingStudioInterchangeImport;
  readonly choice: StudioInterchangeImportChoice;
  readonly status: Readonly<{
    tone: "good" | "warn";
    text: string;
  }>;
}

/** 가져온 뒤의 원고가 서버 저장 한도를 넘으면, 작업을 시작하기 전에 알 수 있게 손실 미리보기에 적는다. */
async function withSaveSizeNotice(preview: StudioInterchangeLossPreviewInput, document: unknown): Promise<StudioInterchangeLossPreviewInput> {
  const constraints = preview.constraints ?? [];
  // 가져올 수도 없는 파일이면 막은 까닭만 보이면 된다.
  if (constraints.some(({ gate }) => gate === "blocking")) return preview;
  const { studioEmbeddedDataBytes, studioSaveSizeNotice } = await import("../workspace/save-size-limit");
  const message = studioSaveSizeNotice(studioEmbeddedDataBytes(document));
  return message === null ? preview : { ...preview, constraints: [...constraints, { category: "editability", severity: "warning", message, isHeadline: true }] };
}

/** Loads exactly one archive codec after file selection; neither codec joins Studio startup. */
export async function inspectStudioDocumentInterchangeArchive(
  file: File,
  options: StudioDocumentInterchangeInspectionOptions,
): Promise<StudioDocumentInterchangeInspection> {
  if (options.extension === ".ora") {
    const [{ importStudioOpenRaster }, { createStudioOpenRasterImportLossPreview }] =
      await Promise.all([
        import("../studio-openraster-interchange"),
        import("./document-interchange-preview"),
      ]);
    const result = await importStudioOpenRaster(file, {
      signal: options.signal,
      limits: options.openRasterLimits,
    });
    const preview = createStudioOpenRasterImportLossPreview(file.name, result, {
      canvasWidth: options.canvasWidth,
      maxEmbeddedBytes: options.maxEmbeddedBytes,
      currentPageCount: options.currentPageCount,
    });
    return {
      pending: { kind: "ora", fileName: file.name, result, preview },
      choice: options.canAddPage ? "new-page" : "current-page",
      status: {
        tone: result.warnings.length > 0 ? "warn" : "good",
        text: `OpenRaster 레이어 ${result.layers.length}개를 검증했어요. 적용 전 손실과 배치 방식을 확인해 주세요.`,
      },
    };
  }

  if (options.extension === ".clip") {
    const { importStudioClipToFit } = await import("../workspace/clip-interchange");
    const result = await importStudioClipToFit(file, {
      signal: options.signal,
      canvasWidth: options.canvasWidth,
      createId: options.createId,
      maxEmbeddedBytes: options.maxEmbeddedBytes,
    });
    const preview = await withSaveSizeNotice(result.lossPreview, [options.openDocument, result.elements]);
    const isTooLargeToSave = preview.constraints?.some(({ isHeadline }) => isHeadline === true) === true;
    return {
      pending: { kind: "clip", fileName: file.name, result, preview },
      choice: options.canAddPage ? "new-page" : "current-page",
      status: {
        tone: isTooLargeToSave || result.skipped.length > 0 || result.codecNotices.some(({ isUnsupported }) => isUnsupported) ? "warn" : "good",
        text: `CLIP 레이어 ${result.summary.layers}개를 검증했어요. 적용 전 손실과 배치 방식을 확인해 주세요.`,
      },
    };
  }

  const [{ importStudioCbz }, { createStudioCbzImportLossPreview }] = await Promise.all([
    import("../workspace/cbz-interchange"),
    import("./document-interchange-preview"),
  ]);
  const result = await importStudioCbz(file, {
    signal: options.signal,
    limits: options.cbzLimits,
  });
  const preview = createStudioCbzImportLossPreview(file.name, result, {
    canvasWidth: options.canvasWidth,
    maxEmbeddedBytes: options.maxEmbeddedBytes,
    currentPageCount: options.currentPageCount,
  });
  return {
    pending: { kind: "cbz", fileName: file.name, result, preview },
    choice: "new-page",
    status: {
      tone: result.warnings.length > 0 ? "warn" : "good",
      text: `CBZ 페이지 ${result.pages.length}개를 검증했어요. 새 페이지 적용 전 편집성 손실을 확인해 주세요.`,
    },
  };
}

export interface StudioClipWorkInspectionOptions extends Pick<
  StudioDocumentInterchangeInspectionOptions,
  "signal" | "canvasWidth" | "createId" | "maxEmbeddedBytes" | "openDocument"
> {
  /** 더 넣을 수 있는 페이지 수. */
  readonly maxPages: number;
  readonly onProgress: (progress: { readonly page: number; readonly total: number }) => void;
}

/** 여러 쪽짜리 작품(`.cmc`와 `.clip`들)을 바꾼다. 언제나 새 페이지로 넣는다. */
export async function inspectStudioClipWork(
  files: readonly File[],
  options: StudioClipWorkInspectionOptions,
): Promise<StudioDocumentInterchangeInspection> {
  const { importStudioClipWork } = await import("../workspace/clip-work-import");
  const result = await importStudioClipWork(files, options);
  const preview = await withSaveSizeNotice(result.lossPreview, [options.openDocument, result.pages.map((page) => page.result.elements)]);
  return {
    pending: { kind: "clip-work", fileName: result.fileName, result, preview },
    choice: "new-page",
    status: {
      tone: preview.constraints?.some(({ severity }) => severity === "warning") ? "warn" : "good",
      text: `CLIP 원고 ${result.pages.length.toLocaleString("ko-KR")}페이지를 검증했어요. 적용 전 손실을 확인해 주세요.`,
    },
  };
}

interface ArchiveApplyRuntime {
  prepareStudioOpenRasterImportPage(
    source: StudioOpenRasterImportResult,
    options: StudioArchiveImportApplyOptions,
  ): Promise<StudioArchiveImportPageDraft>;
  prepareStudioCbzImportPages(
    source: StudioCbzImportResult,
    options: StudioArchiveImportApplyOptions,
  ): Promise<readonly StudioArchiveImportPageDraft[]>;
}

export interface StudioDocumentInterchangeCommitOptions {
  readonly pages: readonly PageState[];
  readonly anchorPageId: string;
  readonly choice: StudioInterchangeImportChoice;
  readonly psdRepresentation?: "layers" | "composite";
  readonly preservePsdSource?: (file: File) => Promise<StudioPsdSource>;
  readonly canvasWidth: number;
  readonly createId: () => string;
  readonly createBlankPage: (createId: () => string, canvasHeight: number) => PageState;
  readonly maxEmbeddedBytes: number;
  readonly signal?: AbortSignal;
  readonly loadArchiveApplyRuntime?: () => Promise<ArchiveApplyRuntime>;
}

export interface StudioDocumentInterchangeCommitDraft {
  readonly pages: PageState[];
  readonly selectedPageId?: string;
  readonly status: Readonly<{
    tone: "good" | "warn";
    text: string;
  }>;
  readonly psdStatus?: Readonly<{
    tone: "good" | "warn";
    text: string;
  }>;
}

function anchorIndex(pages: readonly PageState[], anchorPageId: string): number {
  const index = pages.findIndex((page) => page.id === anchorPageId);
  if (index < 0) throw new Error("가져오기를 적용할 기준 페이지를 찾지 못했어요.");
  return index;
}

function importedPage(
  draft: StudioArchiveImportPageDraft,
  options: StudioDocumentInterchangeCommitOptions,
): PageState {
  return {
    ...options.createBlankPage(options.createId, draft.canvasH),
    name: draft.name,
    elements: [...draft.elements] as El[],
    ...(draft.groups ? { groups: [...draft.groups] } : {}),
  };
}

/** 바꾼 `.clip` 하나로 새 페이지를 만든다. 용지의 색이 페이지의 배경이 된다. */
function clipPage(
  name: string,
  { canvasHeight, paper, drawingAssist, printFrames, elements, groups }: Pick<StudioClipImportResult, "canvasHeight" | "paper" | "drawingAssist" | "printFrames" | "elements" | "groups">,
  options: StudioDocumentInterchangeCommitOptions,
): PageState {
  return {
    ...options.createBlankPage(options.createId, canvasHeight),
    name,
    ...(paper === null ? {} : { bg: paper.color }),
    ...(drawingAssist === null ? {} : { drawingAssist }),
    ...(printFrames === null ? {} : { printFrames }),
    elements: [...(paper?.element ? [paper.element] : []), ...elements],
    groups: [...groups],
  };
}

/**
 * Builds a complete immutable page transition only after the user confirms the loss preview.
 * The heavy archive apply runtime remains outside Studio's startup graph.
 */
export async function prepareStudioDocumentInterchangeCommit(
  pending: PendingStudioInterchangeImport,
  options: StudioDocumentInterchangeCommitOptions,
): Promise<StudioDocumentInterchangeCommitDraft> {
  const index = anchorIndex(options.pages, options.anchorPageId);

  if (pending.kind === "psd") {
    throwIfStudioPsdImportAborted(options.signal);
    const originalFile = pending.result.originalFile;
    const source = originalFile
      ? await (options.preservePsdSource ?? (await import("../export/studio-psd-source")).storeStudioPsdSource)(originalFile)
      : undefined;
    throwIfStudioPsdImportAborted(options.signal);
    const sourceElements = options.psdRepresentation === "composite"
      ? pending.result.compositeElement ? [pending.result.compositeElement] : null
      : pending.result.elements.flatMap((element) => [element, ...(pending.result.editableTextElements ?? []).filter((text) => text.psdRasterSourceId === element.id)]);
    if (!sourceElements) throw new Error("이 PSD에는 원본 합성 이미지가 없어 합성본으로 적용할 수 없어요.");
    const withSource = sourceElements.map((element) => source ? { ...element, psdSource: source } : { ...element });
    const importedWidth = Math.max(1, Math.round(pending.result.sourceWidth * pending.result.scale));
    const importedHeightForAdjustments = Math.max(
      1,
      Math.round(pending.result.sourceHeight * pending.result.scale),
    );
    // 조정 레이어는 합성본 방식에서는 원본 합성에 이미 픽셀로 포함돼 있어 별도
    // 레이어로 넣지 않고, 레이어 방식에서만 원래 스택 순서대로 문서에 삽입한다.
    // 예전에는 레이어 방식에서도 adjustmentLayers를 소비하지 않아 적용 순간 사라졌다.
    const restoredAdjustments = options.psdRepresentation === "composite"
      ? []
      : pending.result.adjustmentLayers ?? [];
    let importedElements: El[];
    if (restoredAdjustments.length === 0) {
      importedElements = withSource as El[];
    } else {
      const rasterGroups = pending.result.elements.map((element) => {
        const head = withSource.find((candidate) => candidate.id === element.id) as El;
        const texts = (pending.result.editableTextElements ?? [])
          .filter((text) => text.psdRasterSourceId === element.id)
          .map((text) => withSource.find((candidate) => candidate.id === text.id) ?? text) as El[];
        return { stackIndex: element.stackIndex, elements: [head, ...texts] };
      });
      importedElements = mergePsdElementsWithAdjustments(
        rasterGroups,
        restoredAdjustments,
        { width: importedWidth, height: importedHeightForAdjustments },
      );
    }
    const adjustmentGroups = restoredAdjustments.length > 0
      ? studioGroupsFromPsdElements(
          restoredAdjustments.map((layer) => psdAdjustmentElFromImported(layer, {
            width: importedWidth,
            height: importedHeightForAdjustments,
          })),
        )
      : [];
    const importedGroups = options.psdRepresentation === "composite"
      ? []
      : [
          ...(pending.result.groups ?? []),
          ...adjustmentGroups.filter(
            (group) => !(pending.result.groups ?? []).some((existing) => existing.id === group.id),
          ),
        ];
    const importedHeight = Math.max(
      1,
      Math.round(pending.result.sourceHeight * pending.result.scale),
    );
    let pages: PageState[];
    let selectedPageId: string | undefined;
    if (options.choice === "current-page") {
      pages = options.pages.map((page) => page.id === options.anchorPageId
        ? {
            ...page,
            canvasH: Math.max(page.canvasH, importedHeight),
            elements: [...page.elements, ...importedElements],
            groups: [...(page.groups ?? []), ...importedGroups],
          }
        : page);
    } else {
      const page: PageState = {
        ...options.createBlankPage(options.createId, importedHeight),
        name: pending.fileName.replace(/\.psd$/iu, "") || "PSD 가져오기",
        elements: importedElements,
        groups: importedGroups,
      };
      pages = [...options.pages];
      pages.splice(index + 1, 0, page);
      selectedPageId = page.id;
    }
    const skipped = pending.result.skipped.length;
    const adjustmentReport = pending.result.adjustmentReport;
    let adjustmentNote = "";
    if (options.psdRepresentation === "composite" && (pending.result.adjustmentLayers?.length ?? 0) > 0) {
      adjustmentNote = " 조정 레이어는 합성본 픽셀에 포함돼 있어 편집 가능한 조정 레이어로는 복원되지 않아요.";
    } else if (restoredAdjustments.length > 0) {
      const caveats: string[] = [];
      if ((adjustmentReport?.counts.approximated ?? 0) > 0) {
        caveats.push(`근사 ${adjustmentReport!.counts.approximated}개는 픽셀 결과가 원본과 다를 수 있어요`);
      }
      if ((adjustmentReport?.counts["preserved-only"] ?? 0) > 0) {
        caveats.push(`파라미터만 보존 ${adjustmentReport!.counts["preserved-only"]}개는 픽셀에 적용되지 않아요`);
      }
      adjustmentNote = ` 조정 레이어 ${restoredAdjustments.length}개도 함께 복원했어요.${
        caveats.length > 0 ? ` ${caveats.join(" · ")}.` : ""
      }`;
    }
    const text = `${options.psdRepresentation === "composite" ? "PSD 원본 합성본을" : `${pending.result.elements.length}개 PSD 레이어를`} 적용했어요.${adjustmentNote}${
      skipped > 0 ? ` 재현하지 못한 항목 ${skipped}건을 확인해 주세요.` : ""
    }`;
    return {
      pages,
      ...(selectedPageId ? { selectedPageId } : {}),
      status: { tone: skipped > 0 ? "warn" : "good", text },
      psdStatus: { tone: skipped > 0 ? "warn" : "good", text },
    };
  }

  if (pending.kind === "clip") {
    // 미리보기 이후 선택한 배치와 현재 문서의 요소 수를 함께 검사한다. 숨긴 요소도 저장해야 한다.
    // 지금 페이지에는 이미 배경이 있으므로 용지는 새 페이지에만 깐다.
    const paper = options.choice === "current-page" ? null : pending.result.paper;
    const imported = [...(paper?.element ? [paper.element] : []), ...pending.result.elements];
    const importedCount = imported.length;
    const elementCount = importedCount
      + (options.choice === "current-page" ? options.pages[index].elements.length : 0);
    if (elementCount > STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER) {
      const guidance = importedCount > STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER
        ? "원본을 여러 파일로 나눠 가져와 주세요."
        : "새 페이지에 적용하거나 기존 페이지의 요소를 정리해 주세요.";
      throw new Error(
        `가져오면 페이지 요소가 ${elementCount.toLocaleString("ko-KR")}개가 되어 저장 한도 ${STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER.toLocaleString("ko-KR")}개를 넘어요. ${guidance}`,
      );
    }
    // CLIP 요소는 이미 최종 Studio 요소라 아카이브 적용 런타임을 거치지 않는다.
    const importedHeight = pending.result.canvasHeight;
    let pages: PageState[];
    let selectedPageId: string | undefined;
    if (options.choice === "current-page") {
      pages = options.pages.map((page) => page.id === options.anchorPageId
        ? {
            ...page,
            canvasH: Math.max(page.canvasH, importedHeight),
            elements: [...page.elements, ...imported],
            groups: [...(page.groups ?? []), ...pending.result.groups],
          }
        : page);
    } else {
      const page = clipPage(pending.fileName.replace(/\.clip$/iu, "") || "CLIP 가져오기", pending.result, options);
      pages = [...options.pages];
      pages.splice(index + 1, 0, page);
      selectedPageId = page.id;
    }
    const skipped = pending.result.skipped.length;
    return {
      pages,
      ...(selectedPageId ? { selectedPageId } : {}),
      status: {
        tone: skipped > 0 ? "warn" : "good",
        text: `CLIP 레이어 ${pending.result.summary.layers}개를 적용했어요.${skipped > 0 ? ` 재현하지 못한 항목 ${skipped}건을 확인해 주세요.` : ""}`,
      },
    };
  }

  if (pending.kind === "clip-work") {
    const { pages: imported, nextFileName } = pending.result;
    throwIfStudioPsdImportAborted(options.signal);
    if (options.pages.length + imported.length > STUDIO_PROJECT_MAX_PAGES) {
      throw new Error("프로젝트 페이지 저장 한도를 넘어요. 페이지를 나눠 다시 가져와 주세요.");
    }
    const { clipEmbeddedBytes } = await import("../workspace/clip-interchange");
    throwIfStudioPsdImportAborted(options.signal);
    let embeddedBytes = 0;
    for (const { result } of imported) {
      const elements = result.paper?.element ? [result.paper.element, ...result.elements] : result.elements;
      if (elements.length > STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER) throw new Error("페이지 요소 저장 한도를 넘어요. 원본을 나눠 다시 가져와 주세요.");
      embeddedBytes += clipEmbeddedBytes(elements);
      if (embeddedBytes > options.maxEmbeddedBytes) throw new Error("이미지 포함 한도를 넘어요. 페이지를 나눠 다시 가져와 주세요.");
    }
    const hasWarnings = pending.preview.constraints?.some(({ severity }) => severity === "warning") === true;
    const addedPages = imported.map(({ name, pageWidth, result }): PageState => ({
      ...clipPage(name, result, options),
      // 새 페이지는 지금 페이지의 너비를 물려받는다. 펼친 쪽의 너비가 기본 너비와 같아도 적어야 그 너비가 남지 않는다.
      ...(pageWidth === null ? {} : { canvasW: pageWidth }),
    }));
    const pages = [...options.pages];
    pages.splice(index + 1, 0, ...addedPages);
    return {
      pages,
      // 남은 페이지가 있으면 마지막에 넣은 페이지를 연다. 이어서 가져오면 그 뒤에 놓인다.
      selectedPageId: (nextFileName === null ? addedPages[0] : addedPages.at(-1))?.id,
      status: {
        tone: nextFileName === null && !hasWarnings ? "good" : "warn",
        text: `CLIP 원고 ${addedPages.length.toLocaleString("ko-KR")}페이지를 현재 페이지 뒤에 추가했어요.${nextFileName === null ? hasWarnings ? " 미리보기에서 안내한 제외 항목과 변환 손실을 확인해 주세요." : "" : ` 이어서 ${nextFileName}부터 다시 골라 주세요.`}`,
      },
    };
  }

  const runtime = await (options.loadArchiveApplyRuntime?.()
    ?? import("../studio-archive-import-apply"));
  if (pending.kind === "ora") {
    const draft = await runtime.prepareStudioOpenRasterImportPage(pending.result, {
      canvasWidth: options.canvasWidth,
      createId: options.createId,
      signal: options.signal,
      limits: { maxEmbeddedBytes: options.maxEmbeddedBytes },
    });
    let pages: PageState[];
    let selectedPageId: string | undefined;
    if (options.choice === "current-page") {
      pages = options.pages.map((page) => page.id === options.anchorPageId
        ? {
            ...page,
            canvasH: Math.max(page.canvasH, draft.canvasH),
            elements: [...page.elements, ...draft.elements] as El[],
            groups: [...(page.groups ?? []), ...(draft.groups ?? [])],
          }
        : page);
    } else {
      const page = importedPage(draft, options);
      pages = [...options.pages];
      pages.splice(index + 1, 0, page);
      selectedPageId = page.id;
    }
    const warnings = pending.result.warnings.length;
    return {
      pages,
      ...(selectedPageId ? { selectedPageId } : {}),
      status: {
        tone: warnings > 0 ? "warn" : "good",
        text: `OpenRaster 레이어 ${pending.result.layers.length}개를 적용했어요.${
          warnings > 0 ? ` 호환 알림 ${warnings}건을 확인해 주세요.` : ""
        }`,
      },
    };
  }

  const drafts = await runtime.prepareStudioCbzImportPages(pending.result, {
    canvasWidth: options.canvasWidth,
    createId: options.createId,
    signal: options.signal,
    existingPageCount: options.pages.length,
    limits: { maxEmbeddedBytes: options.maxEmbeddedBytes },
  });
  const addedPages = drafts.map((draft) => importedPage(draft, options));
  const pages = [...options.pages];
  pages.splice(index + 1, 0, ...addedPages);
  const warnings = pending.result.warnings.length;
  return {
    pages,
    ...(addedPages[0] ? { selectedPageId: addedPages[0].id } : {}),
    status: {
      tone: warnings > 0 ? "warn" : "good",
      text: `CBZ ${addedPages.length}페이지를 현재 페이지 뒤에 추가했어요.${
        warnings > 0 ? ` 메타데이터 알림 ${warnings}건을 확인해 주세요.` : ""
      }`,
    },
  };
}
