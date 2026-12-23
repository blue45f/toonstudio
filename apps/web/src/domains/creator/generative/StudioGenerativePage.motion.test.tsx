// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, type ComponentProps, type PropsWithChildren } from "react";
import { MemoryRouter, useLocation, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CreativeImageResult } from "./creative-image-engine";
import type { StudioCreativeImageWorkspaceProps } from "./StudioCreativeImageWorkspace";
import { StudioGenerativePage } from "./StudioGenerativePage";
import { useApp } from "@/shared/lib/store";
import type { useMediaInference } from "./useMediaInference";

type MotionProps = ComponentProps<typeof import("./MotionProductionWorkspace").MotionProductionWorkspace>;
type ProviderProps = ComponentProps<typeof import("./GeneratedVideoProviderPanel").GeneratedVideoProviderPanel>;
type FileProps = ComponentProps<typeof import("./GenerativeParts").FileDropZone>;
type ToolProps = ComponentProps<typeof import("./creative-tools/CreativeMediaWorkbench").CreativeMediaWorkbench>;
type LayerProps = ComponentProps<typeof import("./StudioLayeredStageWorkbench").StudioLayeredStageWorkbench>;

const mocks = vi.hoisted(() => {
  const inference: ReturnType<typeof useMediaInference> = {
    probe: { phase: "ready", status: { configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] } },
    retryStatus: vi.fn(), job: null, selectJob: vi.fn(), history: null,
    loadHistory: vi.fn().mockResolvedValue(undefined), result: null, clearResult: vi.fn(),
    busy: false, error: null, clearError: vi.fn(), submit: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn().mockResolvedValue(undefined), loadResult: vi.fn().mockResolvedValue(undefined),
  };
  return {
    actorId: "actor-a", image: vi.fn<(file: File, edge: number) => Promise<string>>(), inference,
    motionRenders: [] as MotionProps[], providerRenders: [] as ProviderProps[],
    imageProps: null as StudioCreativeImageWorkspaceProps | null,
    result: null as CreativeImageResult | null,
    toolRenders: [] as ToolProps[], layerRenders: [] as LayerProps[], toolUnmount: vi.fn(),
  };
});

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => mocks.actorId }));
vi.mock("@/shared/ai/user-ai-store", () => ({ useUserAi: () => ({ configuration: { connections: [] } }) }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("@/shared/lib/utils", () => ({ cn: (...values: unknown[]) => values.filter(Boolean).join(" ") }));
vi.mock("@/shared/lib/copy-text", () => ({ copyText: vi.fn() }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/section", () => ({ Container: ({ children }: PropsWithChildren) => <div>{children}</div> }));
vi.mock("@/shared/components/site-experience/SiteArtSurfaceSpotlight", () => ({ SiteArtSurfaceSpotlight: () => null }));
vi.mock("../components/StudioDetailSection", () => ({ StudioDetailSection: ({ children }: PropsWithChildren) => <div>{children}</div> }));
vi.mock("../ai/studio-comfy-lineart-guide-bridge", () => ({ stageStudioComfyLineartGuide: vi.fn() }));
vi.mock("../spatial-reader/spatial-book", () => ({ localSpatialImage: mocks.image }));
vi.mock("./cloud-credit-media-adapter", () => ({ hasConfiguredUserApiKey: () => false }));
vi.mock("./CloudCreditPriorityPanel", () => ({ CloudCreditPriorityPanel: () => null }));
vi.mock("./GeneratedClipEditor", () => ({ GeneratedClipEditor: () => null }));
vi.mock("./GlbCapture", () => ({ GlbCapture: () => null }));
vi.mock("./StudioLayeredStageWorkbench", () => ({ StudioLayeredStageWorkbench: (props: LayerProps) => { mocks.layerRenders.push(props); return null; } }));
vi.mock("./useMediaInference", () => ({ useMediaInference: () => mocks.inference }));
vi.mock("./media-inference-client", () => ({ isInferenceTerminal: (state: string) => ["succeeded", "failed", "cancelled"].includes(state) }));
vi.mock("./GenerativeParts", () => ({
  GenerativeModePicker: () => null, InferenceStepper: () => null, MediaServerStatusCard: () => null,
  FileDropZone: ({ label, accept, disabled, onFile }: FileProps) => <input type="file" aria-label={label} accept={accept} disabled={disabled}
    onChange={(event) => { const file = event.target.files?.[0]; if (file) onFile(file); }} />,
}));
vi.mock("./StudioCreativeImageWorkspace", () => ({
  StudioCreativeImageWorkspace: (props: StudioCreativeImageWorkspaceProps) => {
    mocks.imageProps = props;
    return <div><input aria-label="이미지 편집 메모" defaultValue="" />
      <button type="button" onClick={() => { if (mocks.result) props.onUseForVideo(mocks.result); }}>선택한 이미지를 영상으로</button>
    </div>;
  },
}));
vi.mock("./MotionProductionWorkspace", () => ({
  MotionProductionWorkspace: (props: MotionProps) => {
    // 효과가 이전 입력을 정리하기 전 렌더도 남겨 범위가 다른 값의 일시 전달을 잡는다.
    mocks.motionRenders.push(props);
    return <output data-testid="motion-scope">{props.ownerId}/{props.projectId}</output>;
  },
}));
vi.mock("./GeneratedVideoProviderPanel", () => ({
  GeneratedVideoProviderPanel: (props: ProviderProps) => {
    mocks.providerRenders.push(props);
    return <button type="button" onClick={() => props.onProjectChange?.("project-b")}>영상 목록에서 다른 작품 선택</button>;
  },
}));
vi.mock("./creative-tools/CreativeMediaWorkbench", () => ({
  default: function MockTools(props: ToolProps) {
    mocks.toolRenders.push(props);
    useEffect(() => () => { mocks.toolUnmount(); }, []);
    return <input aria-label="제작 도구 편집 메모" defaultValue="" />;
  },
}));
vi.mock("./creative-workspace/StudioCreativeWorkspace", () => ({
  StudioCreativeWorkspace: ({ incomingImage, onImageHandled }: { incomingImage?: { id: string; name: string }; onImageHandled?: (id: string) => void }) => <>
    <p>창작 작업실 내용</p>
    {incomingImage && <button type="button" onClick={() => onImageHandled?.(incomingImage.id)}>{incomingImage.name} 보드 확인</button>}
  </>,
}));

const SOURCE = "data:image/png;base64,QUFB";
const CURRENT_SOURCE = "data:image/png;base64,QkJC";
const SAVED_IMAGE: CreativeImageResult = {
  id: "saved-image-a", dataUrl: SOURCE, prompt: "공급자용 지시문", userPrompt: "작은 별을 향해 천천히 이동",
  operation: "generate", model: "image-model", createdAt: 1_792_000_000_000, width: 1024, height: 1024,
};

function RouteControls() {
  const location = useLocation();
  const [, setParams] = useSearchParams();
  return <div>
    <output data-testid="page-location">{location.search}</output>
    {["a", "b"].map((project) => <button key={project} type="button" onClick={() => setParams((previous) => {
      const next = new URLSearchParams(previous); next.delete("id"); next.set("projectId", "project-" + project); return next;
    })}>작품 {project.toUpperCase()}로 이동</button>)}
  </div>;
}
function PageFixture({ entry }: { readonly entry: string }) {
  return <MemoryRouter initialEntries={[entry]}><StudioGenerativePage /><RouteControls /></MemoryRouter>;
}
function renderPage(entry = "/studio/generate?view=images&projectId=project-a") {
  return render(<PageFixture entry={entry} />);
}
function currentMotion(): MotionProps {
  const props = mocks.motionRenders.at(-1);
  if (!props) throw new Error("모션 작업공간이 아직 렌더링되지 않았어요.");
  return props;
}
function currentLocation(): URLSearchParams {
  return new URLSearchParams(screen.getByTestId("page-location").textContent ?? "");
}
async function sendSavedImage() {
  fireEvent.click(await screen.findByRole("button", { name: "선택한 이미지를 영상으로" }));
  await screen.findByTestId("motion-scope");
}
function chooseImage(name: string) {
  fireEvent.change(screen.getByLabelText("만화 컷 · 구도 이미지 선택"), {
    target: { files: [new File([name], name, { type: "image/png" })] },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.actorId = "actor-a";
  mocks.result = SAVED_IMAGE;
  mocks.imageProps = null;
  mocks.motionRenders.length = 0;
  mocks.providerRenders.length = 0;
  mocks.toolRenders.length = 0; mocks.layerRenders.length = 0;
  mocks.image.mockReset().mockResolvedValue(SOURCE);
});
afterEach(() => { cleanup(); });

/** 머리의 이름표를 열어 만들기 방식을 바꾼다. */
function switchWorkspace(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /, 만들기 방식$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}
function currentWorkspace() {
  return screen.getByRole("button", { name: /, 만들기 방식$/u }).textContent;
}
function workspaceNames() {
  fireEvent.keyDown(screen.getByRole("button", { name: /, 만들기 방식$/u }), { key: "Enter" });
  const names = screen.getAllByRole("menuitemcheckbox").map((item) => item.textContent);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return names;
}

describe("생성 실험실의 이미지 → 모션 전달", () => {
  it("모션 이미지와 제작 도구가 같은 보드 대기열을 사용하며 늦은 콜백도 먼저 보낸 이미지를 지우지 않는다", async () => {
    renderPage("/studio/generate?view=media&projectId=project-a");
    await screen.findByTestId("motion-scope");
    const send = currentMotion().onBoard;
    const item = { id: "first", name: "원본.png", blob: new Blob(["first"], { type: "image/png" }) };
    act(() => {
      send?.(item);
      expect(() => send?.({ ...item, id: "second", name: "늦은.png" })).toThrow("대기 중");
    });
    const finish = await screen.findByRole("button", { name: "원본.png 보드 확인" });
    expect(currentMotion().boardPending).toBe(true);
    fireEvent.click(finish);
    await waitFor(() => expect(currentMotion().boardPending).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "작품 B로 이동" }));
    await waitFor(() => expect(currentMotion().projectId).toBe("project-b"));
    expect(() => send?.(item)).toThrow();
    expect(screen.queryByRole("button", { name: "원본.png 보드 확인" })).toBeNull();
  });
  it("다층 PSD를 현재 원고 작업실의 수신 제안으로 연결하고 작품 전환 때 폐기한다", async () => {
    renderPage("/studio/generate?view=tools&projectId=project-a");
    await screen.findByLabelText("제작 도구 편집 메모");
    const tool = mocks.toolRenders.at(-1);
    if (!tool?.onLayers) throw new Error("레이어 전달 경로가 없어요.");
    const file = new File(["8BPS"], "분리.psd", { type: "image/vnd.adobe.photoshop" });
    await act(async () => tool.onLayers?.(file, new AbortController().signal));
    await waitFor(() => expect(currentLocation().get("view")).toBe("layers"));
    expect(mocks.layerRenders.at(-1)?.projectId).toBe("project-a");
    expect(mocks.layerRenders.at(-1)?.incomingPsd?.file).toBe(file);
    fireEvent.click(screen.getByRole("button", { name: "작품 B로 이동" }));
    expect(mocks.layerRenders.at(-1)?.projectId).toBe("project-b");
    expect(mocks.layerRenders.at(-1)?.incomingPsd).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "작품 A로 이동" }));
    expect(mocks.layerRenders.at(-1)?.incomingPsd).toBeUndefined();
  });

  it("같은 계정의 인증 세대가 바뀌어도 제작 작업실을 닫고 이전 레이어 전달을 거부한다", async () => {
    renderPage("/studio/generate?view=tools&projectId=project-a");
    const input = await screen.findByLabelText<HTMLInputElement>("제작 도구 편집 메모");
    fireEvent.change(input, { target: { value: "이전 인증의 작업" } });
    const tool = mocks.toolRenders.at(-1);
    if (!tool?.onLayers) throw new Error("레이어 전달 경로가 없어요.");
    const originalGeneration = useApp.getState().authGeneration;
    try {
      act(() => useApp.setState({ authGeneration: originalGeneration + 1 }));
      expect(screen.getByLabelText<HTMLInputElement>("제작 도구 편집 메모").value).toBe("");
      expect(mocks.toolUnmount).toHaveBeenCalledOnce();
      await expect(tool.onLayers(new File(["8BPS"], "분리.psd"), new AbortController().signal)).rejects.toThrow(/프로젝트/u);
      expect(currentLocation().get("view")).toBe("tools");
    } finally { act(() => useApp.setState({ authGeneration: originalGeneration })); }
  });

  it("저장한 그림과 제한된 사용자 원문을 현재 범위의 모션 준비로 보내고 유료 생성을 시작하지 않는다", async () => {
    const userPrompt = "별".repeat(2_005);
    mocks.result = { ...SAVED_IMAGE, userPrompt };
    renderPage("/studio/generate?view=images&id=project-a&projectId=ignored&mode=image-to-3d&aspect=portrait");
    await sendSavedImage();

    expect(currentMotion()).toMatchObject({
      ownerId: "actor-a", projectId: "project-a", image: SOURCE,
      preparation: { ownerId: "actor-a", projectId: "project-a", operation: "image-to-video", prompt: userPrompt.slice(0, 2_000) },
    });
    expect(currentMotion().preparation?.id).toEqual(expect.any(String));
    expect(currentMotion().preparation?.id.length).toBeGreaterThan(0);
    expect(currentWorkspace()).toBe("이미지로 만들기");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "연출·표현 설명" }).value).toBe(userPrompt.slice(0, 2_000));
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe(SOURCE);
    expect(currentLocation().get("view")).toBe("media");
    expect(currentLocation().has("mode")).toBe(false);
    expect(currentLocation().get("aspect")).toBe("portrait");
    expect(mocks.inference.clearResult).toHaveBeenCalledOnce();
    expect(mocks.inference.submit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "영상 목록에서 다른 작품 선택" }));
    expect(currentLocation().has("id")).toBe(false);
    expect(currentLocation().get("projectId")).toBe("project-b");
    expect(currentMotion()).toMatchObject({ projectId: "project-b", image: null, preparation: undefined });
  });

  it("사용자 원문이 없는 결과는 기존 설명을 쓰고 명시적으로 다시 보내면 새 준비 ID를 만든다", async () => {
    const { userPrompt: _userPrompt, ...withoutUserPrompt } = SAVED_IMAGE;
    mocks.result = withoutUserPrompt;
    renderPage();
    await sendSavedImage();
    const firstId = currentMotion().preparation?.id;
    expect(currentMotion().preparation?.prompt).toBe(SAVED_IMAGE.prompt);
    switchWorkspace("이미지 제작");
    await sendSavedImage();
    expect(currentMotion().preparation?.id).not.toBe(firstId);
    expect(currentMotion().preparation?.prompt).toBe(SAVED_IMAGE.prompt);
    expect(mocks.inference.submit).not.toHaveBeenCalled();
  });

  it("같은 계정으로 재인증해도 새 세션의 첫 렌더부터 이전 모션 준비를 전달하지 않는다", async () => {
    renderPage();
    await sendSavedImage();
    const before = mocks.motionRenders.length;
    const original = useApp.getState().authGeneration;
    try {
      act(() => useApp.setState({ authGeneration: original + 1 }));
      expect(mocks.motionRenders.length).toBeGreaterThan(before);
      for (const props of mocks.motionRenders.slice(before)) {
        expect(props.image).toBeNull();
        expect(props.preparation).toBeUndefined();
      }
      expect(mocks.inference.submit).not.toHaveBeenCalled();
    } finally { act(() => useApp.setState({ authGeneration: original })); }
  });

  it.each(["계정", "작품"] as const)("%s이 바뀌면 첫 렌더부터 이전 이미지와 준비 요청을 넘기지 않고 복귀해도 되살리지 않는다", async (change) => {
    const page = renderPage();
    await sendSavedImage();
    const firstNewRender = mocks.motionRenders.length;
    const firstNewProviderRender = mocks.providerRenders.length;
    if (change === "계정") {
      mocks.actorId = "actor-b";
      page.rerender(<PageFixture entry="/studio/generate?view=images&projectId=project-a" />);
    } else fireEvent.click(screen.getByRole("button", { name: "작품 B로 이동" }));

    expect(mocks.motionRenders.slice(firstNewRender).length).toBeGreaterThan(0);
    for (const props of mocks.motionRenders.slice(firstNewRender)) {
      expect(props.ownerId).toBe(change === "계정" ? "actor-b" : "actor-a");
      expect(props.projectId).toBe(change === "작품" ? "project-b" : "project-a");
      expect(props.image).toBeNull();
      expect(props.preparation).toBeUndefined();
    }
    for (const props of mocks.providerRenders.slice(firstNewProviderRender)) expect(props.image).toBeNull();
    expect(screen.queryByRole("img", { name: "변환 입력 미리보기" })).toBeNull();
    if (change === "계정") {
      mocks.actorId = "actor-a";
      page.rerender(<PageFixture entry="/studio/generate?view=images&projectId=project-a" />);
    } else fireEvent.click(screen.getByRole("button", { name: "작품 A로 이동" }));
    expect(currentMotion()).toMatchObject({ image: null, preparation: undefined });
    expect(mocks.inference.submit).not.toHaveBeenCalled();
  });

  it.each(["완료", "실패"] as const)("이전 작품의 파일 읽기가 늦게 %s되어도 새 작품의 읽기와 입력을 바꾸지 않는다", async (completion) => {
    const older = Promise.withResolvers<string>();
    const current = Promise.withResolvers<string>();
    mocks.image.mockReturnValueOnce(older.promise).mockReturnValueOnce(current.promise);
    renderPage("/studio/generate?view=media&projectId=project-a");
    await screen.findByTestId("motion-scope");
    chooseImage("old-project.png");
    fireEvent.click(screen.getByRole("button", { name: "작품 B로 이동" }));
    chooseImage("new-project.png");
    await act(async () => {
      if (completion === "완료") older.resolve(SOURCE);
      else older.reject(new Error("이전 작품 파일 오류"));
    });

    expect(currentMotion()).toMatchObject({ projectId: "project-b", image: null, preparation: undefined });
    expect(screen.getByText("새 입력 이미지를 확인하는 중이에요.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "생성 시작" }).hasAttribute("disabled")).toBe(true);
    fireEvent.submit(screen.getByRole("form", { name: "입력 준비" }));
    expect(mocks.inference.submit).not.toHaveBeenCalled();

    await act(async () => current.resolve(CURRENT_SOURCE));
    expect(currentMotion()).toMatchObject({ projectId: "project-b", image: CURRENT_SOURCE });
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe(CURRENT_SOURCE);
    expect(screen.getByRole("button", { name: "생성 시작" }).hasAttribute("disabled")).toBe(false);
    expect(mocks.inference.submit).not.toHaveBeenCalled();
  });

  it("작품 A에서 B를 거쳐 A로 돌아와도 떠나기 전에 읽던 파일을 복구하지 않는다", async () => {
    const pending = Promise.withResolvers<string>();
    mocks.image.mockReturnValueOnce(pending.promise);
    renderPage("/studio/generate?view=media&projectId=project-a");
    await screen.findByTestId("motion-scope");
    chooseImage("old-session.png");
    fireEvent.click(screen.getByRole("button", { name: "작품 B로 이동" }));
    fireEvent.click(screen.getByRole("button", { name: "작품 A로 이동" }));
    await act(async () => pending.resolve(SOURCE));
    expect(currentMotion()).toMatchObject({ ownerId: "actor-a", projectId: "project-a", image: null, preparation: undefined });
    expect(screen.queryByRole("img", { name: "변환 입력 미리보기" })).toBeNull();
    expect(screen.queryByText("새 입력 이미지를 확인하는 중이에요.")).toBeNull();
    expect(screen.getByRole("button", { name: "생성 시작" }).hasAttribute("disabled")).toBe(true);
    expect(mocks.inference.submit).not.toHaveBeenCalled();
  });

  it("기존 다섯 탭을 유지하고 이미지·제작 도구에서 편집한 상태를 모션 탭 왕복 후에도 보존한다", async () => {
    renderPage();
    expect(workspaceNames()).toEqual(["레이어 작화", "이미지 제작", "제작 도구", "이미지로 만들기", "창작 작업실"]);
    const imageNote = await screen.findByRole<HTMLInputElement>("textbox", { name: "이미지 편집 메모" });
    fireEvent.change(imageNote, { target: { value: "그림 편집 유지" } });
    switchWorkspace("제작 도구");
    const toolsNote = await screen.findByRole<HTMLInputElement>("textbox", { name: "제작 도구 편집 메모" });
    fireEvent.change(toolsNote, { target: { value: "도구 편집 유지" } });
    switchWorkspace("이미지로 만들기");
    await waitFor(() => expect(currentMotion().projectId).toBe("project-a"));
    switchWorkspace("이미지 제작");
    expect(screen.getByRole("textbox", { name: "이미지 편집 메모" })).toBe(imageNote);
    expect(imageNote.value).toBe("그림 편집 유지");
    switchWorkspace("제작 도구");
    expect(screen.getByRole("textbox", { name: "제작 도구 편집 메모" })).toBe(toolsNote);
    expect(toolsNote.value).toBe("도구 편집 유지");
    switchWorkspace("창작 작업실");
    expect(await screen.findByText("창작 작업실 내용")).toBeTruthy();
    expect(mocks.inference.submit).not.toHaveBeenCalled();
  });
});
