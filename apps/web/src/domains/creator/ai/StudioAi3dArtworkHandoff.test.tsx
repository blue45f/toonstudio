// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_UNIFIED_AI_AUX_SETTINGS, lockUnifiedAiAuxSecrets, saveUnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";
import { getAuthSession, persistSession } from "@/platform/auth-session-bridge";
import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext, type StudioArtworkSelection } from "../cuttoon-editor/studio-artwork-selection";
import { renderStudioArtworkProp } from "../cuttoon-editor/studio-artwork-prop-source";
import { StudioInspectorSelectedImageTools } from "../StudioInspectorImageToolsSection";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import { createStudioInspectorTabA11y } from "../inspector/inspector-tab-a11y";
import { resolveStudioRasterToolAvailability } from "../render/studio-raster-tool-availability";
import type { StudioMenu } from "../workspace/editor-tool-model";
import { StudioAdvancedAiTools } from "./StudioAdvancedAiTools";
import { Studio3dGenerationHttpClient, type Studio3dGenerationJob } from "./studio-3d-generation-client";
import { getPendingStudioAi3dSeedRequest, type StudioAi3dSeedInbox } from "./studio-ai-3d-seed-handoff";
import { StudioGeneratedModelContext, useStudioGenerated3dHostBridge } from "./studio-generated-3d-product-bridge";

// 원화와 AI 3D 사이에 있는 실제 버튼·지연 로더·인계함을 사용한다. 별개인 보정 도구와 DB만 제외한다.
vi.mock("../workspace/local-database-runtime", () => ({
  resetFailedStudioLocalDatabaseOwnership: async () => false,
  acquireStudioLocalDatabase: () => Promise.reject(new Error("단위 테스트에서는 DB를 열지 않습니다.")),
}));
vi.mock("../assets/serial-reverse-asset-palette", () => ({ extractSerialReverseAssetPaletteFromDataUrl: async () => [] }));
vi.mock("../cuttoon-editor/studio-artwork-prop-source", () => ({ renderStudioArtworkProp: vi.fn() }));
vi.mock("../studio-page-lazy-ui", () => ({ StudioAiColorizePanel: () => null }));
vi.mock("../image-adjustments/StudioInspectorImageAdjustments", () => ({ StudioInspectorImageAdjustments: () => null }));
vi.mock("../canvas/StudioRadianceExportButton", () => ({ StudioRadianceExportButton: () => null }));
vi.mock("./StudioOnnxInspectorImageTools", () => ({ StudioOnnxInspectorImageTools: () => null }));
vi.mock("./StudioAiColorizeExtras", () => ({ StudioAiColorizeExtras: () => null }));

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO4H8xkAAAAASUVORK5CYII=";
const image = {
  id: "그림", type: "image", src: "data:image/png;base64," + png, x: 0, y: 0, width: 100, height: 100, rotation: 0,
} as const;
const response = () => new Response(Uint8Array.from(atob(png), c => c.charCodeAt(0)), { headers: { "Content-Type": "image/png" } });
const original = useApp.getState();
const originalSession = getAuthSession();
const closeSheet = vi.fn();
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const artwork = () => screen.queryByRole("region", { name: "선택한 원화" });
const start = () => screen.getByRole<HTMLButtonElement>("button", { name: /3D 생성 시작$/u });
const artworkImage = () => screen.getByRole("img", { name: "3D 생성에 사용할 원화" });
const permission = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /이 그림을 .+에 보내 3D로 만들 권한/u });
const create = () => vi.mocked(Studio3dGenerationHttpClient.prototype.create);

function selectedArtwork(): StudioArtworkSelection {
  return {
    ownerId: "작가", documentKey: "drawing", pageId: "page", locked: false,
    elements: [image], groups: [], hidden: new Set(), ids: [image.id], pixelOwner: () => image.id,
    pixels: { subpaths: [{ mode: "add", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }], featherPx: 0, invert: false },
    captureValidity: () => () => true,
    rasterContext: () => { throw new Error("전체 원고를 요청했습니다."); },
  };
}

type EditorProps = { readonly ready?: boolean; readonly scope?: string; readonly onInbox?: (inbox: StudioAi3dSeedInbox) => void };

function Editor({ ready = true, scope = "원고/첫 컷", onInbox }: EditorProps) {
  const [menu, setMenu] = useState<StudioMenu | null>(null);
  const user = useApp(state => state.userId);
  const open = menu === "aiAssist";
  const bridge = useStudioGenerated3dHostBridge(scope, user, false, true, open);
  const inspector: Partial<StudioInspectorAsideModel> = {
    selected: image, elements: [image], groups: [], marqueeIds: [], currentPageId: scope,
    activeImageInspectorTab: "quick", shouldMountImageInspectorTab: tab => tab === "quick",
    inspectorLayout: { image: "quick" } as StudioInspectorAsideModel["inspectorLayout"],
    inspectorInteractionPolicy: { page: {}, selection: {} } as StudioInspectorAsideModel["inspectorInteractionPolicy"],
    rasterAvailability: id => resolveStudioRasterToolAvailability(id, { selectedType: "image" }),
    setMenu, setMobileSheet: closeSheet,
  };
  if (bridge.artwork) onInbox?.(bridge.artwork);
  return (
    <MemoryRouter>
      <StudioGeneratedModelContext.Provider value={bridge}>
        {open ? <>
          <button type="button" onClick={() => setMenu(null)}>AI 창 닫기</button>
          {ready && <StudioAdvancedAiTools userId={user ?? undefined} />}
        </> : <>
          <button type="button" onClick={() => setMenu("aiAssist")}>AI 창 열기</button>
          <StudioInspectorSelectedImageTools model={inspector as StudioInspectorAsideModel} tabA11y={createStudioInspectorTabA11y("원화")} />
        </>}
      </StudioGeneratedModelContext.Provider>
    </MemoryRouter>
  );
}

async function choose() {
  fireEvent.click(button("역자산화 · 내 소재 · 3D 보내기"));
  fireEvent.click(await screen.findByRole("button", { name: /BYOK 3D로 보내기/u }, { timeout: 10_000 }));
}
async function openArtwork(approve = true) {
  await choose();
  await screen.findByRole("region", { name: "선택한 원화" });
  if (approve) {
    fireEvent.load(artworkImage());
    fireEvent.click(permission());
  }
}

beforeEach(() => {
  closeSheet.mockClear();
  vi.mocked(renderStudioArtworkProp).mockReset();
  persistSession({ user: { id: "작가" } });
  useApp.setState({ userId: "작가", authGeneration: 2 });
  saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, meshyApiKey: "fixture-meshy-key" });
  vi.stubGlobal("Image", class { src = ""; naturalWidth = 1; naturalHeight = 1; async decode() {} });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async () => response()));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:artwork");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(Studio3dGenerationHttpClient.prototype, "list").mockResolvedValue([]);
  vi.spyOn(Studio3dGenerationHttpClient.prototype, "create").mockRejectedValue(new Error("생성 서비스 응답 확인"));
});
afterEach(() => {
  cleanup();
  lockUnifiedAiAuxSecrets();
  persistSession(originalSession);
  useApp.setState({ userId: original.userId, authGeneration: original.authGeneration });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("이미지 속성에서 AI 3D로 원화 이어쓰기", () => {
  it("속성 창을 닫고 원화와 비용을 먼저 보여 준 뒤 시작을 누른 경우에만 선택한 이미지를 보낸다", async () => {
    render(<Editor />);
    await openArtwork(false);
    expect(closeSheet).toHaveBeenCalledExactlyOnceWith(null);
    expect(artwork()).toBe(document.activeElement);
    expect(screen.getByRole("img", { name: "3D 생성에 사용할 원화" }).getAttribute("src")).toBe("blob:artwork");
    expect(screen.getByRole("tab", { name: "이미지 → 3D" }).getAttribute("aria-selected")).toBe("true");
    expect(button("원화 보내고 3D 생성 시작").disabled).toBe(true);
    expect(permission().disabled).toBe(true);
    fireEvent.click(button("생성 비용 확인"));
    expect(document.activeElement?.textContent).toContain("예상 비용");
    expect(create()).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.every(([url]) => url === image.src)).toBe(true);
    fireEvent.load(artworkImage());
    expect(permission().disabled).toBe(false);
    expect(start().disabled).toBe(true);
    fireEvent.click(permission());
    expect(start().disabled).toBe(false);
    fireEvent.click(start());
    await waitFor(() => expect(create()).toHaveBeenCalledTimes(1));
    expect(create().mock.calls[0]?.[0]).toMatchObject({
      mode: "image-to-3d", transport: "byok", options: { provider: "meshy-3d" },
      images: [{ mimeType: "image/png", dataBase64: png }],
    });
  });

  it.each(["픽셀", "여러 레이어"])("%s 선택을 합성한 PNG만 원화로 준비한다", async mode => {
    const selection = selectedArtwork();
    const source = mode === "픽셀" ? selection : {
      ...selection, pixels: null, ids: [image.id, "선"], elements: [image, { ...image, id: "선" }],
    };
    const pngPart = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const url = "data:image/png;base64," + pngPart;
    vi.mocked(renderStudioArtworkProp).mockResolvedValueOnce({ ok: true, dataUrl: url });
    vi.mocked(fetch).mockImplementation(async requested => {
      if (requested !== url) throw new Error("전체 원화에 접근했습니다.");
      return new Response(Uint8Array.from(atob(pngPart), c => c.charCodeAt(0)), { headers: { "Content-Type": "image/png" } });
    });
    render(<StudioArtworkSelectionContext.Provider value={source}><Editor /></StudioArtworkSelectionContext.Provider>);
    await openArtwork();
    expect(within(screen.getByRole("region", { name: "선택한 원화" })).getByText(mode === "픽셀" ? /선택한 픽셀 영역\.png/u : /원고 선택 영역\.png/u)).toBeTruthy();
    expect(renderStudioArtworkProp).toHaveBeenCalledWith(source, expect.any(AbortSignal), expect.any(Function));
    expect(vi.mocked(fetch).mock.calls.every(([requested]) => requested === url)).toBe(true);
    expect(create()).not.toHaveBeenCalled();
    fireEvent.click(start());
    await waitFor(() => expect(create()).toHaveBeenCalledTimes(1));
    expect(create().mock.calls[0]?.[0].images).toEqual([expect.objectContaining({ dataBase64: pngPart })]);
  });

  it("같은 페이지의 선택이 달라지면 미리 본 합성본과 외부 전송 확인을 함께 버린다", async () => {
    vi.mocked(renderStudioArtworkProp).mockResolvedValue({ ok: true, dataUrl: image.src });
    const selection = selectedArtwork();
    const editor = (current: StudioArtworkSelection) =>
      <StudioArtworkSelectionContext.Provider value={current}><Editor /></StudioArtworkSelectionContext.Provider>;
    const view = render(editor(selection));
    await openArtwork();
    expect(start().disabled).toBe(false);
    view.rerender(editor({ ...selection, pixels: null }));
    expect(artwork()).toBeNull();
    expect(start().disabled).toBe(true);
    fireEvent.click(button("AI 창 닫기"));
    await openArtwork(false);
    fireEvent.load(artworkImage());
    expect(permission().checked).toBe(false);
    expect(start().disabled).toBe(true);
    expect(create()).not.toHaveBeenCalled();
  });

  it("전송 서비스를 바꿨다 돌아오면 이전 확인을 적용하지 않는다", async () => {
    render(<Editor />);
    await openArtwork();
    expect(permission().checked).toBe(true);
    act(() => saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, meshyApiKey: "fixture-meshy-key", varcoApiKey: "fixture-varco-key" }));
    const provider = screen.getByTestId("studio-ai-3d-provider-select");
    fireEvent.change(provider, { target: { value: "varco-3d" } });
    fireEvent.click(screen.getByRole("radio", { name: "NC OpenAPI" }));
    expect(permission().checked).toBe(false);
    fireEvent.click(permission());
    fireEvent.change(provider, { target: { value: "meshy-3d" } });
    expect(permission().checked).toBe(false);
    expect(start().disabled).toBe(true);
    expect(create()).not.toHaveBeenCalled();
  });

  it("지원하지 않는 부분 선택은 전체 파일로 대신 열지 않는다", async () => {
    vi.mocked(renderStudioArtworkProp).mockResolvedValueOnce({ ok: false, reason: "unsupported" });
    render(<StudioArtworkSelectionContext.Provider value={selectedArtwork()}><Editor /></StudioArtworkSelectionContext.Provider>);
    await choose();
    expect(await screen.findByText(/효과나 마스크가 없는 그림을 골라/u)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    expect(closeSheet).not.toHaveBeenCalled();
    expect(create()).not.toHaveBeenCalled();
  });

  it("픽셀을 다시 선택하면 뒤늦게 도착한 합성 결과를 넘기지 않는다", async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof renderStudioArtworkProp>>>();
    vi.mocked(renderStudioArtworkProp).mockReturnValueOnce(pending.promise);
    const source = selectedArtwork();
    const opened = (snapshot: StudioArtworkSelection) =>
      <StudioArtworkSelectionContext.Provider value={snapshot}><Editor /></StudioArtworkSelectionContext.Provider>;
    const view = render(opened(source));
    await choose();
    await waitFor(() => expect(renderStudioArtworkProp).toHaveBeenCalledTimes(1));
    view.rerender(opened({ ...source, pixels: null }));
    await act(async () => pending.resolve({ ok: true, dataUrl: image.src }));
    expect(await screen.findByText(/원고가 바뀌었어요/u)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    expect(closeSheet).not.toHaveBeenCalled();
  });

  it("키를 연결하기 전에도 원화를 볼 수 있고 키 연결만으로 전송하지 않는다", async () => {
    lockUnifiedAiAuxSecrets();
    render(<Editor />);
    await openArtwork(false);
    expect(screen.queryByRole("button", { name: /3D 생성 시작$/u })).toBeNull();
    fireEvent.click(button("3D 생성용 키 연결"));
    fireEvent.change(screen.getByLabelText("키 발급 서비스"), { target: { value: "meshyApiKey" } });
    fireEvent.change(screen.getByLabelText("API 키"), { target: { value: "fixture-meshy-key" } });
    fireEvent.click(button("현재 화면에 적용"));
    expect(start().disabled).toBe(true);
    fireEvent.load(artworkImage());
    fireEvent.click(permission());
    expect(start().disabled).toBe(false);
    expect(artwork()).not.toBeNull();
    expect(create()).not.toHaveBeenCalled();
  });

  it.each(["원고", "다른 계정", "다시 로그인", "인증 세션", "닫기"])("생성 화면을 열기 전에 %s 변경이 생기면 미소비 원화를 버린다", async reason => {
    const inboxes = new Set<StudioAi3dSeedInbox>();
    const view = render(<Editor ready={false} onInbox={inbox => inboxes.add(inbox)} />);
    await choose();
    const close = await screen.findByRole("button", { name: "AI 창 닫기" });
    const inbox = Array.from(inboxes)[0];
    expect(getPendingStudioAi3dSeedRequest(inbox)?.file.type).toBe("image/png");
    if (reason === "원고") view.rerender(<Editor ready={false} scope="원고/다른 컷" />);
    else if (reason === "인증 세션") act(() => { persistSession(null); persistSession({ user: { id: "작가" } }); });
    else if (reason === "닫기") {
      fireEvent.click(close);
      fireEvent.click(button("AI 창 열기"));
    } else act(() => useApp.setState(reason === "다른 계정" ? { userId: "다른 작가" } : { authGeneration: 3 }));
    expect(getPendingStudioAi3dSeedRequest(inbox)).toBeNull();
    view.rerender(<Editor />);
    expect(artwork()).toBeNull();
    expect(create()).not.toHaveBeenCalled();
  });

  it.each(["원화 빼기", "파일 비우기"])("%s 후 다른 생성 서비스를 골라도 지운 원화가 돌아오지 않는다", async name => {
    const view = render(<Editor />);
    await openArtwork();
    act(() => saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, meshyApiKey: "fixture-meshy-key", varcoApiKey: "fixture-varco-key" }));
    fireEvent.click(button(name));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:artwork");
    expect(artwork()).toBeNull();
    for (const value of ["varco-3d", "meshy-3d"]) {
      fireEvent.change(screen.getByTestId("studio-ai-3d-provider-select"), { target: { value } });
      expect(view.container.textContent).not.toContain("연재 역자산화 소재.png");
      expect(start().disabled).toBe(true);
    }
    expect(create()).not.toHaveBeenCalled();
  });

  it.each(["원고", "계정", "닫기", "도구 전환"])("확인 중 %s 변경 시 보관한 원화와 미리보기 주소를 폐기한다", async reason => {
    const view = render(<Editor />);
    await openArtwork();
    if (reason === "원고") view.rerender(<Editor scope="원고/다른 컷" />);
    else if (reason === "계정") act(() => useApp.setState({ userId: "다른 작가" }));
    else if (reason === "닫기") fireEvent.click(button("AI 창 닫기"));
    else {
      fireEvent.click(screen.getByRole("tab", { name: /획 제안/u }));
      fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    }
    expect(artwork()).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:artwork");
    expect(create()).not.toHaveBeenCalled();
  });

  it("원화 불러오기를 취소한 뒤 늦게 도착한 파일로 AI 창을 열지 않는다", async () => {
    const read = Promise.withResolvers<Response>();
    vi.mocked(fetch).mockReturnValueOnce(read.promise);
    render(<Editor />);
    await choose();
    fireEvent.click(button("원화 준비 취소"));
    expect(vi.mocked(fetch).mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await act(async () => { read.resolve(response()); });
    expect(closeSheet).not.toHaveBeenCalled();
    fireEvent.click(button("AI 창 열기"));
    expect(artwork()).toBeNull();
    expect(create()).not.toHaveBeenCalled();
  });

  it("불러온 원화를 표시하지 못하면 생성을 차단하고 원화를 바꿀 수 있게 한다", async () => {
    render(<Editor />);
    await openArtwork();
    fireEvent.error(screen.getByRole("img", { name: "3D 생성에 사용할 원화" }));
    expect(start().disabled).toBe(true);
    fireEvent.click(button("원화 빼기"));
    const replacement = new File([new Uint8Array([1])], "대체.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("참조 이미지 1장"), { target: { files: [replacement] } });
    expect(start().disabled).toBe(false);
    expect(create()).not.toHaveBeenCalled();
  });

  it.each(["계정", "원고", "닫기"])("생성 입력을 인코딩하는 동안 %s 변경이 생기면 전송하지 않는다", async reason => {
    const view = render(<Editor />);
    await openArtwork();
    const file = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0];
    if (!(file instanceof File)) throw new Error("미리 볼 파일이 없습니다.");
    const bytes = await file.arrayBuffer();
    const pending = Promise.withResolvers<ArrayBuffer>();
    const read = vi.spyOn(file, "arrayBuffer").mockReturnValueOnce(pending.promise);
    fireEvent.click(start());
    expect(read).toHaveBeenCalledTimes(1);
    if (reason === "원고") view.rerender(<Editor scope="원고/다른 컷" />);
    else if (reason === "계정") act(() => useApp.setState({ authGeneration: 3 }));
    else fireEvent.click(button("AI 창 닫기"));
    await act(async () => { pending.resolve(bytes); });
    expect(artwork()).toBeNull();
    expect(create()).not.toHaveBeenCalled();
  });

  it.each([true, false])("방금 제출한 원화의 작업을 취소하면 파일을 빼고 이전 작업의 취소는 구분한다 (%s)", async submitted => {
    const job: Studio3dGenerationJob = {
      id: "요청", generation: 1, state: "queued", estimatedCredits: 1, createdAtMs: 1, updatedAtMs: 2, deadlineAtMs: 80_000,
      request: { mode: "image-to-3d", provider: "meshy-3d", model: "meshy-7", tier: "webtoon", seed: 73, transport: "byok" },
    };
    if (submitted) create().mockResolvedValueOnce(job);
    else vi.mocked(Studio3dGenerationHttpClient.prototype.list).mockResolvedValueOnce([job]);
    vi.spyOn(Studio3dGenerationHttpClient.prototype, "cancel").mockResolvedValue({ ...job, generation: 2, state: "cancelled" });
    render(<Editor />);
    await openArtwork(submitted);
    if (submitted) fireEvent.click(start());
    fireEvent.click(await screen.findByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "취소" })).toBeNull());
    expect(artwork() === null).toBe(submitted);
    if (!submitted) {
      fireEvent.load(artworkImage());
      fireEvent.click(permission());
    }
    expect(start().disabled).toBe(submitted);
    expect(create()).toHaveBeenCalledTimes(submitted ? 1 : 0);
  });
});
