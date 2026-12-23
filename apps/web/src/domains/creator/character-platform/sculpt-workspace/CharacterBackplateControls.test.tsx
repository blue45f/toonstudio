// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Scene, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { StudioCutBackplateStageContext } from "../../studio-cuttoon-editor/studio-cut-backplate-stage-port";
import { CharacterBackplateControls } from "./CharacterBackplateControls";
import { CharacterBackplateLayer } from "./CharacterBackplateLayer";
import { DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-sculpt-framing";
import { useCharacterBackplate } from "./useCharacterBackplate";

import type { StudioCutBackplateStagePort } from "../../studio-cuttoon-editor/studio-cut-backplate-stage-port";
import type { CharacterBackplateCameraHost, CharacterBackplateHostView } from "./useCharacterBackplate";
import type { StudioVrmCameraSettings, StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";

const SURFACE = { left: 0, top: 0, x: 0, y: 0, width: 1200, height: 800, right: 1200, bottom: 800, toJSON: () => ({}) };
const PNG_1024x512 = `data:image/png;base64,${btoa(String.fromCharCode(
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0, 0, 0x04, 0x00, 0, 0, 0x02, 0x00, 8, 6, 0, 0,
))}`;

const CAMERA: StudioVrmCameraSettings = {
  projection: "perspective", position: [0, 1.4, 3], target: [0, 1.1, 0], up: [0, 1, 0], fovDegrees: 30, near: 0.1, far: 20,
};

type Host = CharacterBackplateHostView & CharacterBackplateCameraHost & { captureRef: { current: { scene: Scene } } };

function makeHost(overrides: Partial<Host> = {}): Host & { restoreCamera: ReturnType<typeof vi.fn> } {
  let camera = CAMERA;
  const restoreCamera = vi.fn((next: StudioVrmCameraSettings) => { camera = next; });
  return {
    status: "ready",
    initialScene: undefined,
    viewportApiRef: { current: { readCamera: () => camera, restoreCamera } },
    vrm: { scene: { getWorldPosition: (target: Vector3) => target.set(0, 0, 0) } },
    captureRef: { current: { scene: new Scene() } },
    restoreCamera,
    ...overrides,
  };
}

function Harness({ h, suspended = false }: { readonly h: Host; readonly suspended?: boolean }) {
  const backplate = useCharacterBackplate(h);
  return (
    <div data-character-shaper-stage="true">
      <CharacterBackplateLayer backplate={backplate} framing={DEFAULT_CHARACTER_OUTPUT_FRAMING} suspended={suspended} />
      <section data-testid="viewport"><canvas data-testid="gl" /></section>
      <CharacterBackplateControls backplate={backplate} h={h} framing={DEFAULT_CHARACTER_OUTPUT_FRAMING} suspendGuides={suspended} />
    </div>
  );
}

class FakeTrack extends EventTarget {
  constructor(readonly kind: "video" | "audio") { super(); }
  stop = vi.fn();
}

function fakeStream(tracks: FakeTrack[]): MediaStream {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((track) => track.kind === "video"),
    getAudioTracks: () => tracks.filter((track) => track.kind === "audio"),
  } as unknown as MediaStream;
}

async function flush() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: "원고 배경" }));
  return screen.getByRole("region", { name: "원고 배경 맞춤" });
}

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(SURFACE as DOMRect);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("원고 배경 패널", () => {
  it("버튼으로 열고 닫히며, 개인정보 안내와 캡처 제외 안내를 보여 준다", () => {
    render(<Harness h={makeHost()} />);
    const toggle = screen.getByRole("button", { name: "원고 배경" });
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    const panel = openPanel();
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(within(panel).getByText(/녹화·저장·전송하지 않고/u)).toBeTruthy();
    expect(within(panel).getByText(/PNG·PSD·컷에 들어가지 않아요/u)).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "원고 배경 패널 닫기" }));
    expect(screen.queryByRole("region", { name: "원고 배경 맞춤" })).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("작업 창은 클릭한 뒤에만 요청하고, 멈추기 · 닫기에서 모든 트랙을 멈춘다", async () => {
    const video = new FakeTrack("video");
    const getDisplayMedia = vi.fn(async () => fakeStream([video]));
    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
    const host = makeHost();
    const { container, unmount } = render(<Harness h={host} />);
    const panel = openPanel();
    expect(getDisplayMedia).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "작업 창 실시간 보기" }));
    await flush();
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-character-backplate-layer]")?.getAttribute("data-character-backplate-source")).toBe("window");
    expect(container.querySelector("video")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "창 보기 멈추기" }));
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-character-backplate-layer]")?.getAttribute("data-character-backplate-source")).toBe("none");

    const second = new FakeTrack("video");
    getDisplayMedia.mockResolvedValueOnce(fakeStream([second]));
    fireEvent.click(within(screen.getByRole("region", { name: "원고 배경 맞춤" })).getByRole("button", { name: "작업 창 실시간 보기" }));
    await flush();
    unmount();
    expect(second.stop).toHaveBeenCalledTimes(1);
  });

  it("배경은 DOM 레이어에만 그려지고 캡처 장면에는 아무것도 더하지 않는다", async () => {
    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia: async () => fakeStream([new FakeTrack("video")]) } });
    const host = makeHost();
    const { container } = render(<Harness h={host} />);
    const panel = openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "작업 창 실시간 보기" }));
    await flush();
    fireEvent.click(within(panel).getByLabelText("윤곽만"));
    fireEvent.change(within(panel).getByLabelText(/불투명도/u), { target: { value: "40" } });
    const layer = container.querySelector<HTMLElement>("[data-character-backplate-layer]");
    expect(layer?.getAttribute("aria-hidden")).toBe("true");
    expect(layer?.getAttribute("data-character-backplate-layer")).toBe("on");
    expect(layer?.style.opacity).toBe("0.4");
    expect(layer?.className).toContain("pointer-events-none");
    // WebGL 캔버스 밖, 앞쪽 형제다(CSS 가 뷰포트 바탕만 걷어 뒤로 비친다).
    expect(layer?.compareDocumentPosition(screen.getByTestId("gl")) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(host.captureRef.current.scene.children).toHaveLength(0);
    expect(host.captureRef.current.scene.background).toBeNull();
    // 윤곽 캔버스는 구도 가이드 · 표면 측정이 WebGL 캔버스로 오인하지 않게 표시한다.
    expect(layer?.querySelector("canvas")?.getAttribute("data-character-backplate-canvas")).toBe("true");
    const css = readFileSync(join(process.cwd(), "apps/web/src/domains/creator/character-platform/sculpt-workspace/character-backplate.css"), "utf8");
    expect(css).toContain('[data-character-backplate-layer="on"]) > section');
  });

  it("이미지가 아닌 파일은 이유와 함께 거절한다", async () => {
    render(<Harness h={makeHost()} />);
    const panel = openPanel();
    const drop = panel.querySelector("[data-character-backplate-dropzone]");
    if (!drop) throw new Error("drop zone");
    fireEvent.drop(drop, { dataTransfer: { files: [new File(["x"], "a.txt", { type: "text/plain" })], items: [] } });
    await flush();
    expect(within(panel).getByRole("alert").textContent).toContain("이미지 파일만");
  });
});

describe("투시 맞춤 조작", () => {
  it("소실선 두 쌍으로 카메라 화각 · 피치 · 롤을 바꾸고 결과를 읽어 준다", () => {
    const host = makeHost();
    render(<Harness h={host} />);
    const panel = openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "카메라에 맞추기" }));
    expect(host.restoreCamera).toHaveBeenCalledTimes(1);
    const applied = host.restoreCamera.mock.calls[0]![0] as StudioVrmCameraSettings;
    // 기본 선의 소실점 (140, 406.7) · (1060, 406.7) → f ≈ 459.95 px, 세로 화각 ≈ 82°.
    expect(applied.fovDegrees).toBeCloseTo(2 * Math.atan(400 / Math.sqrt(460 ** 2 - (20 / 3) ** 2)) * 180 / Math.PI, 3);
    expect(applied.target).toEqual(CAMERA.target);
    expect(within(panel).getByRole("status").textContent).toMatch(/카메라를 맞췄어요 · 화각 82\.\d°/u);
  });

  it("핸들은 키보드로 옮기고, 1점 투시의 잘못된 렌즈값은 알린다", () => {
    const host = makeHost();
    render(<Harness h={host} />);
    const panel = openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "선 긋기" }));
    const handle = screen.getByRole("button", { name: /첫째 방향 1번 선 시작점 \(가로 70%/u });
    fireEvent.keyDown(handle, { key: "ArrowRight", shiftKey: true });
    expect(screen.getByRole("button", { name: /첫째 방향 1번 선 시작점 \(가로 71%/u })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("radio", { name: /1점 투시/u }));
    expect((within(panel).getByRole("spinbutton") as HTMLInputElement).value).toBe(String(Math.round(12 / Math.tan(15 * Math.PI / 180))));
    fireEvent.change(within(panel).getByRole("spinbutton"), { target: { value: "2" } });
    fireEvent.click(within(panel).getByRole("button", { name: "카메라에 맞추기" }));
    expect(within(panel).getByRole("alert").textContent).toContain("렌즈값은 8~400 mm");
    expect(host.restoreCamera).not.toHaveBeenCalled();
  });

  it("발 위치를 누르면 그 자리에 캐릭터가 서도록 카메라를 옮긴다", () => {
    const host = makeHost();
    const { container } = render(<Harness h={host} />);
    const panel = openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "발 위치 지정" }));
    const overlay = container.querySelector("[data-character-perspective-overlay]");
    expect(overlay?.getAttribute("data-character-perspective-overlay")).toBe("foot");
    const surface = screen.getByRole("button", { name: /발 위치 고르기/u });
    expect(document.activeElement).toBe(surface);
    fireEvent.click(surface, { clientX: 700, clientY: 760, detail: 1 });
    expect(host.restoreCamera).toHaveBeenCalledTimes(1);
    const moved = host.restoreCamera.mock.calls[0]![0] as StudioVrmCameraSettings;
    expect(moved.position[1]).toBe(CAMERA.position[1]);
    expect(moved.target[0]).not.toBe(CAMERA.target[0]);
    expect(within(panel).getByRole("status").textContent).toContain("누른 자리에 캐릭터가 서도록");
  });
});

describe("발 위치 키보드 조작", () => {
  it("방향키로 십자 표시를 옮기고 Enter(키보드 클릭)로 그 자리에 세운다", () => {
    const host = makeHost();
    render(<Harness h={host} />);
    const panel = openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "발 위치 지정" }));
    const surface = screen.getByRole("button", { name: /발 위치 고르기/u });
    fireEvent.keyDown(surface, { key: "ArrowDown", shiftKey: true });
    expect(screen.getByRole("button", { name: /세로 76%/u })).toBe(surface);
    fireEvent.click(surface, { detail: 0 });
    expect(host.restoreCamera).toHaveBeenCalledTimes(1);
    const moved = host.restoreCamera.mock.calls[0]![0] as StudioVrmCameraSettings;
    // 가로 가운데를 골랐으므로 좌우로는 옮기지 않고 앞뒤로만 옮긴다.
    expect(moved.target[0]).toBeCloseTo(CAMERA.target[0], 9);
    expect(moved.target[2]).not.toBeCloseTo(CAMERA.target[2], 3);
    expect(screen.queryByRole("button", { name: /발 위치 고르기/u })).toBeNull();
  });
});

describe("연결 컷 백플레이트", () => {
  it("컷에서 열면 캐릭터를 뺀 컷 배경을 컷 프레임에 맞춰 자동으로 깐다", async () => {
    const created: string[] = [];
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = () => { created.push("blob:cut"); return "blob:cut"; };
    URL.revokeObjectURL = () => undefined;
    onTestFinished(() => { URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke; });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (callback: BlobCallback) {
      callback(new Blob(["png"], { type: "image/png" }));
    });
    const hidden: boolean[] = [];
    const characterNode = {
      shown: true,
      getAttr: (key: string) => key === "studioElementId" ? "cut-1" : undefined,
      getParent: () => null,
      visible(value?: boolean) { if (value !== undefined) { this.shown = value; } return this.shown; },
    };
    const layout = { width: 720, height: 1280, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
    const stage = {
      width: () => layout.width, height: () => layout.height, x: () => layout.x, y: () => layout.y,
      scaleX: () => layout.scaleX, scaleY: () => layout.scaleY,
      rotation: (angle?: number) => { if (angle !== undefined) layout.rotation = angle; return layout.rotation; },
      size: (box: { width: number; height: number }) => Object.assign(layout, box),
      position: (point: { x: number; y: number }) => Object.assign(layout, point),
      scale: (value: { x: number; y: number }) => Object.assign(layout, { scaleX: value.x, scaleY: value.y }),
      draw: () => undefined,
      findOne: (selector: (node: typeof characterNode) => boolean) => selector(characterNode) ? characterNode : null,
      find: () => [],
      toCanvas: ({ pixelRatio }: { pixelRatio: number }) => {
        hidden.push(!characterNode.shown);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(layout.width * pixelRatio);
        canvas.height = Math.round(layout.height * pixelRatio);
        return canvas;
      },
    };
    const port: StudioCutBackplateStagePort = {
      stage: () => stage,
      geometry: () => ({ documentWidth: 720, documentHeight: 1280, effectiveScale: 1 }),
      targetElement: () => ({ id: "cut-1", x: 40, y: 60, width: 400, height: 200, rotation: 0, src: PNG_1024x512 }),
    };
    const scene = { characterDocumentId: "chardoc-1", render: { width: 900, height: 1300 } };
    const host = makeHost({ initialScene: scene as unknown as StudioVrmSceneDocument, initialDataUrl: PNG_1024x512 });
    const view = (suspended: boolean) => (
      <StudioCutBackplateStageContext.Provider value={port}><Harness h={host} suspended={suspended} /></StudioCutBackplateStageContext.Provider>
    );
    const { container, rerender } = render(view(false));
    await vi.waitFor(
      () => expect(container.querySelector("[data-character-backplate-frame] img")).toBeTruthy(),
      { timeout: 5000 },
    );
    expect(hidden).toEqual([true]);
    expect(characterNode.shown).toBe(true);
    const layer = container.querySelector("[data-character-backplate-layer]");
    expect(layer?.getAttribute("data-character-backplate-source")).toBe("cut");
    const frame = container.querySelector<HTMLElement>("[data-character-backplate-frame]");
    // 1200×800 표면, 컷 render 900×1300: 세로 전체 · 가로 (900/1300)/(1200/800).
    // jsdom 31은 CSS 숫자를 유효 숫자 여섯 자리로 돌려준다(46.1538%). 그 자릿수까지만 견준다.
    const width = (900 / 1300) / 1.5;
    expect(parseFloat(frame!.style.width)).toBeCloseTo(width * 100, 3);
    expect(parseFloat(frame!.style.left)).toBeCloseTo((1 - width) / 2 * 100, 3);
    expect(frame!.style.top).toBe("0%");
    expect(frame!.style.height).toBe("100%");
    expect(frame!.querySelector("img")?.getAttribute("src")).toBe("blob:cut");
    expect(created).toHaveLength(1);

    const panel = openPanel();
    fireEvent.change(within(panel).getByLabelText(/불투명도/u), { target: { value: "40" } });
    fireEvent.click(within(panel).getByRole("button", { name: "선 긋기" }));
    fireEvent.click(within(panel).getByRole("button", { name: "원고 배경 패널 닫기" }));
    const guides = () => container.querySelector('[data-character-perspective-overlay="editing"]');
    expect(guides()).toBeTruthy();
    const image = frame?.querySelector("img");
    rerender(view(true));
    expect(layer).toHaveProperty("hidden", true);
    expect(layer?.getAttribute("data-character-backplate-layer")).toBe("off");
    expect(guides()).toBeNull();
    expect(screen.getByRole("button", { name: "원고 배경" })).toBeTruthy();
    rerender(view(false));
    expect(layer).toHaveProperty("hidden", false);
    expect(layer?.getAttribute("data-character-backplate-layer")).toBe("on");
    expect(guides()).toBeTruthy();
    expect(container.querySelector("[data-character-backplate-frame] img")).toBe(image);
    expect(created).toHaveLength(1);
    expect(hidden).toEqual([true]);
    expect(within(openPanel()).getByLabelText(/불투명도/u)).toHaveProperty("value", "40");
    expect(host.restoreCamera).not.toHaveBeenCalled();
    expect(host.captureRef.current.scene.children).toHaveLength(0);
  });
});
