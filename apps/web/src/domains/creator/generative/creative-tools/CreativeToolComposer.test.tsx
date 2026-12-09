// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeToolComposer } from "./CreativeToolComposer";
import { creativeTool } from "./creative-tool-catalog";
import type { CreativeArtifact, CreativeReference, CreativeRequest } from "./creative-provider-schema";

const mocks = vi.hoisted(() => ({
  read: vi.fn<(file: File, role: CreativeReference["role"], signal?: AbortSignal) => Promise<CreativeReference>>(),
  resize: vi.fn<(source: CreativeReference, width: number, height: number, fit: "contain" | "cover", signal?: AbortSignal) => Promise<CreativeArtifact>>(),
  total: vi.fn<(references: readonly CreativeReference[]) => void>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./creative-provider", () => ({ creativeModel: (operation: string) => ({ id: operation, label: "검증용 실행기", docs: "https://fal.ai/models/fixture" }) }));
vi.mock("./creative-input", () => ({ readCreativeReference: mocks.read, resizeCreativeImage: mocks.resize, assertCreativeReferenceTotal: mocks.total }));
vi.mock("./CreativeMaskEditor", () => ({
  CreativeMaskEditor: ({ source, onMaskChange, disabled }: {
    source: CreativeReference | null; onMaskChange: (mask: CreativeReference | null) => void; disabled?: boolean;
  }) => <div data-testid="mask-editor-source" data-source-id={source?.id ?? ""}>
    <button type="button" disabled={disabled || !source} onClick={() => {
      if (source) onMaskChange({ ...source, id: "painted-mask", name: "mask.png", role: "mask" });
    }}>검사 영역 칠하기</button>
  </div>,
}));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const image: CreativeReference = Object.freeze({ id: "portrait-source", name: "portrait.png", kind: "image", role: "source", dataUrl: PNG, width: 400, height: 200 });
const audio: CreativeReference = { id: "speech-source", name: "speech.wav", kind: "audio", role: "reference", dataUrl: "data:audio/wav;base64,UklGRgQAAABXQVZF", durationSec: 3 };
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
function mount(toolId: string, options: { connected?: boolean; initialReference?: CreativeReference; route?: string } = {}) {
  const start = vi.fn<(request: CreativeRequest) => Promise<string | null>>().mockResolvedValue("job-created");
  const local = vi.fn<(artifact: CreativeArtifact) => void>();
  const view = render(<MemoryRouter initialEntries={[options.route ?? "/studio/generate?view=tools"]}><CreativeToolComposer tool={creativeTool(toolId)} connected={options.connected ?? true} ready={options.connected !== false} busy={false}
    initialReference={options.initialReference} onStart={start} onLocalResult={local} /></MemoryRouter>);
  return { ...view, start, local };
}
beforeEach(() => {
  mocks.read.mockReset().mockImplementation(async (file, role) => ({ ...(file.type.startsWith("audio/") ? audio : image), name: file.name, role }));
  mocks.resize.mockReset().mockResolvedValue({ blob: new Blob(["fixture"], { type: "image/png" }), name: "portrait-resized.png", kind: "image" });
  mocks.total.mockReset();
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
