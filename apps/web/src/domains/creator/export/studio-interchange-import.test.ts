import { beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { ClipDocumentError } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { StudioClipImportError } from "../workspace/clip-interchange";
import { archiveInspectionErrorMessage } from "./studio-archive-inspection-error";
import { importCommitErrorMessage } from "./studio-import-commit-error";
import { createLazyStudioInterchangeImportOrchestration } from "../runtime-leaves/studio-interchange-import-cancel";
import { createStudioInterchangeImportOrchestration, type StudioInterchangeImportOrchestrationInput } from "./studio-interchange-import";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { PageState } from "../project/page-state";
import type { PsdImportResult } from "../studio-psd-import";
import type { StudioPsdImportOptions } from "./psd-import-progress";
import type { StudioClipWorkImportOptions, StudioClipWorkImportResult } from "../workspace/clip-work-import";
import { summarizeStudioInterchangeLoss, type StudioInterchangeLossConstraint } from "../workspace/interchange-loss-preview";
import type { ChangeEvent } from "react";

const { importPsd, importClip, importClipWork } = vi.hoisted(() => ({ importPsd: vi.fn(), importClip: vi.fn(), importClipWork: vi.fn() }));
vi.mock("../workspace/clip-interchange", async (importOriginal) => ({ ...await importOriginal<typeof import("../workspace/clip-interchange")>(), importStudioClipToFit: importClip }));
vi.mock("../workspace/clip-work-import", () => ({ importStudioClipWork: importClipWork }));
vi.mock("./studio-document-export-loaders", () => ({
  loadStudioPsdImportModule: async () => ({ importPsdFile: importPsd, psdImportResultMessage: () => "원본 레이어 1개" }),
}));

const result: PsdImportResult = {
  layerPixelStorage: "native-png", sourceWidth: 100, sourceHeight: 100, scale: 1, skipped: [],
  elements: [{ id: "layer", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 100, height: 100, rotation: 0 }],
};
function fileEvent(): ChangeEvent<HTMLInputElement> {
  return { target: { files: [new File([], "original.psd")], value: "original.psd" } } as unknown as ChangeEvent<HTMLInputElement>;
}
function setup() {
  const page = { id: "page", elements: [] } as unknown as PageState;
  const input: StudioInterchangeImportOrchestrationInput = {
    interchangeImportBusy: false, psdImportBusy: false, pages: [page], activePage: page,
    master: { elements: [] }, isMobile: false, collaborationDocumentLocked: false,
    activePageMutationLocked: false, pendingInterchangeImport: null,
    interchangeImportChoice: "new-page", willImportChoice: null,
    documentImportEpochRef: { current: 0 }, documentImportOperationRef: { current: null },
    interchangeImportAbortRef: { current: null },
    captureStudioMutationTicket: vi.fn(() => ({} as StudioEditorMutationTicket)),
    canApplyStudioMutation: vi.fn(() => true), commitPages: vi.fn(() => true),
    setCurrentPageId: vi.fn(), setError: vi.fn(), setInterchangeImportBusy: vi.fn(),
    setInterchangeImportStatus: vi.fn(), setPsdImportBusy: vi.fn(), setPsdImportStatus: vi.fn(),
    setPendingInterchangeImport: vi.fn(), setInterchangeImportChoice: vi.fn(),
    setWillImportChoice: vi.fn(), setProjectActionsOpen: vi.fn(),
  };
  return { input, handlers: createStudioInterchangeImportOrchestration(input) };
}

beforeEach(() => { importPsd.mockReset().mockResolvedValue(result); });

describe("여러 쪽짜리 CLIP 작품", () => {
  const lossPreview = { format: "clip", source: { pageCount: 3 }, result: { pageCount: 2 } } as const;
  const clipPage = (name: string) => ({ name, pageWidth: null, result: { canvasHeight: 500, paper: null, drawingAssist: null, printFrames: null, elements: [], groups: [] } });
  const work = (count = 2): StudioClipWorkImportResult => ({ fileName: "책.cmc", nextFileName: null, lossPreview, pages: Array.from({ length: count }, (_value, index) => clipPage(`${index + 1}쪽`)) }) as unknown as StudioClipWorkImportResult;
  const event = (...names: readonly string[]) => ({ target: { files: names.map((name) => new File(["x"], name)), value: "x" } }) as unknown as ChangeEvent<HTMLInputElement>;
  const texts = (input: StudioInterchangeImportOrchestrationInput): readonly (string | undefined)[] => vi.mocked(input.setInterchangeImportStatus).mock.calls.map(([status]) => status?.text);

  beforeEach(() => { importClipWork.mockReset().mockResolvedValue(work()); });

  it.each([
    { names: ["그림.CLIP"], reader: importClip, expected: ".clip" },
    { names: ["작품.cmc"], reader: importClipWork, expected: ".cmc" },
    { names: ["1.clip", "작품.CMC"], reader: importClipWork, expected: ".cmc" },
  ])("손상된 $names 파일은 가져오기를 멈추고 다시 고를 파일을 두 곳에 알린다", async ({ names, reader, expected }) => {
    const previous = useI18n.getState().lang;
    try {
      for (const lang of ["ko", "en"]) {
        useI18n.setState({ lang });
        const { input, handlers } = setup();
        const cause = new ClipDocumentError("CSFCHUNK 컨테이너가 아니다", "container-invalid");
        reader.mockRejectedValueOnce(new StudioClipImportError("원고를 읽지 못했어요.", "decode", { cause }));
        await handlers.handleImportInterchangeArchive(event(...names));
        const message = texts(input).at(-1);
        expect(message).toContain(expected);
        if (expected === ".cmc") expect(message).toContain(".clip");
        else expect(message).not.toContain(".cmc");
        expect(message).toContain(lang === "ko" ? "골라 주세요" : "Choose");
        expect(message).not.toMatch(/CSFCHUNK|container-invalid/u);
        if (lang === "en") expect(message).not.toMatch(/[가-힣]/u);
        expect(input.setInterchangeImportStatus).toHaveBeenLastCalledWith({ tone: "bad", text: message });
        expect(input.setError).toHaveBeenCalledWith(message);
        expect(input.setPendingInterchangeImport).not.toHaveBeenCalled();
        expect(input.commitPages).not.toHaveBeenCalled();
        expect(input.setInterchangeImportBusy).toHaveBeenLastCalledWith(false);
      }
    } finally {
      useI18n.setState({ lang: previous });
    }
  });

  it("취소한 뒤 도착한 형식 오류는 취소 안내를 덮지 않는다", async () => {
    const { input, handlers } = setup();
    importClipWork.mockImplementationOnce(async () => {
      handlers.cancelInterchangeImport();
      const cause = new ClipDocumentError("읽지 못한 파일", "container-invalid");
      throw new StudioClipImportError("실패", "decode", { cause });
    });
    await handlers.handleImportInterchangeArchive(event("작품.cmc"));
    expect(texts(input).at(-1)).toContain("취소");
    expect(input.setError).not.toHaveBeenCalled();
    expect(input.commitPages).not.toHaveBeenCalled();
  });

  it("고른 파일을 모두 넘기고, 바꾸는 동안 몇 번째 페이지인지 보인다", async () => {
    const { input, handlers } = setup();
    importClipWork.mockImplementation(async (_files: readonly File[], { onProgress }: StudioClipWorkImportOptions) => {
      onProgress?.({ page: 2, total: 3 });
      return work();
    });
    await handlers.handleImportInterchangeArchive(event("책.cmc", "메모.txt", "page1.clip", "page2.clip"));
    const [files, options] = importClipWork.mock.calls[0]!;
    expect(files.map(({ name }: File) => name)).toEqual(["책.cmc", "page1.clip", "page2.clip"]);
    expect(options).toMatchObject({ canvasWidth: 720, maxPages: 199, signal: expect.any(AbortSignal) });
    expect(texts(input)).toContain("CLIP 원고 2/3페이지를 편집 가능 요소로 바꾸는 중…");
    expect(input.setPendingInterchangeImport).toHaveBeenCalledWith({ kind: "clip-work", fileName: "책.cmc", result: work(), preview: lossPreview });
    expect(input.setInterchangeImportChoice).toHaveBeenCalledWith("new-page");
    expect(texts(input).at(-1)).toBe("CLIP 원고 2페이지를 검증했어요. 적용 전 손실을 확인해 주세요.");
    expect(input.setInterchangeImportBusy).toHaveBeenLastCalledWith(false);
  });

  it("취소한 뒤에 온 진행 알림과 결과는 버린다", async () => {
    const { input, handlers } = setup();
    let finish!: (value: StudioClipWorkImportResult) => void;
    importClipWork.mockImplementation(() => new Promise<StudioClipWorkImportResult>((resolve) => { finish = resolve; }));
    const pending = handlers.handleImportInterchangeArchive(event("a.clip", "b.clip"));
    await vi.waitFor(() => expect(importClipWork).toHaveBeenCalledTimes(1));
    handlers.cancelInterchangeImport();
    const shown = texts(input).length;
    (importClipWork.mock.calls[0]![1] as StudioClipWorkImportOptions).onProgress?.({ page: 2, total: 2 });
    finish(work());
    await pending;
    expect(texts(input)).toHaveLength(shown);
    expect(input.setPendingInterchangeImport).not.toHaveBeenCalled();
  });

  it("페이지가 가득 찬 원고에는 읽기 전에 알린다", async () => {
    const { input } = setup();
    const full = { ...input, pages: Array.from({ length: 200 }, (_value, index) => ({ ...input.activePage, id: `page-${index}` })) };
    await createStudioInterchangeImportOrchestration(full).handleImportInterchangeArchive(event("책.cmc"));
    expect(importClipWork).not.toHaveBeenCalled();
    expect(texts(input).at(-1)).toContain("기존 페이지를 정리한 뒤 CLIP 원고를 가져와 주세요");
    await createStudioInterchangeImportOrchestration(full).handleImportInterchangeArchive(event("책.cbz"));
    expect(texts(input).at(-1)).toContain("기존 페이지를 정리한 뒤 CBZ를 가져와 주세요");
    // 지금 페이지에 얹을 수 있는 형식은 일단 읽는다.
    await createStudioInterchangeImportOrchestration(full).handleImportInterchangeArchive(event("그림.ora"));
    expect(texts(input).at(-1)).not.toContain("저장 한도");
  });

  it("페이지가 가득 차면 한 장짜리도 새 페이지로 넣지 않는다", async () => {
    const { input } = setup();
    const pages = Array.from({ length: 200 }, (_value, index) => ({ ...input.activePage, id: index === 0 ? "page" : `page-${index}` }));
    const pending = { kind: "clip", fileName: "그림.clip", result: clipPage("1쪽").result, preview: lossPreview } as unknown as NonNullable<StudioInterchangeImportOrchestrationInput["pendingInterchangeImport"]>;
    await createStudioInterchangeImportOrchestration({ ...input, pages, pendingInterchangeImport: pending }).applyPendingInterchangeImport("new-page");
    expect(texts(input).at(-1)).toContain("현재 페이지 위에 배치하거나 기존 페이지를 정리해 주세요");
    expect(input.commitPages).not.toHaveBeenCalled();
  });

  it("검증한 결과의 손실에 따라 상태의 색을 고른다", async () => {
    const tones: (string | undefined)[] = [];
    for (const severity of ["notice", "warning"]) {
      const { input, handlers } = setup();
      importClipWork.mockResolvedValue({ ...work(), lossPreview: { ...lossPreview, constraints: [{ category: "pages", severity, message: "알림" }] } });
      await handlers.handleImportInterchangeArchive(event("책.cmc"));
      tones.push(vi.mocked(input.setInterchangeImportStatus).mock.calls.at(-1)?.[0]?.tone);
    }
    expect(tones).toEqual(["good", "warn"]);
  });

  it("바꾼 페이지를 지금 페이지 뒤에 넣고, 저장 한도를 넘으면 넣지 않는다", async () => {
    const { input } = setup();
    const pending = { kind: "clip-work", fileName: "책.cmc", result: work(3), preview: lossPreview } as const;
    await createStudioInterchangeImportOrchestration({ ...input, pendingInterchangeImport: pending }).applyPendingInterchangeImport(null);
    const [pages] = vi.mocked(input.commitPages).mock.calls[0]!;
    expect(pages.map(({ id, name }) => name ?? id)).toEqual(["page", "1쪽", "2쪽", "3쪽"]);
    expect(input.setCurrentPageId).toHaveBeenCalledWith(pages[1]!.id);
    expect(input.setPendingInterchangeImport).toHaveBeenLastCalledWith(null);

    vi.mocked(input.commitPages).mockClear();
    const crowded = Array.from({ length: 198 }, (_value, index) => ({ ...input.activePage, id: index === 0 ? "page" : `page-${index}` }));
    await createStudioInterchangeImportOrchestration({ ...input, pages: crowded, pendingInterchangeImport: pending }).applyPendingInterchangeImport(null);
    expect(input.commitPages).not.toHaveBeenCalled();
    expect(texts(input).at(-1)).toContain("CLIP 원고를 추가하면 프로젝트 저장 한도 200페이지를 넘어요");
  });

  it("다른 형식을 여럿 고르면 하나만 고르라고 알린다", async () => {
    const { input, handlers } = setup();
    await handlers.handleImportInterchangeArchive(event("a.ora", "b.cbz"));
    expect(texts(input)).toEqual([expect.stringContaining("한 번에 파일 하나만 가져와요")]);
    expect(input.setInterchangeImportBusy).not.toHaveBeenCalled();
  });

  it("먼저 읽는 쪽도 고른 파일을 모두 넘긴다", async () => {
    const { input } = setup();
    const picked = event("a.clip", "b.clip");
    await createLazyStudioInterchangeImportOrchestration(input).handleImportInterchangeArchive(picked);
    expect(importClipWork.mock.calls[0]![0]).toHaveLength(2);
    expect(picked.target.value).toBe("");
    // 고르지 않고 창을 닫으면 아무 일도 하지 않는다.
    const { input: untouched } = setup();
    await createLazyStudioInterchangeImportOrchestration(untouched).handleImportInterchangeArchive(event());
    expect(untouched.setInterchangeImportBusy).not.toHaveBeenCalled();
    expect(untouched.setInterchangeImportStatus).not.toHaveBeenCalled();
  });
});

describe.each([["한 장", "그림.clip"], ["여러 장", "책.cmc"]])("서버 저장 한도를 넘는 CLIP 원고: %s", (_kind, fileName) => {
  const picture = (megabytes: number) => ({ id: "picture", type: "image", src: `data:image/png;base64,${"A".repeat(megabytes * 1024 * 1024)}` });

  /** 그림이 `opened`MB인 원고에 `imported`MB를 가져왔을 때 적용하기 전에 보이는 것. */
  async function inspect(opened: number, imported: number, constraints: readonly StudioInterchangeLossConstraint[] = []) {
    const lossPreview = { format: "clip", source: {}, result: {}, constraints } as const;
    const converted = { skipped: [], codecNotices: [], summary: { layers: 1 }, elements: [picture(imported)], lossPreview };
    importClip.mockResolvedValue(converted);
    importClipWork.mockResolvedValue({ fileName, nextFileName: null, lossPreview, pages: [{ result: converted }] });
    const { input } = setup();
    const master = { elements: [picture(opened)] } as unknown as StudioInterchangeImportOrchestrationInput["master"];
    await createStudioInterchangeImportOrchestration({ ...input, master })
      .handleImportInterchangeArchive({ target: { files: [new File(["x"], fileName)], value: "x" } } as unknown as ChangeEvent<HTMLInputElement>);
    const pending = vi.mocked(input.setPendingInterchangeImport).mock.calls[0]?.[0];
    if (typeof pending !== "object" || pending === null) throw new Error("미리보기가 열리지 않았어요.");
    const { canConfirm, description } = summarizeStudioInterchangeLoss(pending.preview);
    return { canConfirm, description, tone: vi.mocked(input.setInterchangeImportStatus).mock.calls.at(-1)?.[0]?.tone };
  }

  it("가져온 그림만으로 넘으면 적용하기 전에 머리글에서 크기와 길을 알린다", async () => {
    const shown = await inspect(0, 16);
    expect(shown).toMatchObject({ canConfirm: true, tone: "warn" });
    expect(shown.description).toMatch(/16\.1MB 이상이라 서버 저장 한도 15MB.*이 기기 자동 저장은 그대로.*아카이브 백업/u);
  });

  it("이미 열린 원고와 합쳐서 넘어도 알리고, 넘지 않으면 말하지 않는다", async () => {
    expect((await inspect(8, 8)).description).toContain("서버 저장 한도 15MB");
    const small = await inspect(6, 8);
    expect(small.description).not.toContain("서버 저장 한도");
    expect(small.tone).toBe("good");
  });

  it("가져올 수 없는 파일에는 막은 까닭만 보인다", async () => {
    const blocked = await inspect(0, 16, [{ category: "editability", gate: "blocking", message: "이 기기의 포함 한도를 넘어요." }]);
    expect(blocked.canConfirm).toBe(false);
    expect(blocked.description).not.toContain("서버 저장 한도");
  });
});

describe(".clip 한 장", () => {
  it("이 기기의 한도에 맞춰 바꾸고, 빠지거나 읽지 못한 것이 있으면 경고한다", async () => {
    const lossPreview = { format: "clip", source: {}, result: {} } as const;
    const notice = (isUnsupported: boolean) => ({ code: "code", message: "알림", count: 1, isUnsupported });
    const statuses: (readonly [string | undefined, string | undefined])[] = [];
    for (const [skipped, codecNotices] of [[[], [notice(false)]], [[{ layerName: "선", kind: "벡터", reason: "까닭" }], []], [[], [notice(false), notice(true)]]]) {
      importClip.mockResolvedValue({ skipped, codecNotices, summary: { layers: 3 }, lossPreview });
      const { input, handlers } = setup();
      await handlers.handleImportInterchangeArchive({ target: { files: [new File(["x"], "그림.clip")], value: "x" } } as unknown as ChangeEvent<HTMLInputElement>);
      const status = vi.mocked(input.setInterchangeImportStatus).mock.calls.at(-1)?.[0];
      statuses.push([status?.tone, status?.text]);
    }
    expect(importClip.mock.calls[0]![1]).toMatchObject({ canvasWidth: 720, maxEmbeddedBytes: 128 * 1024 * 1024, signal: expect.any(AbortSignal) });
    expect(statuses).toEqual(["good", "warn", "warn"].map((tone) => [tone, "CLIP 레이어 3개를 검증했어요. 적용 전 손실과 배치 방식을 확인해 주세요."]));
  });
});

describe("PSD import operation ownership", () => {
  it("uses native-pixel import with a signal and retains the existing loss preview confirmation", async () => {
    const { input, handlers } = setup();
    const event = fileEvent();
    await handlers.handleImportPsd(event);
    expect(event.target.value).toBe("");
    expect(importPsd).toHaveBeenCalledTimes(1);
    expect(importPsd.mock.calls[0]?.[3]).toMatchObject({ signal: expect.any(AbortSignal), onProgress: expect.any(Function) });
    expect(input.setPendingInterchangeImport).toHaveBeenCalledWith(expect.objectContaining({ kind: "psd", result }));
    expect(input.commitPages).not.toHaveBeenCalled();
    expect(input.setPsdImportBusy).toHaveBeenLastCalledWith(false);
    expect(input.interchangeImportAbortRef.current).toBeNull();
  });

  it("cancels before lazy imports finish without invoking the decoder", async () => {
    const { input, handlers } = setup();
    const pending = handlers.handleImportPsd(fileEvent());
    handlers.cancelInterchangeImport();
    await pending;
    expect(importPsd).not.toHaveBeenCalled();
    expect(input.documentImportOperationRef.current).toBeNull();
    expect(input.setPsdImportBusy).toHaveBeenLastCalledWith(false);
    expect(input.setPendingInterchangeImport).not.toHaveBeenCalled();
  });

  it("ignores late progress and results after cancellation", async () => {
    let finish!: (value: PsdImportResult) => void;
    importPsd.mockImplementation(() => new Promise<PsdImportResult>((resolve) => { finish = resolve; }));
    const { input, handlers } = setup();
    const pending = handlers.handleImportPsd(fileEvent());
    await vi.waitFor(() => expect(importPsd).toHaveBeenCalledTimes(1));
    const options = importPsd.mock.calls[0]?.[3] as StudioPsdImportOptions;
    handlers.cancelInterchangeImport();
    expect(options.signal?.aborted).toBe(true);
    const statusCalls = vi.mocked(input.setPsdImportStatus).mock.calls.length;
    options.onProgress?.({ stage: "complete", completedLayers: 1, totalLayers: 1 });
    expect(vi.mocked(input.setPsdImportStatus).mock.calls).toHaveLength(statusCalls);
    finish(result);
    await pending;
    expect(input.setPendingInterchangeImport).not.toHaveBeenCalled();
    expect(input.commitPages).not.toHaveBeenCalled();
    expect(input.setError).not.toHaveBeenCalled();
  });

  it("an older cancelled import cannot clear the newer import's busy state or controller", async () => {
    const completions: ((value: PsdImportResult) => void)[] = [];
    importPsd.mockImplementation(() => new Promise<PsdImportResult>((resolve) => { completions.push(resolve); }));
    const { input, handlers } = setup();
    const first = handlers.handleImportPsd(fileEvent());
    await vi.waitFor(() => expect(importPsd).toHaveBeenCalledTimes(1));
    handlers.cancelInterchangeImport();
    const second = handlers.handleImportPsd(fileEvent());
    await vi.waitFor(() => expect(importPsd).toHaveBeenCalledTimes(2));
    const secondController = input.interchangeImportAbortRef.current;
    completions[0]?.(result);
    await first;
    expect(input.interchangeImportAbortRef.current).toBe(secondController);
    expect(input.setPsdImportBusy).toHaveBeenLastCalledWith(true);
    expect(input.setPendingInterchangeImport).not.toHaveBeenCalled();
    completions[1]?.(result);
    await second;
    expect(input.setPendingInterchangeImport).toHaveBeenCalledTimes(1);
    expect(input.setPsdImportBusy).toHaveBeenLastCalledWith(false);
  });

  it("does not apply a result to a document whose mutation ticket is no longer valid", async () => {
    const { input, handlers } = setup();
    importPsd.mockImplementation(async () => {
      vi.mocked(input.canApplyStudioMutation).mockReturnValue(false);
      return result;
    });
    await handlers.handleImportPsd(fileEvent());
    expect(input.setPendingInterchangeImport).not.toHaveBeenCalled();
    expect(input.commitPages).not.toHaveBeenCalled();
    expect(input.setPsdImportBusy).toHaveBeenLastCalledWith(false);
  });

  it("surfaces PSD decode failures to both setPsdImportStatus and setError", async () => {
    const { input, handlers } = setup();
    importPsd.mockRejectedValueOnce(new Error("손상된 PSD 헤더"));
    await handlers.handleImportPsd(fileEvent());
    expect(input.setPsdImportStatus).toHaveBeenCalledWith({
      text: "손상된 PSD 헤더",
      tone: "warn",
    });
    expect(input.setError).toHaveBeenCalledWith("손상된 PSD 헤더");
    expect(input.setPsdImportBusy).toHaveBeenLastCalledWith(false);
  });
});

describe("가져오기 단계별 오류 표시", () => {
  it("검사와 적용 단계에 해당하는 제작 형식의 오류만 해석한다", () => {
    const archive = { code: "ABORTED", variant: "aborted" };
    const cbz = { ...archive, name: "StudioCbzError" };
    const ora = { ...archive, name: "StudioOpenRasterError" };
    const will = { name: "AbortError", code: "aborted" };
    const psd = { name: "StudioPsdImportError", code: "headerTooShort" };
    expect(archiveInspectionErrorMessage(cbz)).toContain("CBZ");
    expect(archiveInspectionErrorMessage(ora)).toContain("OpenRaster");
    expect(archiveInspectionErrorMessage(will)).toContain("WILL");
    expect(importCommitErrorMessage(will)).toBe(archiveInspectionErrorMessage(will));
    expect(importCommitErrorMessage(psd)).toContain("PSD");
    expect(importCommitErrorMessage(cbz)).toBe("문서 가져오기를 적용하지 못했어요.");
    expect(archiveInspectionErrorMessage(psd)).toBe("문서 파일을 안전하게 검사하지 못했어요.");
  });

  it("다른 오류는 원래 메시지를 보존한다", () => {
    const error = new Error("같은 원고가 다른 창에서 변경됐어요.");
    expect(archiveInspectionErrorMessage(error)).toBe(error.message);
    expect(importCommitErrorMessage(error)).toBe(error.message);
  });
});
