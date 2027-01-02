// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getSharedZeroCopyWorkerPool } from "@/shared/runtime/zero-copy-worker-pool";
import { useApp } from "@/shared/lib/store";

import { StudioArtworkSelectionContext, type StudioArtworkSelection } from "../cuttoon-editor/studio-artwork-selection";
import { renderStudioArtworkProp } from "../cuttoon-editor/studio-artwork-prop-source";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { StudioShotReverseCameraDropper } from "./StudioShotReverseCameraDropper";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import { analyzeReferenceImagePixels, solveCameraFromShotObservation } from "./studio-shot-reverse-camera";

vi.mock("../cuttoon-editor/studio-artwork-prop-source", () => ({ renderStudioArtworkProp: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createMockHost(overrides: Record<string, unknown> = {}) {
  return {
    primitives: [{ id: "room-1", name: "교실" }],
    customModels: [],
    sharedCharacters: [],
    selectedIds: new Set<string>(),
    updateCameraLens: vi.fn(),
    ...overrides,
  };
}

function castHost() {
  const a = { id: "a", name: "가람", modelId: "cast", position: [4, 0.5, -6], scale: [1, 1.2, 1] } as const;
  const b = { ...a, id: "b", name: "보라", position: [-4, 0, 2] } as const;
  const customModels = [a, b];
  const host = {
    ...createMockHost(), customModels, physicsRuntimeSourceRef: { current: { customModels } },
    genericModelClassifications: new Map([["cast", "character"]]),
  };
  return {
    first: { ...host, selectedIds: new Set([a.id]), selectedCustomModel: a },
    second: { ...host, selectedIds: new Set([b.id]), selectedCustomModel: b },
  };
}

function pngFile(name = "복도.png", width = 96, height = 64) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new File([bytes], name, { type: "image/png" });
}

function mockArtwork() {
  const create = vi.fn(() => "blob:artwork");
  const revoke = vi.fn();
  const decode = vi.fn((finish: () => void) => queueMicrotask(finish));
  const remove = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = revoke;
  });
  vi.stubGlobal("Image", class {
    naturalWidth = 96;
    naturalHeight = 64;
    onload: (() => void) | null = null;
    removeAttribute = remove;
    set src(_src: string) { decode(() => this.onload?.()); }
  });
  const rgba = new Uint8ClampedArray(96 * 64 * 4);
  rgba.fill(255, 0, 96 * 16 * 4);
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag, options) => {
    const element = createElement(tag, options);
    if (element instanceof HTMLCanvasElement) {
      Object.defineProperty(element, "getContext", { value: () => ({
        drawImage: vi.fn(), getImageData: () => ({ data: rgba }),
      }) });
      element.toDataURL = () => "data:image/png;base64,AA==";
    }
    return element;
  });
  const result = analyzeReferenceImagePixels(rgba, 96, 64);
  const submit = vi.spyOn(getSharedZeroCopyWorkerPool(), "submit").mockResolvedValue(result);
  const choose = (file: string | File = "복도.png") => {
    const panel = screen.getByTestId("shot-reverse-dropper-disclosure");
    const summary = panel.querySelector("summary");
    if (!panel.hasAttribute("open") && summary) fireEvent.click(summary);
    const input = panel.querySelector("input");
    if (!input) throw new Error("원고 선택 입력이 없어요.");
    fireEvent.change(input, { target: { files: [typeof file === "string" ? pngFile(file) : file] } });
  };
  return { submit, result, create, revoke, decode, remove, choose };
}

describe("StudioShotReverseCameraDropper", () => {
  it("기기에서 읽은 컷은 미리보기에서만 확인하고 취소하거나 한 번만 적용한다", async () => {
    const { choose, revoke } = mockArtwork();
    const h = createMockHost({ sceneBaseDocument: { camera: { projection: "orthographic" } } });
    const onApplied = vi.fn();
    render(<StudioShotReverseCameraDropper h={h} busy={false} onApplied={onApplied} />);
    choose();
    expect((await screen.findByTestId("shot-reverse-preview")).textContent).toContain("복도.png");
    expect(revoke).toHaveBeenCalledWith("blob:artwork");
    expect(screen.getByTestId("shot-reverse-dropper-disclosure").textContent).toContain("평행 투영");
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("shot-reverse-cancel-btn"));
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    expect(onApplied).not.toHaveBeenCalled();
    choose();
    fireEvent.click(await screen.findByTestId("shot-reverse-apply-btn"));
    expect(h.updateCameraLens).toHaveBeenCalledTimes(1);
    const update = h.updateCameraLens.mock.calls[0]?.[0];
    expect(update({ projection: "orthographic", zoom: 3, nearClip: 0.02, twoPointLocked: true })).toMatchObject({
      projection: "perspective", zoom: 1, nearClip: 0.02, twoPointLocked: false, lensShift: [0, 0],
      fovDegrees: onApplied.mock.calls[0]?.[0].fovDegrees,
    });
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("shot-reverse-apply-btn")).toBeNull();
  });

  it("프리셋과 원고 구도 모두 선택한 인물의 위치와 키를 기준으로 삼는다", async () => {
    const { choose, result } = mockArtwork();
    const { first, second } = castHost();
    const applied = vi.fn();
    const { rerender } = render(<StudioShotReverseCameraDropper h={first} busy={false} onApplied={applied} />);
    fireEvent.click(screen.getByTestId("shot-reverse-preset-hero-low-angle"));
    const preset = first.updateCameraLens.mock.calls[0]?.[0]({});
    expect(preset.target[0]).toBe(4);
    expect(preset.target[1]).toBeCloseTo(0.5 + 1.7 * 1.2 * 0.72, 3);
    expect(preset.target[2]).toBe(-6);
    expect(applied.mock.calls[0]?.[0].presetId).toBe("hero-low-angle");
    expect(screen.getByTestId("shot-reverse-preset-hero-low-angle").getAttribute("aria-pressed")).toBe("true");
    rerender(<StudioShotReverseCameraDropper h={second} busy={false} onApplied={applied} />);
    expect(screen.getByTestId("shot-reverse-preset-hero-low-angle").getAttribute("aria-pressed")).toBe("false");
    choose();
    await screen.findByTestId("shot-reverse-preview");
    expect(screen.getByTestId("shot-reverse-dropper-disclosure").textContent).toContain("보라");
    fireEvent.click(screen.getByTestId("shot-reverse-apply-btn"));
    const expected = solveCameraFromShotObservation({ ...result, subjectBase: [-4, 0, 2], subjectHeightMeters: 1.7 * 1.2 });
    expect(second.updateCameraLens.mock.calls[1]?.[0]({})).toMatchObject({
      position: expected.position, target: expected.target, up: expected.up,
    });
    expect(applied).toHaveBeenLastCalledWith(expected);
  });

  it("파일을 고르는 동안 선택만 바뀌면 원고를 읽지 않는다", () => {
    const { choose, submit, create } = mockArtwork();
    const { first, second } = castHost();
    const { rerender } = render(<StudioShotReverseCameraDropper h={first} busy={false} />);
    fireEvent.click(screen.getByTestId("shot-reverse-upload-btn"));
    rerender(<StudioShotReverseCameraDropper h={second} busy={false} />);
    choose();
    expect(screen.getByRole("alert").textContent).toContain("촬영 대상");
    expect(submit).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(first.updateCameraLens).not.toHaveBeenCalled();
  });

  it("같은 장면에서 분석 중 배역을 바꾸면 이전 요청을 취소하고 새 미리보기를 보존한다", async () => {
    const { choose, submit, result } = mockArtwork();
    const delayed = Promise.withResolvers<typeof result>();
    submit.mockReturnValueOnce(delayed.promise);
    const { first, second } = castHost();
    const { rerender } = render(<StudioShotReverseCameraDropper h={first} busy={false} />);
    choose();
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    rerender(<StudioShotReverseCameraDropper h={second} busy={false} />);
    expect(submit.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("촬영 대상");
    choose("새 컷.png");
    await screen.findByTestId("shot-reverse-preview");
    await act(async () => { delayed.resolve(result); });
    expect(screen.getByTestId("shot-reverse-preview").textContent).toContain("새 컷.png");
    expect(first.updateCameraLens).not.toHaveBeenCalled();
  });

  it("미리보기 중 배역이 바뀌면 적용을 누르기 전에 취소하고 이유를 안내한다", async () => {
    const { choose } = mockArtwork();
    const { first, second } = castHost();
    const { rerender } = render(<StudioShotReverseCameraDropper h={first} busy={false} />);
    choose();
    await screen.findByTestId("shot-reverse-preview");
    rerender(<StudioShotReverseCameraDropper h={second} busy={false} />);
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    expect(screen.queryByTestId("shot-reverse-apply-btn")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("촬영 대상");
    expect(first.updateCameraLens).not.toHaveBeenCalled();
  });

  it.each(["분석 완료", "적용", "프리셋"])("%s 직전 렌더보다 선택 참조가 먼저 바뀌어도 이전 구도를 적용하지 않는다", async when => {
    const { choose, submit, result } = mockArtwork();
    const delayed = Promise.withResolvers<typeof result>();
    const { first } = castHost();
    const selectedIdsRef = { current: new Set(["a"]) };
    render(<StudioShotReverseCameraDropper h={{ ...first, selectedIdsRef }} busy={false} />);
    if (when === "분석 완료") submit.mockReturnValueOnce(delayed.promise);
    if (when !== "프리셋") {
      choose();
      await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
      if (when === "적용") await screen.findByTestId("shot-reverse-preview");
    } else {
      fireEvent.click(screen.getByTestId("shot-reverse-dropper-disclosure").querySelector("summary")!);
    }
    selectedIdsRef.current = new Set(["b"]);
    if (when === "분석 완료") await act(async () => { delayed.resolve(result); });
    else fireEvent.click(screen.getByTestId(when === "적용" ? "shot-reverse-apply-btn" : "shot-reverse-preset-hero-low-angle"));
    expect(screen.getByRole("alert").textContent).toContain("촬영 대상");
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    expect(first.updateCameraLens).not.toHaveBeenCalled();
  });

  it("같은 원고 인물의 배치 좌표가 바뀌거나 연결이 끊기면 다른 인물로 대신 촬영하지 않는다", async () => {
    const { choose } = mockArtwork();
    const linked = {
      elementId: "lead", label: "주인공", runtimeKey: "lead:pose", modelRuntimeKey: "lead",
      stageTransform: { position: [1, 0, 2], rotationY: 0 },
    };
    const other = { ...linked, elementId: "friend", runtimeKey: "friend:pose", label: "친구" };
    const h = createMockHost({ sharedCharacters: [other, linked], effectiveSelectedSharedCharacterElementId: "lead" });
    const { rerender } = render(<StudioShotReverseCameraDropper h={h} busy={false} />);
    choose();
    await screen.findByTestId("shot-reverse-preview");
    linked.stageTransform.position[0] = 2;
    rerender(<StudioShotReverseCameraDropper h={h} busy={false} />);
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("촬영 대상");
    const missing = createMockHost({ sharedCharacters: [other], effectiveSelectedSharedCharacterElementId: "lead" });
    rerender(<StudioShotReverseCameraDropper h={missing} busy={false} />);
    expect(screen.getByTestId("shot-reverse-upload-btn").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("shot-reverse-preset-hero-low-angle").hasAttribute("disabled")).toBe(true);
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(missing.updateCameraLens).not.toHaveBeenCalled();
  });

  it("아직 불러오는 중이거나 숨겨졌거나 부모의 로컬 좌표만 있는 인물을 원점으로 대신 촬영하지 않는다", () => {
    const { first } = castHost();
    const child = { ...first.selectedCustomModel, parentId: "group" };
    const { rerender } = render(<StudioShotReverseCameraDropper h={first} busy={false} />);
    for (const patch of [
      { readyCloneIds: new Set(["b"]) },
      { effectivelyVisibleLayerIds: new Set(["b"]) },
      { getCustomModels: () => [child] },
      { getCustomModels: () => [] },
    ]) {
      rerender(<StudioShotReverseCameraDropper h={{ ...first, ...patch }} busy={false} />);
      expect(screen.getByTestId("shot-reverse-upload-btn").hasAttribute("disabled")).toBe(true);
      expect(screen.getByTestId("shot-reverse-preset-hero-low-angle").hasAttribute("disabled")).toBe(true);
    }
    expect(first.updateCameraLens).not.toHaveBeenCalled();
  });

  it("헤더 검사가 끝나기 전에 취소하면 이미지나 분석 요청을 만들지 않는다", async () => {
    const { choose, create, submit } = mockArtwork();
    const h = createMockHost();
    render(<StudioShotReverseCameraDropper h={h} busy={false} />);
    choose();
    fireEvent.keyDown(screen.getByTestId("shot-reverse-cancel-btn"), { key: "Escape" });
    choose("다시 고른 컷.png");
    expect((await screen.findByTestId("shot-reverse-preview")).textContent).toContain("다시 고른 컷.png");
    expect(create).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("이미지를 디코딩하는 중에 취소하면 주소와 표시 대상을 정리하고 늦은 완료를 무시한다", async () => {
    const { choose, revoke, submit, decode, remove } = mockArtwork();
    decode.mockImplementationOnce(() => undefined);
    const h = createMockHost();
    render(<StudioShotReverseCameraDropper h={h} busy={false} />);
    choose();
    await waitFor(() => expect(decode).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(screen.getByTestId("shot-reverse-cancel-btn"), { key: "Escape" });
    await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
    expect(remove).toHaveBeenCalledWith("src");
    await act(async () => { decode.mock.calls[0]?.[0](); });
    expect(submit).not.toHaveBeenCalled();
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("용량·픽셀·변 길이·실제 형식 오류는 디코드 전에 안내하고 같은 패널에서 재시도한다", async () => {
    const { choose, create, submit } = mockArtwork();
    const h = createMockHost();
    render(<StudioShotReverseCameraDropper h={h} busy={false} />);
    const tooLarge = pngFile();
    Object.defineProperty(tooLarge, "size", { value: 16 * 1024 * 1024 + 1 });
    for (const [file, message] of [
      [tooLarge, "16MiB"], [pngFile("세로.png", 100, 12001), "12,000px"],
      [pngFile("큰 컷.png", 8192, 5121), "화소"],
      [new File([pngFile()], "형식.jpg", { type: "image/jpeg" }), "확장자"],
      [new File(["그림 아님"], "메모.png", { type: "image/png" }), "PNG"],
      [new File([], "빈 파일.webp", { type: "image/webp" }), "비어"],
    ] as const) {
      choose(file);
      expect((await screen.findByRole("alert")).textContent).toContain(message);
      expect(screen.getByTestId("shot-reverse-upload-btn").hasAttribute("disabled")).toBe(false);
    }
    expect(create).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    choose(pngFile("경계.png", 8192, 5120));
    expect((await screen.findByTestId("shot-reverse-preview")).textContent).toContain("경계.png");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("JPEG와 MIME이 비어 있는 WebP도 확장자와 헤더가 맞으면 분석한다", async () => {
    const { choose, submit } = mockArtwork();
    render(<StudioShotReverseCameraDropper h={createMockHost()} busy={false} />);
    const jpeg = new Uint8Array([255, 216, 255, 192, 0, 8, 8, 0, 64, 0, 96, 1, 255, 217]);
    const webp = new Uint8Array([
      82, 73, 70, 70, 22, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88,
      10, 0, 0, 0, 0, 0, 0, 0, 95, 0, 0, 63, 0, 0,
    ]);
    for (const file of [new File([jpeg], "인물.jpg", { type: "image/jpeg" }), new File([webp], "풍경.webp")]) {
      choose(file);
      expect((await screen.findByTestId("shot-reverse-preview")).textContent).toContain(file.name);
      fireEvent.click(screen.getByTestId("shot-reverse-cancel-btn"));
    }
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it("헤더보다 큰 디코드 결과는 그리지 않고 주소를 해제한다", async () => {
    const { choose, submit, revoke, remove } = mockArtwork();
    render(<StudioShotReverseCameraDropper h={createMockHost()} busy={false} />);
    choose(pngFile("불일치.png", 10, 10));
    expect((await screen.findByRole("alert")).textContent).toContain("손상");
    expect(submit).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("src");
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("끌어놓은 이미지도 잠금 중이거나 미리본 뒤 장면이 교체되면 적용할 수 없다", async () => {
    mockArtwork();
    const scene = { current: { customModels: [] } };
    const h = createMockHost({ physicsRuntimeSourceRef: scene });
    const { rerender } = render(<StudioShotReverseCameraDropper h={h} busy={false} />);
    fireEvent.drop(screen.getByTestId("shot-reverse-upload-btn"), {
      dataTransfer: { files: [pngFile("중정.png")] },
    });
    expect((await screen.findByTestId("shot-reverse-preview")).textContent).toContain("중정.png");
    rerender(<StudioShotReverseCameraDropper h={{ ...h, cameraFrameLocked: true }} busy={false} />);
    expect(screen.getByTestId("shot-reverse-apply-btn").hasAttribute("disabled")).toBe(true);
    rerender(<StudioShotReverseCameraDropper h={h} busy={false} />);
    scene.current = { customModels: [] };
    fireEvent.click(screen.getByTestId("shot-reverse-apply-btn"));
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it.each(["취소 후 재선택", "원고", "장면", "저장한 시점", "계정", "닫기"])("%s 이후 늦은 분석 결과를 버린다", async (reason) => {
    const { choose, submit, result } = mockArtwork();
    const delayed = Promise.withResolvers<typeof result>();
    submit.mockReturnValueOnce(delayed.promise);
    const h = createMockHost({ cutDocumentKey: "page-a", sharedStageSessionScopeKey: "scene-a" });
    const { rerender, unmount } = render(<StudioShotReverseCameraDropper h={h} busy={false} />);
    choose();
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const signal = submit.mock.calls[0]?.[0].signal;
    const { authGeneration } = useApp.getState();
    if (reason === "취소 후 재선택") {
      fireEvent.click(screen.getByTestId("shot-reverse-cancel-btn"));
      choose("다음 컷.png");
      await screen.findByTestId("shot-reverse-preview");
    } else if (reason === "닫기") unmount();
    else if (reason === "계정") act(() => useApp.setState({ authGeneration: authGeneration + 1 }));
    else {
      const patch = reason === "원고" ? { cutDocumentKey: "page-b" }
        : reason === "장면" ? { sharedStageSessionScopeKey: "scene-b" }
          : { sceneBaseDocument: { activeShotId: "other", camera: {} } };
      rerender(<StudioShotReverseCameraDropper h={{ ...h, ...patch }} busy={false} />);
    }
    await act(async () => { delayed.resolve(result); });
    if (reason === "계정") act(() => useApp.setState({ authGeneration }));
    expect(signal?.aborted).toBe(true);
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(screen.queryByTestId("shot-reverse-preview")?.textContent ?? "").not.toContain("복도.png");
    if (reason === "취소 후 재선택") expect(screen.getByTestId("shot-reverse-preview").textContent).toContain("다음 컷.png");
  });

  it("판독 근거가 없거나 장면 편집이 거부되면 성공으로 알리지 않는다", async () => {
    const { choose, submit, result } = mockArtwork();
    submit.mockResolvedValueOnce({ ...result, edgeDensity: 0 });
    const h = createMockHost({ updateCameraLens: vi.fn(() => false) });
    const onApplied = vi.fn();
    render(<StudioShotReverseCameraDropper h={h} busy={false} onApplied={onApplied} />);
    choose();
    await screen.findByRole("alert");
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    choose();
    fireEvent.click(await screen.findByTestId("shot-reverse-apply-btn"));
    expect(screen.getByTestId("shot-reverse-preview")).toBeTruthy();
    expect(h.updateCameraLens).toHaveBeenCalledTimes(1);
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("applies 5 directing presets to the 3D stage camera via updateCameraLens", () => {
    const updateCameraLens = vi.fn();
    const h = createMockHost({ updateCameraLens });

    render(<StudioShotReverseCameraDropper h={h} busy={false} />);

    // Open progressive disclosure
    const disclosure = screen.getByTestId("shot-reverse-dropper-disclosure");
    fireEvent.click(disclosure.querySelector("summary")!);

    fireEvent.click(screen.getByTestId("shot-reverse-preset-hero-low-angle"));
    expect(updateCameraLens).toHaveBeenCalledTimes(1);
    const updater = updateCameraLens.mock.calls[0]?.[0] as (prev: Record<string, unknown>) => Record<string, unknown>;
    const patched = updater({ fovDegrees: 42 });
    expect(patched.fovDegrees).toBeGreaterThan(45);
    expect(Array.isArray(patched.position)).toBe(true);
    expect(Array.isArray(patched.target)).toBe(true);
    expect(screen.getByTestId("shot-reverse-telemetry").textContent).toContain("78%");

    fireEvent.click(screen.getByTestId("shot-reverse-preset-telephoto-closeup"));
    expect(updateCameraLens).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("shot-reverse-summary-badge").textContent).toContain("mm");
  });

  it("mounts inside Stage 3 (shot) of StudioUnifiedStageInspector without breaking existing controls", async () => {
    const updateCameraLens = vi.fn();
    const h = createMockHost({ updateCameraLens });
    render(<StudioUnifiedStageInspector h={h} activeStage="shot" onSelectStage={vi.fn()} />);

    expect(await screen.findByTestId("shot-reverse-dropper-disclosure")).toBeTruthy();
    fireEvent.click(screen.getByTestId("shot-reverse-preset-high-angle-isolation"));
    expect(updateCameraLens).toHaveBeenCalled();
  });
});

describe("간편 구도에서 원고에 카메라 맞추기", () => {
  const enter = () => {
    fireEvent.click(screen.getByRole("button", { name: "3. 구도 잡기" }));
    const entry = screen.getByTestId("stage-artwork-camera");
    const button = entry.querySelector("summary");
    if (!button) throw new Error("원고 구도 열기를 찾을 수 없습니다.");
    expect(screen.queryByTestId("shot-reverse-upload-btn")).toBeNull();
    fireEvent.click(button);
    return button;
  };

  it("정밀 도구를 열지 않고 참고 파일을 확인한 뒤 한 번만 적용하고 접는다", async () => {
    const h = createHost({ updateCameraLens: vi.fn(() => true), primitives: [{ id: "room" }] });
    const open = vi.fn();
    render(<StudioBg3dSceneAssistantWorkspace viewport={<canvas />} h={h} onOpenProfessional={open} />);
    const button = enter();
    const input = await screen.findByLabelText("참고 컷 이미지");
    expect(screen.queryByTestId("shot-reverse-telemetry")).toBeNull();
    expect(screen.queryByRole("group", { name: "연출 구도 프리셋" })).toBeNull();
    const { revoke } = mockArtwork();
    fireEvent.change(input, { target: { files: [pngFile()] } });
    const apply = await screen.findByTestId("shot-reverse-apply-btn");
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledOnce();
    fireEvent.click(apply);
    expect(h.updateCameraLens).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByTestId("shot-reverse-preview")).toBeNull();
    expect(button.closest("details")?.open).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it("구도를 고정한 채로 판독을 시작하지 않고 해제 방법을 알린다", async () => {
    const h = createHost({ updateCameraLens: vi.fn(() => true), primitives: [{ id: "room" }], cameraFrameLocked: true });
    render(<StudioBg3dSceneAssistantWorkspace viewport={<canvas />} h={h} onOpenProfessional={vi.fn()} />);
    const button = enter();
    const upload = await screen.findByTestId("shot-reverse-upload-btn");
    expect(upload.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/구도를 바꾸려면 카메라 잠금을/)).toBeDefined();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(button.closest("details")?.open).toBe(false);
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("미리보기에서 첫 Escape는 분석만 닫고 두 번째 Escape에서 도구를 접는다", async () => {
    const h = createHost({ updateCameraLens: vi.fn(() => true), primitives: [{ id: "room" }] });
    render(<StudioBg3dSceneAssistantWorkspace viewport={<canvas />} h={h} onOpenProfessional={vi.fn()} />);
    const button = enter();
    const input = await screen.findByLabelText("참고 컷 이미지");
    mockArtwork();
    fireEvent.change(input, { target: { files: [pngFile()] } });
    const apply = await screen.findByTestId("shot-reverse-apply-btn");
    fireEvent.keyDown(apply, { key: "Escape" });
    expect(screen.queryByTestId("shot-reverse-apply-btn")).toBeNull();
    expect(button.closest("details")?.open).toBe(true);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(button.closest("details")?.open).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("선택한 원고만 읽고 레이어가 바뀌면 촬영 전 미리보기를 폐기한다", async () => {
    const source: StudioArtworkSelection = {
      ownerId: useApp.getState().userId, documentKey: "work", pageId: "page", locked: false, groups: [],
      elements: [{ type: "draw", id: "sketch", stroke: "#222", strokeWidth: 1, points: [0, 0, 1, 1] }],
      ids: ["sketch"], hidden: new Set(), pixels: null, pixelOwner: () => "sketch", captureValidity: () => () => true,
      rasterContext: () => { throw new Error("전체 원고를 읽을 수 없습니다."); },
    };
    const h = createHost({ updateCameraLens: vi.fn(() => true), primitives: [{ id: "room" }] });
    const open = vi.fn();
    const view = (selection: StudioArtworkSelection) => (
      <StudioArtworkSelectionContext.Provider value={selection}>
        <StudioBg3dSceneAssistantWorkspace viewport={<canvas />} h={h} onOpenProfessional={open} />
      </StudioArtworkSelectionContext.Provider>
    );
    const { rerender } = render(view(source));
    enter();
    const choose = await screen.findByRole("button", { name: "원고에서 선택한 그림 사용" });
    const { create, submit } = mockArtwork();
    vi.mocked(renderStudioArtworkProp).mockResolvedValueOnce({
      ok: true, dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABA",
    });
    fireEvent.click(choose);
    expect((await screen.findByTestId("shot-reverse-preview")).textContent).toContain("원고 선택 영역");
    expect(submit).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
    rerender(view({ ...source, ids: ["other"] }));
    expect(screen.queryByTestId("shot-reverse-apply-btn")).toBeNull();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
