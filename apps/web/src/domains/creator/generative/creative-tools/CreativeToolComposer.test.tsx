// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeToolComposer } from "./CreativeToolComposer";
import { creativeTool } from "./creative-tool-catalog";
import type { CreativeArtifact, CreativeReference, CreativeRequest } from "./creative-provider-schema";

const mocks = vi.hoisted(() => ({
  read: vi.fn<(file: File, role: CreativeReference["role"], signal?: AbortSignal) => Promise<CreativeReference>>(),
  resize: vi.fn<(source: CreativeReference, width: number, height: number, fit: "contain" | "cover", signal?: AbortSignal) => Promise<CreativeArtifact>>(),
  total: vi.fn<(references: readonly CreativeReference[]) => void>(),
  videoMaskCallbacks: new Array<(mask: CreativeReference | null) => void>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./creative-provider", () => ({ creativeModel: (operation: string) => ({ id: operation, label: "검증용 실행기", docs: "https://fal.ai/models/fixture" }) }));
vi.mock("./creative-input", () => ({ readCreativeReference: mocks.read, resizeCreativeImage: mocks.resize, assertCreativeReferenceTotal: mocks.total }));
vi.mock("./CreativeDubbingSource", () => ({
  CreativeDubbingSource: ({ sourceVideo, onAudio, onBusyChange }: { sourceVideo?: CreativeReference; onAudio: (ref: CreativeReference) => void; onBusyChange: (busy: boolean) => void }) =>
    <div><button type="button" onClick={() => onAudio(audio)}>{sourceVideo?.name} 음성 적용</button>
      <button type="button" onClick={() => onBusyChange(true)}>대사 녹음 시작</button>
      <button type="button" onClick={() => onBusyChange(false)}>대사 녹음 중지</button></div>,
}));
vi.mock("./CreativePanorama", () => ({ CreativePanorama: ({ initialReference }: { initialReference?: CreativeReference }) => <div>파노라마 {initialReference?.name}</div> }));
vi.mock("./CreativeClayRenderer", () => ({ CreativeClayRenderer: () => <div>클레이 렌더러 열림</div> }));
vi.mock("./CreativeMaskEditor", () => ({
  CreativeMaskEditor: ({ source, onMaskChange, disabled }: {
    source: CreativeReference | null; onMaskChange: (mask: CreativeReference | null) => void; disabled?: boolean;
  }) => <div data-testid="mask-editor-source" data-source-id={source?.id ?? ""}>
    <button type="button" disabled={disabled || !source} onClick={() => {
      if (source) onMaskChange({ ...source, id: "painted-mask", name: "mask.png", role: "mask" });
    }}>검사 영역 칠하기</button>
  </div>,
}));
vi.mock("./CreativeVideoMaskEditor", () => ({
  CreativeVideoMaskEditor: ({ source, onMaskChange, disabled }: { source: CreativeReference | null; onMaskChange: (mask: CreativeReference | null) => void; disabled?: boolean }) => {
    mocks.videoMaskCallbacks.push(onMaskChange);
    return <div data-testid="video-mask-editor">
    <button type="button" disabled={disabled || !source} onClick={() => { if (source) onMaskChange({ ...source, id: "local-video-mask", name: "local-mask.webm", role: "mask" }); }}>검사 영상 마스크 만들기</button>
    <button type="button" onClick={() => onMaskChange(null)}>검사 영상 구간 변경</button>
  </div>; },
}));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const image: CreativeReference = Object.freeze({ id: "portrait-source", name: "portrait.png", kind: "image", role: "source", dataUrl: PNG, width: 400, height: 200 });
const audio: CreativeReference = { id: "speech-source", name: "speech.wav", kind: "audio", role: "reference", dataUrl: "data:audio/wav;base64,UklGRgQAAABXQVZF", durationSec: 3 };
const video: CreativeReference = Object.freeze({ id: "video-source", name: "original.mp4", kind: "video", role: "source", dataUrl: "data:video/mp4;base64,AAAAAGZ0eXBpc29t", durationSec: 3, width: 1280, height: 720 });
function approval(): HTMLInputElement {
  const result = screen.getByRole("checkbox", { name: /내 Fal 계정의 유료 실행/ });
  if (!(result instanceof HTMLInputElement)) throw new Error("동의 항목을 찾지 못했어요.");
  return result;
}
function approve(): void { if (!approval().checked) fireEvent.click(approval()); }
function button(name = "만들기"): HTMLButtonElement {
  const result = screen.getByRole("button", { name });
  if (!(result instanceof HTMLButtonElement)) throw new Error("실행 버튼을 찾지 못했어요.");
  return result;
}
function ComposerWithDraft(props: Omit<ComponentProps<typeof CreativeToolComposer>, "prompt" | "onPromptChange">) {
  const [prompt, setPrompt] = useState("");
  return <CreativeToolComposer {...props} prompt={prompt} onPromptChange={setPrompt} />;
}

function mount(toolId: string, options: { connected?: boolean; initialReference?: CreativeReference; route?: string } = {}) {
  const start = vi.fn<(request: CreativeRequest) => Promise<string | null>>().mockResolvedValue("job-created");
  const local = vi.fn<(artifact: CreativeArtifact) => void>();
  const view = render(<MemoryRouter initialEntries={[options.route ?? "/studio/generate?view=tools"]}><ComposerWithDraft tool={creativeTool(toolId)} connected={options.connected ?? true} ready={options.connected !== false} busy={false}
    initialReference={options.initialReference} onStart={start} onLocalResult={local} /></MemoryRouter>);
  return { ...view, start, local };
}
beforeEach(() => {
  mocks.read.mockReset().mockImplementation(async (file, role) => ({ ...(file.type.startsWith("audio/") ? audio : file.type.startsWith("video/") ? video : image), id: file.name, name: file.name, role }));
  mocks.resize.mockReset().mockResolvedValue({ blob: new Blob(["fixture"], { type: "image/png" }), name: "portrait-resized.png", kind: "image" });
  mocks.total.mockReset();
  mocks.videoMaskCallbacks.length = 0;
});
afterEach(cleanup);

describe("제작 입력 화면의 유료 실행과 원본 연결", () => {
  it("동의 전에는 버튼·form 제출 모두 onStart를 호출하지 않고 성공 뒤 동의를 해제한다", async () => {
    const { start } = mount("image-create");
    fireEvent.change(screen.getByLabelText("만들고 싶은 장면"), { target: { value: "낮의 작업실" } });
    const submit = button(); expect(submit.disabled).toBe(true); fireEvent.click(submit);
    const form = submit.closest("form"); if (!form) throw new Error("입력 양식을 찾지 못했어요.");
    fireEvent.submit(form); expect(start).not.toHaveBeenCalled();
    approve(); expect(button().disabled).toBe(false); fireEvent.click(button());
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(start.mock.calls[0]?.[0]).toMatchObject({ operation: "image-generate", prompt: "낮의 작업실", costConfirmed: true });
    await waitFor(() => expect(approval().checked).toBe(false)); expect(button().disabled).toBe(true);
  });
  it("승인 뒤 출력 수나 지시를 바꾸면 이전 동의를 재사용하지 않는다", () => {
    const { start } = mount("image-create"); approve();
    fireEvent.change(screen.getByLabelText("이미지 수"), { target: { value: "6" } });
    expect(approval().checked).toBe(false); expect(button().disabled).toBe(true);
    approve(); fireEvent.change(screen.getByLabelText("만들고 싶은 장면"), { target: { value: "다른 장면" } });
    expect(approval().checked).toBe(false); expect(start).not.toHaveBeenCalled();
  });
  it("녹음 중 실행을 막고 적용한 새 음성은 다시 동의해야 원본과 함께 보낸다", async () => {
    const { start } = mount("video-dubbing", { initialReference: video });
    const apply = await screen.findByRole("button", { name: "original.mp4 음성 적용" });
    approve();
    fireEvent.click(button("대사 녹음 시작"));
    expect(button().disabled).toBe(true);
    fireEvent.click(button("대사 녹음 중지"));
    fireEvent.click(apply);
    expect(approval().checked).toBe(false);
    expect(start).not.toHaveBeenCalled();
    approve(); fireEvent.click(button());
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(start.mock.calls[0]?.[0]).toMatchObject({ operation: "video-lipsync", references: [video, { ...audio, role: "source" }] });
  });
  it("영상 두 개를 잘못 선택해도 원래 영상과 사용 가능한 음성 자리를 유지한다", async () => {
    mount("video-dubbing", { initialReference: video });
    fireEvent.change(screen.getByLabelText(/참조 파일/, { selector: "input[type=file]" }), { target: { files: [new File(["second"], "second.mp4", { type: "video/mp4" })] } });
    expect((await screen.findByRole("alert")).textContent).toContain("각각 하나씩");
    fireEvent.click(await screen.findByRole("button", { name: "original.mp4 음성 적용" }));
    expect(button("speech.wav 제거")).toBeTruthy();
    expect(button("original.mp4 제거")).toBeTruthy();
  });
  it.each([["panorama", "파노라마 portrait.png"], ["clay-renderer", "클레이 렌더러 열림"]])("개인 키 없이 %s 로컬 편집기를 연다", async (tool, expected) => {
    const { start } = mount(tool, { initialReference: image, connected: false });
    expect(await screen.findByText(expected)).toBeTruthy();
    expect(document.querySelector("form")).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });
  it("MCP 프레임 경로는 첫·끝 이미지를 구별하고 같은 방식 재선택 시 초안을 유지한다", async () => {
    const { start } = mount("video-create", { route: "/studio/generate?view=tools&tool=video-create&creativeMode=frames&id=p1" });
    expect(button("첫·끝 프레임").getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText(/참조 파일/, { selector: "input[type=file]" }), { target: { files: [
      new File(["first"], "first.png", { type: "image/png" }), new File(["last"], "last.png", { type: "image/png" }),
    ] } });
    await screen.findByRole("button", { name: "last.png 제거" });
    fireEvent.click(button("첫·끝 프레임"));
    expect(button("first.png 제거")).toBeTruthy();
    expect(button("last.png 제거")).toBeTruthy();
    approve();
    fireEvent.click(button("참조로 만들기"));
    expect(button("참조로 만들기").getAttribute("aria-pressed")).toBe("true");
    expect(approval().checked).toBe(false);
    expect(screen.queryByText("last.png")).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it("아바타의 음성과 이미지는 파일 선택 순서와 관계없이 각각 source로 전달한다", async () => {
    const { start } = mount("avatar-create");
    fireEvent.change(screen.getByLabelText(/참조 파일/, { selector: "input[type=file]" }), { target: { files: [new File(["audio"], "speech.wav", { type: "audio/wav" }), new File(["image"], "portrait.png", { type: "image/png" })] } });
    await screen.findByRole("button", { name: "portrait.png 제거" });
    expect(mocks.total).toHaveBeenCalledTimes(2); approve(); fireEvent.click(button());
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(start.mock.calls[0]?.[0].references.map((reference) => [reference.kind, reference.role])).toEqual([["audio", "source"], ["image", "source"]]);
    expect(start.mock.calls[0]?.[0].references.map((reference) => reference.dataUrl)).toEqual([audio.dataUrl, image.dataUrl]);
  });
  it("부분 편집은 원본과 실제 마스크를 함께 넘기며 마스크가 없으면 실행하지 않는다", async () => {
    const { start } = mount("smart-edit", { initialReference: image });
    expect(screen.getAllByRole("combobox").every(field => field.hasAttribute("data-select-native"))).toBe(true);
    expect(screen.getByTestId("mask-editor-source").getAttribute("data-source-id")).toBe(image.id);
    fireEvent.change(screen.getByLabelText("만들고 싶은 장면"), { target: { value: "선택한 부분을 파란색으로" } });
    approve(); fireEvent.click(button());
    await screen.findByText("바꿀 부분을 마스크에 그려 주세요."); expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "검사 영역 칠하기" }));
    expect(approval().checked).toBe(false); approve(); fireEvent.click(button());
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(start.mock.calls[0]?.[0].references).toEqual([image, { ...image, id: "painted-mask", name: "mask.png", role: "mask" }]);
  });
  it("키가 없어도 로컬 크기 변경을 실행하고 원본의 크기와 데이터는 바꾸지 않는다", async () => {
    const original = { ...image }; const { start, local } = mount("image-resize", { connected: false, initialReference: image });
    fireEvent.change(screen.getByLabelText("가로"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("세로"), { target: { value: "80" } });
    expect(button("크기 바꾸기").disabled).toBe(false); fireEvent.click(button("크기 바꾸기"));
    await waitFor(() => expect(local).toHaveBeenCalledOnce());
    expect(mocks.resize).toHaveBeenCalledWith(image, 100, 80, "contain", expect.any(AbortSignal));
    expect(image).toEqual(original); expect(start).not.toHaveBeenCalled(); expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("원본을 제거하면 그 원본의 마스크와 기존 동의를 함께 지운다", async () => {
    const { start } = mount("smart-edit", { initialReference: image });
    fireEvent.click(screen.getByRole("button", { name: "검사 영역 칠하기" })); approve();
    fireEvent.click(screen.getByRole("button", { name: "portrait.png 제거" }));
    expect(screen.getByTestId("mask-editor-source").getAttribute("data-source-id")).toBe("");
    expect(approval().checked).toBe(false); expect(start).not.toHaveBeenCalled();
  });
  it("직접 만든 영상 마스크는 원본 다음에 연결하고 구간 변경 후 다시 만들어야 실행할 수 있다", async () => {
    const { start } = mount("segment-edit", { initialReference: video });
    fireEvent.click(screen.getByRole("button", { name: "검사 영상 마스크 만들기" })); approve(); fireEvent.click(button());
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(start.mock.calls[0]?.[0].references.map((item) => [item.id, item.role])).toEqual([["video-source", "source"], ["local-video-mask", "mask"]]);
    expect(start.mock.calls[0]?.[0].options).toMatchObject({ numFrames: 72, frameRate: 24 });
    approve(); fireEvent.click(screen.getByRole("button", { name: "검사 영상 구간 변경" })); expect(approval().checked).toBe(false);
    approve(); fireEvent.click(button()); await screen.findByText("원본 영상과 같은 크기·길이의 영상 마스크를 만들거나 추가해 주세요.");
    expect(start).toHaveBeenCalledOnce(); expect(video.id).toBe("video-source");
  });
  it("외부 영상 마스크 업로드를 유지하고 원본을 제거하면 종속 마스크를 원본으로 승격하지 않는다", async () => {
    const { start } = mount("segment-edit", { initialReference: video });
    const lateCallback = mocks.videoMaskCallbacks[0]; if (!lateCallback) throw new Error("이전 마스크 callback이 필요해요.");
    fireEvent.click(screen.getByRole("button", { name: "검사 영상 마스크 만들기" }));
    fireEvent.change(screen.getByLabelText(/참조 파일/, { selector: "input[type=file]" }), { target: { files: [new File(["mask"], "external-mask.webm", { type: "video/webm" })] } });
    await screen.findByRole("button", { name: "external-mask.webm 제거" });
    act(() => lateCallback({ ...video, id: "late-mask", role: "mask" }));
    expect(screen.queryByTestId("video-mask-editor")).toBeNull(); approve(); fireEvent.click(button());
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(start.mock.calls[0]?.[0].references.map((item) => [item.id, item.role])).toEqual([["video-source", "source"], ["external-mask.webm", "mask"]]);
    fireEvent.click(screen.getByRole("button", { name: "original.mp4 제거" }));
    expect(screen.queryByRole("button", { name: "external-mask.webm 제거" })).toBeNull(); expect(screen.getByTestId("video-mask-editor")).toBeTruthy();
    expect(approval().checked).toBe(false);
  });
  it("이전 원본의 늦은 마스크 callback을 새 원본의 유료 입력에 재사용하지 않는다", async () => {
    const { start } = mount("segment-edit", { initialReference: video });
    const lateCallback = mocks.videoMaskCallbacks[0]; if (!lateCallback) throw new Error("이전 마스크 callback이 필요해요.");
    fireEvent.click(screen.getByRole("button", { name: "original.mp4 제거" }));
    fireEvent.change(screen.getByLabelText(/참조 파일/, { selector: "input[type=file]" }), { target: { files: [new File(["next"], "next.mp4", { type: "video/mp4" })] } });
    await screen.findByRole("button", { name: "next.mp4 제거" });
    act(() => lateCallback({ ...video, id: "late-mask", role: "mask" })); approve(); fireEvent.click(button());
    await screen.findByText("원본 영상과 같은 크기·길이의 영상 마스크를 만들거나 추가해 주세요."); expect(start).not.toHaveBeenCalled();
  });
  it.each([["video-reframe", "projectId"], ["director-console", "id"]])("%s 작업실 링크가 현재 프로젝트의 %s 범위를 유지한다", (toolId, key) => {
    if (!toolId || !key) throw new Error("검사할 도구와 프로젝트 키가 필요해요.");
    const { start } = mount(toolId, { route: `/studio/generate?view=tools&${key}=story-123` });
    const link = screen.getByRole("link", { name: "작업실 열기" });
    const href = link.getAttribute("href"); if (!href) throw new Error("작업실 주소를 찾지 못했어요.");
    const target = new URL(href, "https://fixture.invalid");
    expect(target.pathname).toBe("/studio/generate"); expect(target.searchParams.get(key)).toBe("story-123");
    expect(target.searchParams.get("view")).toBe("media"); expect(start).not.toHaveBeenCalled();
  });
});
