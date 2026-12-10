// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dBackplateSettings, type StudioBg3dBackplateAsset } from "../contracts/studio-bg3d-scenery-settings";
import { StudioBg3dSceneryPanel } from "./StudioBg3dSceneryPanel";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE, normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

const io = vi.hoisted(() => ({ upload: vi.fn<(file: Blob, signal?: AbortSignal) => Promise<StudioBg3dBackplateAsset>>() }));
vi.mock("./studio-bg3d-backplate-storage", () => ({ importStudioBg3dBackplate: io.upload }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
const ASSET: StudioBg3dBackplateAsset = { hash: `sha256:${"1".repeat(64)}`, byteSize: 100, mime: "image/png", width: 800, height: 600 };
const SCENE = normalizeStudioBg3dSceneDocument({ ...BASE, background: { ...BASE.background, backplate: createStudioBg3dBackplateSettings(ASSET) } });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("실제 보기 패널의 배경·태양 입력", () => {
  it("크기·회전·반전·숨기기는 기존 문서 명령과 history commit에 연결된다", () => {
    const onBackground = vi.fn(), onCommit = vi.fn();
    render(<StudioBg3dSceneryPanel document={SCENE} disabled={false} onBackground={onBackground} onLighting={vi.fn()} onCommit={onCommit} />);
    fireEvent.click(screen.getByText("2D 배경 이미지"));
    const scale = screen.getByLabelText("크기(배)");
    fireEvent.change(scale, { target: { value: "1.25" } }); expect(onBackground).not.toHaveBeenCalled();
    fireEvent.blur(scale); expect(onBackground).toHaveBeenLastCalledWith({ backplate: expect.objectContaining({ scale: 1.25 }) });
    fireEvent.click(screen.getByLabelText("가로 반전")); expect(onBackground).toHaveBeenLastCalledWith({ backplate: expect.objectContaining({ flipX: true }) });
    fireEvent.click(screen.getByLabelText("배경 이미지 표시")); expect(onBackground).toHaveBeenLastCalledWith({ backplate: expect.objectContaining({ enabled: false }) });
    expect(onCommit).toHaveBeenCalledTimes(3);
  });
  it("시각·위도 입력 후 적용 버튼에서만 실제 key light와 지리 설정을 함께 전달한다", () => {
    const onLighting = vi.fn(), onCommit = vi.fn();
    render(<StudioBg3dSceneryPanel document={BASE} disabled={false} onBackground={vi.fn()} onLighting={onLighting} onCommit={onCommit} />);
    fireEvent.click(screen.getByText("날짜·위치로 태양 설정"));
    fireEvent.change(screen.getByLabelText("날짜"), { target: { value: "2024-02-29" } });
    fireEvent.change(screen.getByLabelText("현지 시각"), { target: { value: "12:30:30" } });
    const latitude = screen.getByLabelText("위도(북위 +)");
    fireEvent.change(latitude, { target: { value: "-33.8" } }); fireEvent.blur(latitude);
    expect(onLighting).not.toHaveBeenCalled(); fireEvent.click(screen.getByText("태양 위치 적용"));
    expect(onLighting).toHaveBeenCalledWith(expect.objectContaining({ solar: expect.objectContaining({ date: "2024-02-29", time: "12:30:30", latitudeDegrees: -33.8 }), key: expect.objectContaining({ direction: expect.any(Array) }) }));
    expect(onCommit).toHaveBeenCalledOnce();
  });
  it("이미지 준비 중 장면이 교체되면 새 장면에 이전 이미지를 적용하지 않는다", async () => {
    let resolve: (asset: StudioBg3dBackplateAsset) => void = () => {};
    io.upload.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const onBackground = vi.fn(), onCommit = vi.fn();
    const view = render(<StudioBg3dSceneryPanel document={BASE} disabled={false} onBackground={onBackground} onLighting={vi.fn()} onCommit={onCommit} />);
    fireEvent.click(screen.getByText("2D 배경 이미지"));
    fireEvent.change(screen.getByLabelText("배경 이미지 파일"), { target: { files: [new File(["png"], "image.png", { type: "image/png" })] } });
    view.rerender(<StudioBg3dSceneryPanel document={SCENE} disabled={false} onBackground={onBackground} onLighting={vi.fn()} onCommit={onCommit} />);
    await act(async () => resolve(ASSET));
    expect(onBackground).not.toHaveBeenCalled(); expect(onCommit).not.toHaveBeenCalled(); expect(screen.getByRole("alert").textContent).toContain("장면이 바뀌");
  });
  it("언마운트에서 import를 취소하고 잠긴 화면은 문서를 변경하지 않는다", () => {
    io.upload.mockImplementationOnce(() => new Promise(() => {}));
    const props = { document: BASE, onBackground: vi.fn(), onLighting: vi.fn(), onCommit: vi.fn() };
    const view = render(<StudioBg3dSceneryPanel {...props} disabled={false} />);
    fireEvent.click(screen.getByText("2D 배경 이미지"));
    fireEvent.change(screen.getByLabelText("배경 이미지 파일"), { target: { files: [new File(["x"], "x.png")] } });
    const signal = io.upload.mock.calls.at(-1)?.[1]; view.unmount(); expect(signal?.aborted).toBe(true);
    render(<StudioBg3dSceneryPanel {...props} disabled />);
    fireEvent.click(screen.getByText("날짜·위치로 태양 설정")); fireEvent.click(screen.getByText("태양 위치 적용"));
    expect(props.onLighting).not.toHaveBeenCalled();
  });
});
