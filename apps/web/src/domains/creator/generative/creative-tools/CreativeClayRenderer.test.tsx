// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import type { PerspectiveCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeClayRenderer } from "./CreativeClayRenderer";
import type { CreativeArtifact } from "./creative-provider-schema";

const mocks = vi.hoisted(() => ({
  video: vi.fn<typeof import("./creative-clay-export").exportClayRotation>(),
  frame: vi.fn<(angle: number, color: number, distance: number) => void>(),
  release: vi.fn(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko,
}));
vi.mock("./creative-clay-export", () => ({ CLAY_SIZE: 768, exportClayRotation: mocks.video }));
// 예제 메시와 카메라, 재질, 그림자 등은 실제 three 객체로 구성하고 GPU 호출만 대신한다.
vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  return {
    ...three,
    WebGLRenderer: class {
      shadowMap = {};
      constructor(readonly options: { canvas: HTMLCanvasElement }) {}
      setSize(width: number, height: number) {
        this.options.canvas.width = width;
        this.options.canvas.height = height;
      }
      getContext() { return { isContextLost: () => false }; }
      render(scene: Scene, camera: PerspectiveCamera) {
        const model = scene.children.find((child) => child instanceof three.Group);
        const mesh = model?.getObjectByProperty("isMesh", true);
        if (!model || !(mesh instanceof three.Mesh) || !(mesh.material instanceof three.MeshStandardMaterial)) {
          throw new Error("클레이 모델이 없어요.");
        }
        mocks.frame(three.MathUtils.radToDeg(model.rotation.y), mesh.material.color.getHex(), camera.position.length());
      }
      dispose = mocks.release;
      forceContextLoss() { this.options.canvas.dispatchEvent(new Event("webglcontextlost")); }
    },
  };
});

const png = new Blob(["view"], { type: "image/png" });
const video: CreativeArtifact = { kind: "video", name: "clay-turntable.webm", blob: new Blob(["clip"], { type: "video/webm" }) };
const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");

beforeEach(() => {
  mocks.frame.mockClear();
  mocks.release.mockClear();
  mocks.video.mockReset();
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({}) });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(png));
});
afterEach(() => {
  cleanup();
  if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", getContext);
  vi.restoreAllMocks();
});

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
async function openSample() {
  const deliver = vi.fn<(result: CreativeArtifact) => void>();
  const view = render(<MemoryRouter initialEntries={["/studio/generate?view=tools"]}>
    <CreativeClayRenderer onLocalResult={deliver} />
    <Link to="/studio/generate?view=media">영상 탭</Link>
  </MemoryRouter>);
  expect(screen.queryByRole("button", { name: "회전 영상 만들기" })).toBeNull();
  click("예제 조형물 열기");
  await screen.findByText("예제 조형물");
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  const canvas = screen.getByRole("group", { name: /클레이 미리보기/ }).querySelector("canvas");
  if (!canvas) throw new Error("미리보기를 만들지 못했어요.");
  return { ...view, canvas, deliver };
}

describe("클레이 미리보기와 결과 전달", () => {
  it("예제에서 고른 구도와 재질로 PNG를 만든 뒤 초기 구도로 돌아간다", async () => {
    const { deliver, canvas } = await openSample();
    expect([canvas.width, canvas.height]).toEqual([768, 768]);
    const initial = mocks.frame.mock.calls[0];
    if (!initial) throw new Error("초기 구도가 없어요.");
    fireEvent.change(screen.getByLabelText("회전"), { target: { value: "90" } });
    fireEvent.change(screen.getByLabelText("확대"), { target: { value: "125" } });
    click("황토");
    click("현재 구도 PNG 만들기");
    await waitFor(() => expect(deliver).toHaveBeenCalledWith({ name: "clay-view.png", kind: "image", blob: png }));
    expect(mocks.frame).toHaveBeenLastCalledWith(90, 0xcf8065, expect.closeTo(initial[2] / 1.25));
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
    click("초기 구도");
    expect(mocks.frame.mock.calls.at(-1)).toEqual(initial);
  });

  it("시작 각도와 선택한 회전 길이를 사용하고 완료 후 원래 각도로 복귀한다", async () => {
    const { deliver } = await openSample();
    fireEvent.change(screen.getByLabelText("회전"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("한 바퀴"), { target: { value: "3" } });
    mocks.video.mockImplementationOnce(async (draw, _seconds, _signal, progress) => {
      draw(90);
      progress(0.25);
      return video;
    });
    click("회전 영상 만들기");
    expect(screen.getByRole("status").textContent).toContain("25%");
    expect(mocks.frame.mock.calls.at(-1)?.[0]).toBeCloseTo(120);
    expect(mocks.video.mock.calls[0]?.[1]).toBe(3);
    await waitFor(() => expect(deliver).toHaveBeenCalledWith(video));
    expect(mocks.frame.mock.calls.at(-1)?.[0]).toBeCloseTo(30);
  });

  it.each(["취소", "탭 이동", "화면 해제", "그래픽 연결 끊김"])("%s 시 인코딩을 중단하고 늦은 결과를 폐기한다", async (reason) => {
    const { deliver, canvas, unmount } = await openSample();
    let resolve: (result: CreativeArtifact) => void = () => undefined;
    const pending = new Promise<CreativeArtifact>((done) => { resolve = done; });
    mocks.video.mockReturnValueOnce(pending);
    click("회전 영상 만들기");
    expect(screen.getByRole("button", { name: "예제 조형물 열기" })).toHaveProperty("disabled", true);
    if (reason === "취소") click("취소");
    if (reason === "탭 이동") fireEvent.click(screen.getByRole("link", { name: "영상 탭" }));
    if (reason === "화면 해제") unmount();
    if (reason === "그래픽 연결 끊김") fireEvent(canvas, new Event("webglcontextlost"));
    expect(mocks.video.mock.calls[0]?.[2].aborted).toBe(true);
    await act(async () => { resolve(video); await pending; });
    expect(deliver).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
    if (reason === "화면 해제" || reason === "그래픽 연결 끊김") {
      expect(mocks.release).toHaveBeenCalledOnce();
      expect(canvas.width).toBe(0);
    }
    if (reason === "그래픽 연결 끊김") {
      expect(screen.getByRole("alert").textContent).toContain("다시 열어");
      click("예제 조형물 열기");
      await screen.findByText("예제 조형물");
      expect(screen.queryByRole("alert")).toBeNull();
    }
  });

  it("잘못된 모델 교체와 영상 인코딩 실패 후에도 기존 예제로 PNG를 만들 수 있다", async () => {
    const { canvas, deliver } = await openSample();
    const file = new File([new Uint8Array(128)], "broken.glb", { type: "model/gltf-binary" });
    fireEvent.change(screen.getByLabelText("GLB 모델 열기"), { target: { files: [file] } });
    await screen.findByRole("alert");
    expect(canvas.isConnected).toBe(true);
    expect(mocks.release).not.toHaveBeenCalled();
    mocks.video.mockRejectedValueOnce(new Error("인코더를 열 수 없어요."));
    click("회전 영상 만들기");
    await screen.findByText("인코더를 열 수 없어요.");
    expect(deliver).not.toHaveBeenCalled();
    click("현재 구도 PNG 만들기");
    await waitFor(() => expect(deliver).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(deliver).toHaveBeenCalledWith({ kind: "image", name: "clay-view.png", blob: png });
  });
});
