// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";

import { deviceKey, records, writeDevice } from "../planning/__tests__/planning-device-database";
import { getStudioServerAiStatus } from "../workspace/server-ai-client";

import { createStudioAiComicDirectorApiClient, type StudioAiComicDirectorApiClient } from "./studio-ai-comic-director-api";
import { createStudioAiComicDirectorSession, studioAiComicDirectorStorageKey, type StudioAiComicDirectorJob } from "./studio-ai-comic-director-session";
import { createEmptyStudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import {
  StudioAiComicDirectorPanel,
  type StudioAiComicDirectorPanelProps,
} from "./StudioAiComicDirectorPanel";

import { STUDIO_FREE_EXTEND_INSTRUCTION } from "./studio-ai-free-image-extend-prompt";
import { scenarioImageInputFingerprint } from "./studio-scenario-candidate-workflow";
import type { ScenarioImageLayerManifest, ScenarioImageQualityReport, ScenarioPreviewItem } from "../workspace/scenario-layout";
import { buildCharacterCanonSheet, CHARACTER_CANON_STORAGE_KEY, emptyCharacterCanonDocument } from "./canon/studio-character-canon";

vi.mock("./StudioDirectorMaskEditor", () => ({
  StudioDirectorMaskEditor: ({ onChange }: { readonly onChange: (mask: string) => void }) => (
    <button type="button" onClick={() => onChange("data:image/png;base64,bWFzaw==")}>시험 마스크 준비</button>
  ),
}));

const media = vi.hoisted(() => ({
  analyze: vi.fn(),
  decompose: vi.fn(),
  repair: vi.fn(),
}));
const freeMedia = vi.hoisted(() => ({ repair: vi.fn(), extend: vi.fn(), check: vi.fn() }));
vi.mock("./studio-ai-free-image-extend", () => ({
  checkStudioFreeExtend: freeMedia.check,
  extendStudioAiComicImageWithFreeImage: freeMedia.extend,
}));
vi.mock("./studio-ai-free-image-repair", () => ({
  repairStudioAiComicImageRegionWithFreeImage: freeMedia.repair,
}));
vi.mock("./studio-ai-comic-director-media", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-ai-comic-director-media")>(),
  analyzeStudioAiComicCandidate: media.analyze,
  decomposeStudioAiComicCandidate: media.decompose,
  repairStudioAiComicImageRegion: media.repair,
}));

function deferred<T>() {
  let finish: (value: T) => void = () => { throw new Error("응답을 준비하지 못했습니다."); };
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, finish };
}

const PNG_A = "data:image/png;base64,YQ==";
const PNG_B = "data:image/png;base64,Yg==";
const PNG_REPAIR = "data:image/png;base64,Yw==";
const timestamp = "2026-11-26T00:00:00.000Z";
const repairConfig = {
  apiKey: "synthetic-review-key",
  baseUrl: "https://example.invalid/v1",
  imageGenerationPath: "/images/generations",
  imageEditPath: "/images/edits",
  chatCompletionsPath: "/chat/completions",
  imageModel: "synthetic",
  textModel: "synthetic",
};
function twoCandidates(): ScenarioPreviewItem {
  const first = PREVIEW[0];
  if (!first) throw new Error("시험 장면이 없습니다.");
  const signature = scenarioImageInputFingerprint(first);
  return {
    ...first,
    selectedImageCandidateId: "source-a",
    imageDataUrl: PNG_A,
    imageCandidates: [
      { id: "source-a", imageDataUrl: PNG_A, inputFingerprint: signature, createdAt: timestamp },
      { id: "source-b", imageDataUrl: PNG_B, inputFingerprint: signature, createdAt: timestamp },
    ],
  };
}
function enterMask() {
  fireEvent.click(screen.getByRole("button", { name: "시험 마스크 준비" }));
}
const repairResult = {
  ok: true,
  data: {
    imageDataUrl: PNG_REPAIR,
    repair: {
      version: 1, target: "hands", parentCandidateId: "source-a", maskFingerprint: "synthetic",
      prompt: "synthetic", provider: "mock", model: "synthetic", createdAt: timestamp,
    },
  },
} as const;

const PREVIEW: ScenarioPreviewItem[] = [
  {
    frame: { x: 24, y: 24, width: 672, height: 480 },
    bubbles: [],
    beatType: "setup",
    summary: "비 내리는 폐역",
    imagePrompt: "비 내리는 폐역에 서하가 들어선다.",
    dialogue: "",
    aspect: "landscape",
  },
  {
    frame: { x: 24, y: 528, width: 672, height: 480 },
    bubbles: [],
    beatType: "turn",
    summary: "유진을 발견",
    imagePrompt: "어둠 속 유진이 웃고 있다.",
    dialogue: "유진: 오랜만이야, 서하.",
    aspect: "landscape",
  },
];

function props(
  overrides: Partial<StudioAiComicDirectorPanelProps> = {},
): StudioAiComicDirectorPanelProps {
  return {
    open: true,
    onClose: vi.fn(),
    textConfigured: true,
    imageConfigured: true,
    imageReferenceDocument: createEmptyStudioAiImageReferenceDocument(),
    imageReferenceAssetOptions: [],
    imageReferencesLoading: false,
    imageReferenceMissingCount: 0,
    onImageReferenceDocumentChange: vi.fn(),
    storyText: "비 오는 밤, 서하가 폐역에서 유진을 발견한다.",
    onStoryTextChange: vi.fn(),
    sceneCountHint: 2,
    onSceneCountHintChange: vi.fn(),
    applyTarget: "current-page",
    onApplyTargetChange: vi.fn(),
    busy: false,
    stageLabel: null,
    progress: null,
    error: null,
    preview: PREVIEW,
    textProvenance: null,
    onGenerate: vi.fn(),
    onGenerateImages: vi.fn(),
    onChangeScene: vi.fn(),
    onRemoveScene: vi.fn(),
    onRegenerateScene: vi.fn(),
    regeneratingIndex: null,
    onCancel: vi.fn(),
    onApply: vi.fn(),
    onDiscard: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("StudioAiComicDirectorPanel", () => {
  it("텍스트 AI 연결 없이 번호 원고 가져오기를 실행한다", () => {
    const onGenerate = vi.fn();
    render(<StudioAiComicDirectorPanel {...props({
      textConfigured: false,
      preview: null,
      storyText: "Page 1\nPanel 1\nDialogue: 서하: 여기에 있어.",
      error: "네트워크 연결을 확인해 주세요.",
      onGenerate,
    })} />);

    const action = screen.getByRole("button", { name: "번호 원고 가져오기" });
    expect(action.hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("combobox", { name: /컷 수/u })).toBeNull();
    fireEvent.click(action);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(onGenerate).toHaveBeenCalledTimes(2);
  });

  it("텍스트 AI 연결이 없으면 일반 이야기에서 실행과 재시도를 모두 막는다", () => {
    render(<StudioAiComicDirectorPanel {...props({
      textConfigured: false,
      preview: null,
      error: "네트워크 연결을 확인해 주세요.",
    })} />);

    expect(screen.getByRole("button", { name: "컷 구성 만들기" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  });

  it.each(["selected", "matched"] as const)("%s 캐논 적용 한도 실패를 실제 컷 연출 화면에 알리고 후보와 승인을 보존한다", async (mode) => {
    const originalAuth = useApp.getState();
    useApp.setState({ userId: null, sessionToken: null, authGeneration: originalAuth.authGeneration + 1 });
    const sheet = buildCharacterCanonSheet({ name: "유진", appearance: "검은 단발", outfit: "", tags: [],
      referenceImage: null, referenceSource: null, referenceLabel: null,
      writingGuide: { sourceId: "source", label: "차분한 유형", speechEndings: ["~군요"], sampleLines: ["반가워요."], forbiddenLines: [], visualDirection: "편지를 접는다." } });
    localStorage.setItem(CHARACTER_CANON_STORAGE_KEY, JSON.stringify({ ...emptyCharacterCanonDocument(), sheets: [sheet] }));
    const reviewed = twoCandidates();
    const preview = [{ ...reviewed, dialogue: "유진: 안녕.", approvedImageCandidateId: "source-a", approvalRevision: 4 },
      { ...reviewed, dialogue: "유진: 다시 왔구나.", imagePrompt: "가".repeat(4_000) }];
    const original = JSON.stringify(preview);
    const onChangeScene = vi.fn();
    try {
      render(<StudioAiComicDirectorPanel {...props({ preview, onChangeScene })} />);
      fireEvent.click(screen.getByRole("button", { name: /컷 연출/u }));
      const character = await screen.findByRole("button", { name: /유진.*시트 등록됨/u });
      fireEvent.click(screen.getByRole("button", { name: "전체 선택" }));
      if (mode === "selected") {
        fireEvent.click(character);
        fireEvent.click(screen.getByRole("button", { name: "선택한 2컷에 캐논 반영" }));
      } else fireEvent.click(screen.getByTestId("director-auto-bind-canon-btn"));
      expect((await screen.findByRole("alert")).textContent).toContain("원고·승인·후보는 그대로 유지했어요");
      expect(screen.queryByText(/캐릭터를 2개 컷의 프롬프트에 반영했어요/u)).toBeNull();
      expect(onChangeScene).not.toHaveBeenCalled();
      expect(JSON.stringify(preview)).toBe(original);
    } finally {
      cleanup(); localStorage.removeItem(CHARACTER_CANON_STORAGE_KEY); localStorage.removeItem(`${CHARACTER_CANON_STORAGE_KEY}:pending`);
      useApp.setState({ userId: originalAuth.userId, sessionToken: originalAuth.sessionToken, authGeneration: originalAuth.authGeneration });
    }
  });

  it("opens the reviewed plan as an accessible four-stage production flow", () => {
    render(<StudioAiComicDirectorPanel {...props()} />);

    expect(screen.getByRole("dialog", { name: /AI 코믹 디렉터/u })).toBeTruthy();
    expect(
      screen.getByRole("navigation", { name: "AI 코믹 디렉터 제작 단계" }),
    ).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "컷 1 제작 선택" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "1번 장면 그림 프롬프트" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /이야기·기준/u }));
    expect(screen.getByText("작품 바이블 · AI 이미지 참조 팩")).toBeTruthy();
  });

  it("generates only explicitly selected panels with the production profile variants", () => {
    const onGenerateImages = vi.fn();
    render(
      <StudioAiComicDirectorPanel
        {...props({ onGenerateImages })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "컷 2 제작 선택" }));
    fireEvent.click(
      screen.getByRole("button", { name: "선택한 1컷 제작하기" }),
    );

    expect(onGenerateImages).toHaveBeenCalledExactlyOnceWith({ indexes: [1], variants: 2 }, expect.any(Function));
    expect(screen.getByRole("button", { name: "선택한 1컷 제작하기" })).toBeTruthy();
    expect(screen.queryByText("후보를 만들고 사용할 결과 선택")).toBeNull();
    act(() => onGenerateImages.mock.calls[0]![1]());
    expect(screen.getByText("후보를 만들고 사용할 결과 선택")).toBeTruthy();
  });

  it("개인 이미지 키가 없어도 서버 무료 이미지 AI가 준비돼 있을 때만 선택 컷 제작을 연다", async () => {
    const publishStatus = async (body: unknown) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })));
      await act(async () => {
        await getStudioServerAiStatus();
      });
    };
    try {
      const onGenerateImages = vi.fn();
      await publishStatus({ configured: true });
      const view = render(<StudioAiComicDirectorPanel {...props({ imageConfigured: false, onGenerateImages })} />);
      fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "컷 2 제작 선택" }));
      fireEvent.click(screen.getByRole("button", { name: "선택한 1컷 제작하기" }));
      expect(onGenerateImages).not.toHaveBeenCalled();

      await publishStatus({
        configured: true,
        images: { configured: true, provider: "cloudflare", model: "@cf/black-forest-labs/flux-1-schnell", width: 1024, height: 1024, userDailyLimit: 10, requiresAuth: true },
      });
      fireEvent.click(screen.getByRole("button", { name: "선택한 1컷 제작하기" }));
      expect(onGenerateImages).toHaveBeenCalledExactlyOnceWith({ indexes: [1], variants: 2 }, expect.any(Function));
      view.unmount();
    } finally {
      await publishStatus({ configured: true });
      vi.unstubAllGlobals();
    }
  });

  it("확정한 그림과 설명이 빈 컷은 자동 선택에서 제외하며 직접 해제한 컷은 다시 표시할 때도 해제되어 있다", () => {
    const onGenerateImages = vi.fn();
    const preview = [{ ...PREVIEW[0]!, imageDataUrl: "data:image/png;base64,completed" }, PREVIEW[1]!, { ...PREVIEW[1]!, imagePrompt: "" }];
    const view = render(<StudioAiComicDirectorPanel {...props({ preview, onGenerateImages })} />);
    fireEvent.click(screen.getByRole("button", { name: /컷 연출/u }));
    const cut = (n: number) => screen.getByRole<HTMLInputElement>("checkbox", { name: `컷 ${n} 제작 선택` });
    expect([cut(1).checked, cut(2).checked, cut(3).checked]).toEqual([false, true, false]);
    fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
    view.rerender(<StudioAiComicDirectorPanel {...props({ preview: [...preview], onGenerateImages })} />);
    expect(cut(2).checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "그림 없는 컷 선택" }));
    fireEvent.click(screen.getByRole("button", { name: "선택한 1컷 제작하기" }));
    expect(onGenerateImages).toHaveBeenCalledExactlyOnceWith({ indexes: [1], variants: 2 }, expect.any(Function));
  });

  it("writes the chosen creative direction into the real image prompt before generation", () => {
    const onChangeScene = vi.fn();
    render(<StudioAiComicDirectorPanel {...props({ onChangeScene })} />);

    fireEvent.click(screen.getByRole("button", { name: /유진을 발견/u }));
    fireEvent.change(screen.getByRole("combobox", { name: "2번 장면 제작 방향" }), {
      target: { value: "cinematic" },
    });

    expect(onChangeScene).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        imagePrompt: expect.stringContaining("AI 코믹 디렉터 제작 방향: 시네마틱형"),
      }),
    );
  });

  it("is honest when targeted mask repair is not connected", () => {
    const prepared = PREVIEW.map((item, index) => ({
      ...item,
      imageDataUrl: `data:image/png;base64,${index}`,
    }));
    render(<StudioAiComicDirectorPanel {...props({ preview: prepared })} />);

    expect(screen.getByText(/마스크 영역 수리를 연결하지 않았어요/u)).toBeTruthy();
    expect(screen.getByRole("button", { name: "이 컷 전체 다시 제작" })).toBeTruthy();
  });

  it("previews exactly what will be added and uses the existing apply command", () => {
    const onApply = vi.fn();
    const onApplyTargetChange = vi.fn();
    render(
      <StudioAiComicDirectorPanel
        {...props({ onApply, onApplyTargetChange })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /마감·추가/u }));
    fireEvent.click(screen.getByRole("radio", { name: /다음 새 페이지/u }));
    fireEvent.click(screen.getByRole("button", { name: "현재 페이지에 적용" }));

    expect(onApplyTargetChange).toHaveBeenCalledWith("new-page");
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(screen.getByText("기존 레이어 변경")).toBeTruthy();
    expect(screen.getByText("없음")).toBeTruthy();
  });

  it("keeps selected work and cancellation visible while a job is running", () => {
    const onCancel = vi.fn();
    render(
      <StudioAiComicDirectorPanel
        {...props({
          busy: true,
          stageLabel: "검토한 장면 이미지 생성 중…",
          progress: { done: 1, total: 4 },
          onCancel,
        })}
      />,
    );

    expect(
      screen
        .getAllByRole("status")
        .some((status) => status.textContent?.includes("(1/4)")),
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

it("검수를 열기만 하면 기존 대본을 보존하고 변경 저장이 실패하면 같은 변경을 다시 확인한다", async () => {
  const prior = createStudioAiComicDirectorSession({ id: "review-device", storyText: "이미 쓴 대사", scenes: PREVIEW });
  const key = deviceKey("studio-director-drafts", studioAiComicDirectorStorageKey(prior.id));
  records.set(key, JSON.stringify(prior));
  const settings = props({ sessionId: prior.id, storyText: "이전 원고 대사" });
  const view = render(<StrictMode><StudioAiComicDirectorPanel {...settings} /></StrictMode>);
  await act(async () => {});
  expect(writeDevice).not.toHaveBeenCalled();
  writeDevice.mockRejectedValueOnce(new Error("quota"));
  fireEvent.click(screen.getByRole("button", { name: /제작·수리/u }));
  await screen.findByText(/검수 변경을 저장하지 못했어요/u);
  expect(JSON.parse(records.get(key)!).storyText).toBe("이미 쓴 대사");
  fireEvent.click(screen.getByRole("button", { name: "이 기기에 다시 저장" }));
  await waitFor(() => expect(screen.queryByText(/검수 변경을 저장하지 못했어요/u)).toBeNull());
  expect(JSON.parse(records.get(key)!)).toMatchObject({ storyText: "이미 쓴 대사", stage: "production" });
  view.unmount();
});

describe("개인 편집 키 없는 무료 마스크 수리", () => {
  const freeImages = { configured: true, provider: "cloudflare", model: "@cf/black-forest-labs/flux-1-schnell", width: 1024, height: 1024, userDailyLimit: 10, requiresAuth: true };
  const publishStatus = async (body: unknown) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })));
    await act(async () => {
      await getStudioServerAiStatus();
    });
  };
  afterEach(async () => {
    await publishStatus({ configured: true });
    vi.unstubAllGlobals();
    freeMedia.repair.mockReset();
    freeMedia.extend.mockReset();
    freeMedia.check.mockReset();
    media.repair.mockReset();
  });
  const freeReferences = { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 } as const;

  it("넓힐 곳이 없으면 작업 기록도 요청도 없이 알린다", async () => {
    await publishStatus({ configured: true, images: { ...freeImages, references: freeReferences } });
    freeMedia.check.mockResolvedValueOnce({ ok: false, code: "invalid_input", error: "이미 컷 비율과 같아 넓힐 곳이 없어요." });
    const createJob = vi.fn<StudioAiComicDirectorApiClient["createJob"]>();
    const sessionApiClient: StudioAiComicDirectorApiClient = { ...createStudioAiComicDirectorApiClient(), createJob };
    render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()], sessionId: "extend-not-needed", sessionApiClient })} />);

    fireEvent.click(screen.getByTestId("comic-director-free-extend-btn"));
    await waitFor(() => expect(screen.getByText("이미 컷 비율과 같아 넓힐 곳이 없어요.")).toBeTruthy());
    expect(freeMedia.check).toHaveBeenCalledWith({ sourceImageDataUrl: PNG_A, targetAspect: 672 / 480 });
    expect(freeMedia.extend).not.toHaveBeenCalled();
    expect(createJob).not.toHaveBeenCalled();
  });

  it("장면 이미지를 만드는 동안에는 넓히기·수리를 막고, 넓히는 동안에는 장면 생성을 막는다", async () => {
    await publishStatus({ configured: true, images: { ...freeImages, references: freeReferences } });
    const { rerender } = render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()], regeneratingIndex: 1 })} />);
    expect((screen.getByTestId("comic-director-free-extend-btn") as HTMLButtonElement).disabled).toBe(true);

    const pending = deferred<typeof repairResult>();
    freeMedia.check.mockResolvedValueOnce({ ok: true, data: { width: 1434, height: 1024 } });
    freeMedia.extend.mockReturnValueOnce(pending.promise);
    rerender(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates(), PREVIEW[1]!], regeneratingIndex: null })} />);
    fireEvent.click(screen.getByTestId("comic-director-free-extend-btn"));
    await waitFor(() => expect(freeMedia.extend).toHaveBeenCalledTimes(1));
    // 두 번째 컷(후보 없음)으로 가도 넓히는 동안에는 "이 컷 이미지 생성"을 누를 수 없다.
    fireEvent.click(screen.getByRole("button", { name: /컷 2/u }));
    expect((screen.getByRole("button", { name: "이 컷 이미지 생성" }) as HTMLButtonElement).disabled).toBe(true);
    // 첫 컷으로 돌아와 취소하면 넓히기 전용 문구를 보여 준다.
    fireEvent.click(screen.getByRole("button", { name: /컷 1/u }));
    fireEvent.click(screen.getByTestId("comic-director-repair-cancel-btn"));
    await act(async () => {
      pending.finish(repairResult);
    });
    await waitFor(() => expect(screen.getByText("컷 비율 넓히기를 취소했어요.")).toBeTruthy());
  });

  it("넓힌 후보에는 부분 수리가 아니라 컷 비율 확장 배지를 단다", async () => {
    const item = twoCandidates();
    const extended = {
      ...item,
      imageCandidates: [
        ...(item.imageCandidates ?? []),
        { id: "extended", imageDataUrl: PNG_REPAIR, inputFingerprint: item.imageCandidates![0]!.inputFingerprint, createdAt: timestamp, repair: { ...repairResult.data.repair, target: "outpaint" as const, prompt: STUDIO_FREE_EXTEND_INSTRUCTION } },
      ],
    };
    render(<StudioAiComicDirectorPanel {...props({ preview: [extended] })} />);
    expect(screen.getByText("컷 비율 확장")).toBeTruthy();
    expect(screen.queryByText("부분 수리")).toBeNull();
  });

  it("개인 키로 칠한 영역만 넓힌 수리 결과에는 컷 비율 확장이 아니라 영역 확장 배지를 단다", async () => {
    const item = twoCandidates();
    const outpainted = {
      ...item,
      imageCandidates: [
        ...(item.imageCandidates ?? []),
        { id: "outpainted", imageDataUrl: PNG_REPAIR, inputFingerprint: item.imageCandidates![0]!.inputFingerprint, createdAt: timestamp, repair: { ...repairResult.data.repair, target: "outpaint" as const, prompt: "하늘을 위로 더 이어 그려 줘" } },
      ],
    };
    render(<StudioAiComicDirectorPanel {...props({ preview: [outpainted] })} />);
    expect(screen.getByText("영역 확장")).toBeTruthy();
    expect(screen.queryByText("컷 비율 확장")).toBeNull();
  });

  it("무료 참조 편집이 준비돼 있으면 후보를 컷 비율에 맞게 넓혀 새 후보로 추가한다", async () => {
    await publishStatus({ configured: true, images: { ...freeImages, references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 } } });
    const pending = deferred<typeof repairResult>();
    freeMedia.check.mockResolvedValueOnce({ ok: true, data: { width: 1434, height: 1024 } });
    freeMedia.extend.mockReturnValueOnce(pending.promise);
    const onChangeScene = vi.fn<StudioAiComicDirectorPanelProps["onChangeScene"]>();
    render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()], onChangeScene })} />);

    // 마스크 없이 후보 전체를 보낸다는 사실을 버튼 옆에 밝힌다.
    expect(screen.getByTestId("comic-director-free-extend-notice").textContent).toContain("후보 그림 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송");
    fireEvent.click(screen.getByTestId("comic-director-free-extend-btn"));
    await waitFor(() => expect(freeMedia.extend).toHaveBeenCalledTimes(1));
    expect(freeMedia.extend.mock.calls[0]![0]).toMatchObject({
      sourceImageDataUrl: PNG_A, parentCandidateId: "source-a", referenceMaxEdge: 512,
      referenceModel: "@cf/black-forest-labs/flux-2-klein-4b", targetAspect: 672 / 480,
    });
    expect(freeMedia.repair).not.toHaveBeenCalled();
    // 넓히는 동안에는 진행 상태와 취소를 보여 주고, 수리 버튼은 "수리 중"이라고 하지 않는다.
    expect(screen.getByTestId("comic-director-free-extend-btn").textContent).toContain("넓히는 중");
    expect(screen.getByTestId("comic-director-repair-cancel-btn").textContent).toContain("넓히기 취소");
    expect(screen.queryByText("선택 영역 수리 중…")).toBeNull();
    await act(async () => {
      pending.finish(repairResult);
    });
    await waitFor(() => expect(onChangeScene.mock.calls.at(-1)?.[1]?.imageCandidates?.some((candidate) => candidate.imageDataUrl === PNG_REPAIR)).toBe(true));
    expect(screen.queryByTestId("comic-director-repair-cancel-btn")).toBeNull();
  });

  it("무료 참조 편집이 준비돼 있으면 칠한 영역 수리를 무료 이미지 AI로 보내고 결과를 새 후보로 남긴다", async () => {
    await publishStatus({ configured: true, images: { ...freeImages, references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 } } });
    freeMedia.repair.mockResolvedValueOnce(repairResult);
    const onChangeScene = vi.fn<StudioAiComicDirectorPanelProps["onChangeScene"]>();
    render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()], onChangeScene })} />);

    expect(screen.queryByText(/마스크 영역 수리를 연결하지 않았어요/u)).toBeNull();
    expect(screen.getByTestId("comic-director-free-repair-notice").textContent).toContain("칠한 영역만");
    enterMask();
    fireEvent.click(screen.getByRole("button", { name: "선택 영역만 수리" }));
    await waitFor(() => expect(freeMedia.repair).toHaveBeenCalledTimes(1));
    expect(freeMedia.repair.mock.calls[0]![0]).toMatchObject({
      sourceImageDataUrl: PNG_A, maskDataUrl: "data:image/png;base64,bWFzaw==", parentCandidateId: "source-a", referenceMaxEdge: 512,
      referenceModel: "@cf/black-forest-labs/flux-2-klein-4b",
    });
    expect(media.repair).not.toHaveBeenCalled();
    await waitFor(() => expect(onChangeScene.mock.calls.at(-1)?.[1]?.imageCandidates?.some((candidate) => candidate.imageDataUrl === PNG_REPAIR)).toBe(true));
  });

  it("개인 편집 키가 있으면 무료 참조 편집이 준비돼 있어도 개인 키 경로로 수리한다", async () => {
    await publishStatus({ configured: true, images: { ...freeImages, references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 } } });
    media.repair.mockResolvedValueOnce(repairResult);
    render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()], aiSettings: repairConfig })} />);

    expect(screen.queryByTestId("comic-director-free-repair-notice")).toBeNull();
    enterMask();
    fireEvent.click(screen.getByRole("button", { name: "선택 영역만 수리" }));
    await waitFor(() => expect(media.repair).toHaveBeenCalledTimes(1));
    expect(freeMedia.repair).not.toHaveBeenCalled();
  });

  it("장면 이미지를 만드는 동안에는 같은 서버 슬롯을 두고 겨루지 않도록 무료 수리를 막고, 영역 확장은 고를 수 없다", async () => {
    await publishStatus({ configured: true, images: { ...freeImages, references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 } } });
    render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()], busy: true })} />);

    enterMask();
    expect(screen.getByRole("button", { name: "선택 영역만 수리" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("option", { name: "영역 확장" })).toBeNull();
  });

  it("참조 편집이 꺼져 있으면 지금처럼 연결 안내만 보이고 무료 수리를 열지 않는다", async () => {
    await publishStatus({ configured: true, images: freeImages });
    render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()] })} />);

    expect(screen.getByText(/마스크 영역 수리를 연결하지 않았어요/u)).toBeTruthy();
    expect(screen.queryByTestId("comic-director-free-repair-notice")).toBeNull();
  });
});

describe("코믹 디렉터 후보 작업 중 대상 변경", () => {
  beforeEach(() => {
    media.analyze.mockReset();
    media.decompose.mockReset();
    media.repair.mockReset();
  });

  it.each(["quality", "layers"] as const)("선택이 바뀐 뒤 %s 결과는 시작 후보에만 남긴다", async (kind) => {
    const onChangeScene = vi.fn<StudioAiComicDirectorPanelProps["onChangeScene"]>();
    const scene = twoCandidates();
    const quality = deferred<ScenarioImageQualityReport>();
    const layers = deferred<ScenarioImageLayerManifest>();
    media.analyze.mockReturnValueOnce(quality.promise);
    media.decompose.mockReturnValueOnce(layers.promise);

    const base = props({ preview: [scene], onChangeScene, aiSettings: repairConfig });
    const view = render(<StudioAiComicDirectorPanel {...base} />);
    if (kind === "layers") enterMask();
    fireEvent.click(screen.getByRole("button", { name: kind === "quality" ? "현재 후보 픽셀 품질 분석" : "마스크로 전경·배경 분리" }));
    await waitFor(() => expect(kind === "quality" ? media.analyze : media.decompose).toHaveBeenCalled());

    view.rerender(<StudioAiComicDirectorPanel {...base} preview={[{
      ...scene, selectedImageCandidateId: "source-b", imageDataUrl: PNG_B,
    }]} />);
    await act(async () => {
      if (kind === "quality") {
        quality.finish({
          version: 1, width: 64, height: 64, pixelCount: 4096, opaqueCoverage: 1, edgeOccupancy: 1,
          meanLuminance: 0.5, contrast: 0.5, confidence: "measured", findings: [], analyzedAt: timestamp,
        });
      } else {
        layers.finish({
          version: 1, method: "manual-mask", editable: true, sourceCandidateId: "source-a",
          layers: [], createdAt: timestamp,
        });
      }
    });

    const patch = onChangeScene.mock.calls.at(-1)?.[1];
    const field = kind === "quality" ? "qualityReport" : "layerManifest";
    expect(patch?.imageCandidates?.find((candidate) => candidate.id === "source-a")?.[field]).toBeDefined();
    expect(patch?.imageCandidates?.find((candidate) => candidate.id === "source-b")?.[field]).toBeUndefined();
    expect(patch?.[field]).toBeUndefined();
  });

  it("같은 컷에서 다른 후보를 고르면 앞 후보에 칠한 마스크를 비워 다른 그림에 쓰지 않는다", () => {
    render(<StudioAiComicDirectorPanel {...props({ preview: [twoCandidates()], aiSettings: repairConfig })} />);
    enterMask();
    expect(screen.getByRole("button", { name: "선택 영역만 수리" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("radio", { name: /후보 2/u }));

    expect(screen.getByRole("button", { name: "선택 영역만 수리" }).hasAttribute("disabled")).toBe(true);
    expect(media.repair).not.toHaveBeenCalled();
  });

  it("오래된 이미지를 수리한 결과가 새 프롬프트와 일치한다는 표시를 하지 않는다", async () => {
    const scene = twoCandidates();
    const oldFingerprint = scenarioImageInputFingerprint(scene);
    const newerScene = { ...scene, imagePrompt: "사용자가 새로 쓴 프롬프트", imageDataUrl: undefined };
    expect(scenarioImageInputFingerprint(newerScene)).not.toBe(oldFingerprint);
    const onChangeScene = vi.fn<StudioAiComicDirectorPanelProps["onChangeScene"]>();
    const pending = deferred<typeof repairResult>();
    media.repair.mockReturnValueOnce(pending.promise);
    const base = props({ preview: [scene], onChangeScene, aiSettings: repairConfig });
    const view = render(<StudioAiComicDirectorPanel {...base} />);
    enterMask();
    fireEvent.click(screen.getByRole("button", { name: "선택 영역만 수리" }));
    await waitFor(() => expect(media.repair).toHaveBeenCalled());
    view.rerender(<StudioAiComicDirectorPanel {...base} preview={[newerScene]} />);
    await act(async () => { pending.finish(repairResult); });

    const patch = onChangeScene.mock.calls.at(-1)?.[1];
    expect(patch?.imageCandidates?.find((candidate) => candidate.imageDataUrl === PNG_REPAIR)?.inputFingerprint).toBe(oldFingerprint);
    expect(patch?.imageDataUrl).toBeUndefined();
    expect(patch?.selectedImageCandidateId).toBeUndefined();
  });

  it("세션 작업 등록 중 수리를 취소하면 등록 응답 뒤에도 이미지 요청을 시작하지 않는다", async () => {
    const job: StudioAiComicDirectorJob = {
      id: "job-registering", operationId: "mock-op", kind: "repair", status: "running",
      progressDone: 0, progressTotal: 1, payload: {}, result: null, error: null,
      leaseExpiresAt: null, updatedAt: timestamp,
    };
    const registered = deferred<{ readonly ok: true; readonly data: StudioAiComicDirectorJob }>();
    const createJob = vi.fn<StudioAiComicDirectorApiClient["createJob"]>().mockReturnValue(registered.promise);
    const updateJob = vi.fn<StudioAiComicDirectorApiClient["updateJob"]>().mockResolvedValue({
      ok: true, data: { ...job, status: "cancelled" },
    });
    const createArtifact = vi.fn<StudioAiComicDirectorApiClient["createArtifact"]>().mockResolvedValue({ ok: true, data: {} });
    const sessionApiClient: StudioAiComicDirectorApiClient = {
      ...createStudioAiComicDirectorApiClient(), createJob, updateJob, createArtifact,
    };
    media.repair.mockResolvedValueOnce(repairResult);
    const onChangeScene = vi.fn<StudioAiComicDirectorPanelProps["onChangeScene"]>();
    render(<StudioAiComicDirectorPanel {...props({
      preview: [twoCandidates()], aiSettings: repairConfig, sessionId: "review-cancel-while-registering",
      sessionApiClient, onChangeScene,
    })} />);
    enterMask();
    fireEvent.click(screen.getByRole("button", { name: "선택 영역만 수리" }));
    expect(createJob).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "수리 취소" }));
    await act(async () => { registered.finish({ ok: true, data: job }); });

    expect(media.repair).not.toHaveBeenCalled();
    expect(onChangeScene).not.toHaveBeenCalled();
    expect(createArtifact).not.toHaveBeenCalled();
    expect(updateJob).toHaveBeenCalledWith("review-cancel-while-registering", job.id, expect.objectContaining({ status: "cancelled" }));
  });


  it("대상과 프롬프트를 유지하면 수리 결과를 같은 컷의 새 후보로 선택한다", async () => {
    const onChangeScene = vi.fn<StudioAiComicDirectorPanelProps["onChangeScene"]>();
    media.repair.mockResolvedValueOnce(repairResult);
    render(<StudioAiComicDirectorPanel {...props({
      preview: [twoCandidates()], aiSettings: repairConfig, onChangeScene,
    })} />);
    enterMask();
    fireEvent.click(screen.getByRole("button", { name: "선택 영역만 수리" }));

    await waitFor(() => expect(onChangeScene).toHaveBeenCalledOnce());
    const [index, patch] = onChangeScene.mock.calls[0] ?? [];
    expect(index).toBe(0);
    expect(patch?.imageDataUrl).toBe(PNG_REPAIR);
    expect(patch?.imageCandidates?.find((candidate) => candidate.id === patch.selectedImageCandidateId)?.repair?.parentCandidateId)
      .toBe("source-a");
  });

});
