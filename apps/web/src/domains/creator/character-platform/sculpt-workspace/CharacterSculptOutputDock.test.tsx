// @vitest-environment jsdom

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { Bone, Group, Object3D, PerspectiveCamera } from "three";
import { VRM, VRMHumanoid, VRMLookAt } from "@pixiv/three-vrm";
import { characterFramedExportSize, DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-sculpt-framing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmGripSettlement } from "../../vrm/studio-vrm-grip-settlement";
import { DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";
import { CHARACTER_SLOT_KINDS } from "./character-sculpt-contract";
import { CharacterShaperOutputDock } from "./CharacterSculptOutputDock";
import { CharacterShaperSessionSettingsProvider } from "./CharacterSculptSessionSettingsProvider";
import { useCharacterShaperOutputSettings } from "./character-sculpt-session-settings";
import { createCharacterExportPreflight } from "../export/character-export-preflight";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { createCharacterCompatibilityReport } from "../compatibility/character-compatibility-report";
import { CharacterShaperViewportHud } from "./CharacterSculptViewportHud";
import { CharacterShaperOrbitControls } from "./CharacterSculptOrbitControls";
import { CharacterShaperCameraControls, CharacterShaperGazeSelect } from "./CharacterSculptCameraControls";
import { StudioCharacterShaperDialog } from "./StudioCharacterSculptDialog";

import type {
  CharacterHostSnapshot,
  CharacterRecipe,
  CharacterSlotAvailability,
} from "./character-sculpt-contract";
import type { CharacterShaperBinding, CharacterShaperDrawerMode } from "./character-sculpt-ui-contract";
import type { CharacterOutputFraming } from "./character-sculpt-framing";
import type { CharacterProjectFileControl } from "./use-character-project-file";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const exportCharacterSemanticPsd = vi.hoisted(() => vi.fn());
const captureStudioVrmRgbaCooperatively = vi.hoisted(() => vi.fn(async () => new Uint8ClampedArray(4)));
const encodeStudioVrmCapturePngBlob = vi.hoisted(() => vi.fn(async () => new Blob(["png"])));
const gazeViewport = vi.hoisted(() => ({ state: null as unknown }));

vi.mock("@react-three/fiber", () => ({ useThree: () => gazeViewport.state }));
vi.mock("../../vrm/StudioVrmPoserViewport", () => ({ StudioVrmPoserViewport: () => null }));
vi.mock("@react-three/drei/core/OrbitControls.js", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return { OrbitControls: forwardRef(function TestOrbit(_props, ref) {
    useImperativeHandle(ref, () => ({ mouseButtons: {} })); return null;
  }) };
});

vi.mock("./character-sculpt-semantic-psd", () => ({
  exportCharacterSemanticPsd,
  boundCharacterSemanticCaptureSize: (width: number, height: number) => ({ width, height }),
}));

vi.mock("../../vrm/studio-vrm-raster-capture", () => ({
  captureStudioVrmRgbaCooperatively,
  encodeStudioVrmCapturePngBlob,
}));

vi.mock("../../vrm/studio-vrm-poser-helpers", () => ({
  roundExportSize: () => ({ width: 512, height: 640 }),
}));

function makeRecipe(): CharacterRecipe {
  const slots = Object.fromEntries(
    CHARACTER_SLOT_KINDS.map((slot) => [slot, slot === "accessory" ? [] : null]),
  ) as unknown as CharacterRecipe["slots"];
  return {
    version: 1,
    slots,
    colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
    handSide: "both",
  };
}

const DEFAULT_HOST_SNAPSHOT = {
  forgeFace: { ...DEFAULT_AVATAR_FORGE_STATE.face },
  semanticMorphs: {},
  hairStyle: "none",
  hairBangStyle: "full",
  hairReplaceOriginal: false,
  hairBaseColor: "#2b2320",
  hairTipColor: "#4a3b33",
  proportionPresetId: null,
  bodyPresetId: "balanced",
  wardrobe: {},
  propIds: [],
  activePoseId: null,
  activeExpressionId: null,
  expressionWeights: {},
  customColors: {},
  irisColor: null,
  handSide: "both",
  lastHandPoseType: null,
} satisfies CharacterHostSnapshot;

function makeBinding(overrides: Partial<CharacterShaperBinding> = {}): CharacterShaperBinding {
  return {
    catalog: { version: 1, slots: [], entries: [] },
    profile: EMPTY_CHARACTER_CAPABILITY_PROFILE,
    snapshot: DEFAULT_HOST_SNAPSHOT,
    recipe: makeRecipe(),
    baselineRecipe: makeRecipe(),
    history: { canUndo: false, canRedo: false, recentLabels: [], length: 0 },
    busyReason: null,
    handSide: "both",
    compareActive: false,
    evaluate: vi.fn((): CharacterSlotAvailability => ({ status: "available", reason: null, missing: [] })),
    plan: vi.fn(),
    commitPreset: vi.fn(),
    commit: vi.fn(),
    clear: vi.fn(() => null),
    remove: vi.fn(() => null),
    setHandSide: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    setCompareActive: vi.fn(),
    resetToBaseline: vi.fn(),
    commitFaceParams: vi.fn(),
    commitSemanticMorphs: vi.fn(),
    commitHairParams: vi.fn(),
    commitColor: vi.fn(),
    ...overrides,
  };
}

function makeHost(overrides: Record<string, unknown> = {}): StudioVrmPoserHost {
  const operation = { current: null as string | null };
  return poserTestHost({
    captureOperationRef: operation,
    acquireVrmCaptureOperation: vi.fn((kind: string) => {
      if (operation.current !== null) return false;
      operation.current = kind;
      return true;
    }),
    releaseVrmCaptureOperation: vi.fn(() => { operation.current = null; }),
    setIsCapturing: vi.fn(),
    texturePaintMutationBlockedRef: { current: false }, wardrobeMutationBlockedRef: { current: false },
    status: "ready", vrm: { scene: {} }, isCapturing: false,
    libraryEntries: [{ id: "sample", name: "샘플 캐릭터" }], activeModelId: "sample",
    transparentBackground: true, setTransparentBackground: vi.fn(),
    insertBackgroundColor: "#ffffff", setInsertBackgroundColor: vi.fn(),
    handleInsert: vi.fn(),
    acquireVrmCaptureHelperLease: vi.fn(() => vi.fn()),
    texturePaintDisabledReason: "",
    captureRef: { current: { gl: { domElement: document.createElement("canvas") }, scene: {}, camera: {} } },
    ...overrides,
  });
}

function renderDock(
  options: {
    h?: StudioVrmPoserHost;
    binding?: CharacterShaperBinding;
    drawer?: CharacterShaperDrawerMode;
    compact?: boolean;
    paintActive?: boolean;
    framing?: CharacterOutputFraming;
  } = {},
) {
  const h = options.h ?? makeHost();
  const binding = options.binding ?? makeBinding();
  const onOpenDrawer = vi.fn();
  const onTogglePaint = vi.fn();
  const view = render(
    <CharacterShaperOutputDock
      h={h}
      binding={binding}
      drawer={options.drawer ?? null}
      onOpenDrawer={onOpenDrawer}
      paintActive={options.paintActive ?? false}
      onTogglePaint={onTogglePaint}
      compact={options.compact ?? false}
      framing={options.framing}
    />,
  );
  return { ...view, h, binding, onOpenDrawer, onTogglePaint };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:x") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  exportCharacterSemanticPsd.mockResolvedValue({
    blob: new Blob(["psd"]),
    receipt: {
      width: 512,
      height: 640,
      layerNames: ["피부", "얼굴", "눈", "헤어", "상의", "하의", "신발", "음영", "하이라이트", "주선"],
      skipped: [{ pass: "surface-paint", reason: "표면 드로잉 텍스처가 없습니다." }],
      byteLength: 1024,
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function gazeVrm() {
  const scene = new Group();
  const add = (parent: Group | Bone, x: number, y: number) => {
    const node = new Bone(); node.position.set(x, y, 0); parent.add(node); return { node };
  };
  const hips = add(scene, 0, 1); const spine = add(hips.node, 0, 0.3); const head = add(spine.node, 0, 0.4);
  const leftUpperArm = add(spine.node, 0.2, 0.2); const leftLowerArm = add(leftUpperArm.node, 0.35, 0); const leftHand = add(leftLowerArm.node, 0.3, 0);
  const rightUpperArm = add(spine.node, -0.2, 0.2); const rightLowerArm = add(rightUpperArm.node, -0.35, 0); const rightHand = add(rightLowerArm.node, -0.3, 0);
  const leftUpperLeg = add(hips.node, 0.1, 0); const leftLowerLeg = add(leftUpperLeg.node, 0, -0.45); const leftFoot = add(leftLowerLeg.node, 0, -0.45);
  const rightUpperLeg = add(hips.node, -0.1, 0); const rightLowerLeg = add(rightUpperLeg.node, 0, -0.45); const rightFoot = add(rightLowerLeg.node, 0, -0.45);
  scene.updateMatrixWorld(true);
  const humanoid = new VRMHumanoid({ hips, spine, head, leftUpperArm, leftLowerArm, leftHand,
    rightUpperArm, rightLowerArm, rightHand, leftUpperLeg, leftLowerLeg, leftFoot, rightUpperLeg, rightLowerLeg, rightFoot });
  scene.add(humanoid.normalizedHumanBonesRoot);
  const lookAt = new VRMLookAt(humanoid, { applyYawPitch: vi.fn(), lookAt: vi.fn() });
  lookAt.target = new Object3D(); lookAt.autoUpdate = false; lookAt.yaw = 12; lookAt.pitch = -8;
  return new VRM({ scene, humanoid, lookAt, meta: { metaVersion: "1", name: "시선 검증", authors: ["fixture"], licenseUrl: "https://example.test/license" } });
}

describe("실제 VRMLookAt과 파일 캡처 권위", () => {
  it.each(["no-look-at", "capture", "repeat", "normal"] as const)("실제 Dialog의 %s F10은 provider 하나만 제어하며 가짜 성공 안내를 만들지 않는다", (condition) => {
    const vrm = gazeVrm(); const lookAt = condition === "no-look-at" ? undefined : vrm.lookAt;
    const camera = new PerspectiveCamera(); camera.position.set(2, 2, 4); camera.updateMatrixWorld(true);
    const capturing = condition === "capture";
    const h = makeHost({ vrm: { scene: vrm.scene, lookAt }, isCapturing: capturing,
      dialogRef: { current: null }, closeButtonRef: { current: null }, onClose: vi.fn() });
    gazeViewport.state = { camera, events: {}, gl: h.captureRef.current.gl, invalidate: vi.fn() };
    render(<CharacterShaperSessionSettingsProvider gazeAvailable={Boolean(lookAt)} locked={capturing}>
      <StudioCharacterShaperDialog h={h} binding={makeBinding()} />
      <CharacterShaperOrbitControls lookAt={lookAt} captureFrozen={capturing} />
    </CharacterShaperSessionSettingsProvider>);
    const before = lookAt ? { target: lookAt.target, autoUpdate: lookAt.autoUpdate, yaw: lookAt.yaw, pitch: lookAt.pitch } : null;
    fireEvent.keyDown(window, { key: "F10", repeat: condition === "repeat" });
    if (lookAt && condition === "normal") {
      expect(lookAt.target).toBeUndefined(); expect(lookAt.autoUpdate).toBe(false); expect(lookAt.yaw).toBe(0);
    } else if (lookAt) {
      expect({ target: lookAt.target, autoUpdate: lookAt.autoUpdate, yaw: lookAt.yaw, pitch: lookAt.pitch }).toEqual(before);
    }
    expect(screen.queryByText(/^F10 · 시선 카메라 고정/u)).toBeNull();
  });

  it.each(["cam", "fix"] as const)("%s 시선은 PNG·PSD 캡처 중 동결되고 웹캠·모델 해제 때만 이전 소유자에게 반환된다", async (mode) => {
    const vrm = gazeVrm(); const lookAt = vrm.lookAt;
    if (!lookAt) throw new Error("시선 fixture 없음");
    const previousTarget = lookAt.target;
    const camera = new PerspectiveCamera(); camera.position.set(2, 2, 4); camera.updateMatrixWorld(true);
    const base = makeHost({ vrm, captureRef: { current: { gl: { domElement: document.createElement("canvas") }, scene: vrm.scene, camera } } });
    gazeViewport.state = { camera, events: {}, gl: base.captureRef.current.gl, invalidate: vi.fn() };
    function App() {
      const [capturing, setCapturing] = useState(false);
      const h = { ...base, isCapturing: capturing, setIsCapturing: setCapturing };
      return <CharacterShaperSessionSettingsProvider gazeAvailable locked={capturing}>
        <CharacterShaperGazeSelect h={h} />
        <CharacterShaperOrbitControls lookAt={lookAt} captureFrozen={capturing} />
        <CharacterShaperOutputDock h={h} binding={makeBinding()} compact={false} drawer={null} onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} />
      </CharacterShaperSessionSettingsProvider>;
    }
    const view = render(<App />);
    fireEvent.change(screen.getByLabelText("시선 추적 모드"), { target: { value: mode } });
    const direction = { yaw: lookAt.yaw, pitch: lookAt.pitch };
    expect(direction).not.toEqual({ yaw: 12, pitch: -8 });
    const inspectCapture = () => {
      expect(lookAt.autoUpdate).toBe(false);
      expect({ yaw: lookAt.yaw, pitch: lookAt.pitch }).toEqual(direction);
      camera.position.x += 2; camera.updateMatrixWorld(true);
      vrm.update(0);
      expect({ yaw: lookAt.yaw, pitch: lookAt.pitch }).toEqual(direction);
    };
    captureStudioVrmRgbaCooperatively.mockImplementationOnce(async () => { inspectCapture(); return new Uint8ClampedArray(4); });
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(await screen.findByText(/PNG를 저장했어요/u)).toBeTruthy();
    // 저장 안내와 시선 lease의 effect는 서로 다른 React 커밋에서 반영될 수 있다.
    await waitFor(() => {
      expect(lookAt.autoUpdate).toBe(mode === "cam");
      expect(lookAt.target).toBe(mode === "cam" ? camera : undefined);
    });
    const afterPng = { yaw: lookAt.yaw, pitch: lookAt.pitch };
    exportCharacterSemanticPsd.mockImplementationOnce(async () => {
      expect(lookAt.autoUpdate).toBe(false);
      vrm.update(0);
      expect({ yaw: lookAt.yaw, pitch: lookAt.pitch }).toEqual(afterPng);
      return { blob: new Blob(["psd"]), receipt: { layerNames: ["Beauty"], skipped: [] } };
    });
    fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));
    expect(await screen.findByText(/PSD 레이어 1개 저장/u)).toBeTruthy();
    await waitFor(() => {
      expect(lookAt.autoUpdate).toBe(mode === "cam");
      expect(lookAt.target).toBe(mode === "cam" ? camera : undefined);
    });
    view.unmount();
    expect(lookAt.target).toBe(previousTarget); expect(lookAt.autoUpdate).toBe(false);
    expect({ yaw: lookAt.yaw, pitch: lookAt.pitch }).toEqual({ yaw: 12, pitch: -8 });
  });
});

describe("CharacterShaperOutputDock", () => {
  it("opens each drawer mode and marks the open one", () => {
    const { onOpenDrawer } = renderDock({ drawer: "photo" });

    expect(screen.getByRole("button", { name: "사진 포즈" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "웹캠" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "참고 이미지 AI 추천" }));
    expect(onOpenDrawer).toHaveBeenCalledWith("reference");
  });

  it("toggles 표면 드로잉 and reports the runtime's reason when it cannot run", () => {
    const { onTogglePaint } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "표면 드로잉" }));
    expect(onTogglePaint).toHaveBeenCalledTimes(1);

    cleanup();
    renderDock({ h: makeHost({ texturePaintDisabledReason: "이 모델에는 칠할 수 있는 표면이 없습니다." }) });
    const blocked = screen.getByRole("button", { name: "표면 드로잉" }) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    expect(blocked.title).toBe("이 모델에는 칠할 수 있는 표면이 없습니다.");
  });

  it("adds the character to the canvas through the host", () => {
    const { h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "캔버스에 추가" }));
    expect(h.handleInsert).toHaveBeenCalledTimes(1);
  });

  it("미리보기 안내는 아래 카드의 포인터 입력을 통과시킨다", () => {
    renderDock({ binding: makeBinding({ previewEntryId: "hair:ponytail" }) });
    const notice = screen.getByText(/후보 미리보기 중/u);
    expect(notice.closest(".pointer-events-none")).not.toBeNull();
  });

  it("원고에서 캔버스에 추가할 때 배경 전달함을 쓰거나 저장 전에 이동하지 않는다", () => {
    const original = window.location.href;
    const place = vi.fn();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    vi.useFakeTimers();
    try {
      window.history.replaceState(null, "", "/studio/character?id=work-1");
      const { h } = renderDock({ h: makeHost({ handlePlaceInBackground: place }) });
      fireEvent.click(screen.getByRole("button", { name: "캔버스에 추가" }));
      act(() => { vi.advanceTimersByTime(300); });
      expect(h.handleInsert).toHaveBeenCalledTimes(1);
      expect(place).not.toHaveBeenCalled();
      expect(setItem).not.toHaveBeenCalledWith("toonstudio:character-handoff:v1", expect.anything());
      expect(screen.queryByText(/캔버스 전달함에 저장/u)).toBeNull();
      expect(screen.queryByRole("link", { name: "2D 원고로 이동" })).toBeNull();
      expect(window.location.search).toBe("?id=work-1");
    } finally {
      vi.useRealTimers();
      window.history.replaceState(null, "", original);
    }
  });

  it.each([false, true])("소품 준비부터 원고 삽입까지 배경 변경과 중복 삽입을 막는다 (캡처 중 %s)", (isCapturing) => {
    const insertPreparationMessage = isCapturing ? null : "소품을 준비하고 있어요…";
    const { h } = renderDock({ h: makeHost({ isCapturing, insertPreparationMessage, transparentBackground: false }) });
    if (insertPreparationMessage) expect(screen.getByRole("status").textContent).toBe(insertPreparationMessage);
    const insert = screen.getByRole("button", { name: "캔버스에 추가" });
    const toggle = screen.getByRole("switch", { name: /투명 배경/u });
    for (const control of [insert, toggle, screen.getByLabelText("삽입 배경색")]) expect(control.hasAttribute("disabled")).toBe(true);
    fireEvent.click(toggle);
    expect(h.setTransparentBackground).not.toHaveBeenCalled();
    fireEvent.click(insert);
    expect(h.handleInsert).not.toHaveBeenCalled();
  });

  it("switches the transparent background and reveals the background color", () => {
    const { h } = renderDock();
    expect(screen.queryByLabelText("삽입 배경색")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: /투명 배경/u }));
    expect(h.setTransparentBackground).toHaveBeenCalledWith(false);

    cleanup();
    const opaque = renderDock({ h: makeHost({ transparentBackground: false }) });
    const color = screen.getByLabelText("삽입 배경색");
    fireEvent.change(color, { target: { value: "#112233" } });
    expect(opaque.h.setInsertBackgroundColor).toHaveBeenCalledWith("#112233");
  });

  it("saves a PNG from the live capture state", async () => {
    const { h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));

    expect(await screen.findByText(/PNG를 저장했어요/u)).toBeTruthy();
    expect(captureStudioVrmRgbaCooperatively).toHaveBeenCalledTimes(1);
    expect(h.acquireVrmCaptureHelperLease).toHaveBeenCalledWith({ subjectOnly: true });
    expect(vi.mocked(h.acquireVrmCaptureHelperLease).mock.results[0]?.value).toHaveBeenCalledTimes(1);
    expect(encodeStudioVrmCapturePngBlob).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), {
      width: 1638,
      height: 2048,
    }, { signal: expect.any(AbortSignal) });
  });

  it("정확한 PNG 픽셀을 그대로 캡처하고 PSD 한도를 넘으면 캡처를 시작하지 않는다", async () => {
    const camera = new PerspectiveCamera(40, 2, 0.1, 100);
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 600;
    const h = makeHost({ captureRef: { current: { gl: { domElement: canvas }, scene: {}, camera } } });
    const pixels = { width: 2301, height: 901 };
    const before = camera.projectionMatrix.clone();
    renderDock({ h, framing: { ...DEFAULT_CHARACTER_OUTPUT_FRAMING, pixels } });

    fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));
    expect(screen.getByRole("status").textContent).toContain("2048");
    expect(exportCharacterSemanticPsd).not.toHaveBeenCalled();
    expect(h.acquireVrmCaptureHelperLease).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    await screen.findByText(/PNG를 저장했어요/u);
    expect(captureStudioVrmRgbaCooperatively).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.any(PerspectiveCamera), pixels, expect.anything(), expect.anything(),
    );
    expect(encodeStudioVrmCapturePngBlob).toHaveBeenCalledWith(
      expect.any(Uint8ClampedArray), pixels, { signal: expect.any(AbortSignal) },
    );
    expect(camera.projectionMatrix.equals(before)).toBe(true);
  });

  it("exports the semantic PSD and reports the receipt with the skipped passes", async () => {
    const { h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));

    expect(screen.getByRole("status").textContent).toContain("레이어를 나누는 중");
    expect(await screen.findByText(/PSD 레이어 10개 저장/u)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("표면 드로잉 텍스처가 없습니다.");

    const input = exportCharacterSemanticPsd.mock.calls[0]?.[0] as {
      readonly vrm: unknown;
      readonly width: number;
      readonly height: number;
    };
    expect(input.vrm).toBe(h.vrm);
    expect(h.acquireVrmCaptureHelperLease).toHaveBeenCalledWith({ subjectOnly: true });
    expect(vi.mocked(h.acquireVrmCaptureHelperLease).mock.results[0]?.value).toHaveBeenCalledTimes(1);
    expect(input.width).toBe(1638);
    expect(input.height).toBe(2048);
  });

  it("restores viewport helpers when PNG capture fails", async () => {
    captureStudioVrmRgbaCooperatively.mockImplementationOnce(() => { throw new Error("readback failed"); });
    const { h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(await screen.findByText("PNG를 저장하지 못했어요.")).toBeTruthy();
    expect(vi.mocked(h.acquireVrmCaptureHelperLease).mock.results[0]?.value).toHaveBeenCalledTimes(1);
  });

  it("restores helpers before PSD worker assembly while retaining export authority", async () => {
    let finish!: () => void;
    exportCharacterSemanticPsd.mockImplementationOnce((input: { onCaptured: () => void }) => {
      input.onCaptured();
      return new Promise((resolve) => {
        finish = () => resolve({ blob: new Blob(["psd"]), receipt: { layerNames: ["피부"], skipped: [] } });
      });
    });
    const { h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));
    expect(await screen.findByText("PSD 파일 만드는 중")).toBeTruthy();
    expect(h.captureOperationRef.current).toBe("export");
    const release = vi.mocked(h.acquireVrmCaptureHelperLease).mock.results[0]?.value;
    expect(release).toHaveBeenCalledOnce();
    await act(async () => { finish(); });
    expect(h.captureOperationRef.current).toBeNull();
    expect(release).toHaveBeenCalledOnce();
    expect(await screen.findByText(/PSD 레이어 1개 저장/u)).toBeTruthy();
  });

  it("says so when the scene is not ready instead of exporting", () => {
    renderDock({ h: makeHost({ captureRef: { current: { gl: null, scene: null, camera: null } } }) });
    fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));
    expect(exportCharacterSemanticPsd).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("캡처할 3D 장면이 아직 준비되지 않았어요.");
  });

  it("reports a failed export instead of staying silent", async () => {
    exportCharacterSemanticPsd.mockRejectedValueOnce(new Error("레이어 캡처 크기가 올바르지 않아요."));
    renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));
    expect(await screen.findByText(/PSD를 내보내지 못했어요/u)).toBeTruthy();
  });


  it("owns the host capture lock, blocks editing, and releases it after export", async () => {
    let finish!: (value: Blob) => void;
    encodeStudioVrmCapturePngBlob.mockImplementationOnce(() => new Promise<Blob>((resolve) => { finish = resolve; }));
    const { h, onTogglePaint } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(h.captureOperationRef.current).toBe("export");
    expect(h.setIsCapturing).toHaveBeenCalledWith(true);
    expect(h.texturePaintMutationBlockedRef.current).toBe(true);
    expect(h.wardrobeMutationBlockedRef.current).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "표면 드로잉" }));
    expect(onTogglePaint).not.toHaveBeenCalled();
    await waitFor(() => expect(encodeStudioVrmCapturePngBlob).toHaveBeenCalledTimes(1));
    await act(async () => { finish(new Blob(["png"])); });
    expect(h.captureOperationRef.current).toBeNull();
    expect(h.setIsCapturing).toHaveBeenLastCalledWith(false);
    expect(h.texturePaintMutationBlockedRef.current).toBe(false);
  });

  it("머그 파지가 끝나기 전에 누른 PNG 저장은 보정된 프레임만 내려받는다", async () => {
    const { h } = renderDock();
    if (!h.vrm) throw new Error("VRM 대역 누락");
    const grip = createStudioVrmGripSettlement(h.vrm, vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(h.captureOperationRef.current).toBe("export");
    expect(h.setIsCapturing).not.toHaveBeenCalledWith(true);
    expect(captureStudioVrmRgbaCooperatively).not.toHaveBeenCalled();
    await act(async () => { grip.ready(true); });
    expect(await screen.findByText(/PNG를 저장했어요/u)).toBeTruthy();
    expect(captureStudioVrmRgbaCooperatively).toHaveBeenCalledTimes(1);
    grip.dispose();
  });

  it("supports a 4K PNG without altering viewport framing", async () => {
    renderDock();
    fireEvent.change(screen.getByRole("combobox", { name: "파일 내보내기 해상도" }), { target: { value: "4096" } });
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(await screen.findByText(/3277×4096/u)).toBeTruthy();
    expect(captureStudioVrmRgbaCooperatively).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(),
      { width: 3277, height: 4096 }, { alpha: 0 }, { signal: expect.any(AbortSignal), screenOutlineScale: 1, assertCurrent: expect.any(Function), onProgress: expect.any(Function) });
  });

  it("cancels during pixel capture before encoding and only releases authority after capture settles", async () => {
    let finish!: (pixels: Uint8ClampedArray<ArrayBuffer>) => void;
    captureStudioVrmRgbaCooperatively.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    await waitFor(() => expect(captureStudioVrmRgbaCooperatively).toHaveBeenCalledOnce());
    const cancel = screen.getByRole("button", { name: "내보내기 취소" });
    expect(cancel.closest(".pointer-events-none")).toBeNull();
    fireEvent.click(cancel);
    expect(h.captureOperationRef.current).toBe("export");
    await act(async () => { finish(new Uint8ClampedArray(4)); });
    expect(encodeStudioVrmCapturePngBlob).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(h.captureOperationRef.current).toBeNull();
    expect(vi.mocked(h.acquireVrmCaptureHelperLease).mock.results[0]?.value).toHaveBeenCalledOnce();
    expect(await screen.findByText("내보내기를 취소했어요.")).toBeTruthy();
  });

  it("cancels an encoding export without downloading or leaving a capture lock", async () => {
    let finish!: (value: Blob) => void;
    encodeStudioVrmCapturePngBlob.mockImplementationOnce(() => new Promise<Blob>((resolve) => { finish = resolve; }));
    const { h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    await waitFor(() => expect(encodeStudioVrmCapturePngBlob).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "내보내기 취소" }));
    expect(h.captureOperationRef.current).toBe("export");
    await act(async () => { finish(new Blob(["png"])); });
    expect(h.captureOperationRef.current).toBeNull();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(await screen.findByText("내보내기를 취소했어요.")).toBeTruthy();
  });

  it("does not download a pending export after the workshop unmounts", async () => {
    let finish!: (value: Blob) => void;
    encodeStudioVrmCapturePngBlob.mockImplementationOnce(() => new Promise<Blob>((resolve) => { finish = resolve; }));
    const { unmount, h } = renderDock();
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    await waitFor(() => expect(encodeStudioVrmCapturePngBlob).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => { finish(new Blob(["png"])); });
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(h.captureOperationRef.current).toBeNull();
  });

  it("releases the lock and allows retry when capture helper acquisition fails", async () => {
    const h = makeHost({ acquireVrmCaptureHelperLease: vi.fn(() => { throw new Error("helper failed"); }) });
    renderDock({ h });
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(await screen.findByText("PNG를 저장하지 못했어요.")).toBeTruthy();
    expect(h.captureOperationRef.current).toBeNull();
    expect((screen.getByRole("button", { name: "PNG 저장" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("works after StrictMode remounts its effects", async () => {
    render(<StrictMode><CharacterShaperOutputDock h={makeHost()} binding={makeBinding()} drawer={null}
      onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact={false} /></StrictMode>);
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(await screen.findByText(/PNG를 저장했어요/u)).toBeTruthy();
  });

  it("collapses to icon buttons with an overflow sheet on mobile", () => {
    renderDock({ compact: true });

    expect(screen.queryByRole("button", { name: "PNG 저장" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "내보내기 더 보기" }));

    const sheet = screen.getByRole("group", { name: "내보내기" });
    expect(sheet).toBeTruthy();
    expect(screen.getByRole("button", { name: "PNG 저장" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PSD 내보내기" })).toBeTruthy();
  });
});


it("참조 작업면의 출력 설정은 팝오버로 열리고 Escape로 닫으며 포커스를 복원한다", () => {
  render(<CharacterShaperOutputDock h={makeHost()} binding={makeBinding()} drawer={null}
    onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact={false} collapsedSettings />);
  const trigger = screen.getByRole("button", { name: "출력 설정" });
  expect(document.querySelector("[data-character-export-sheet]")).toBeNull();
  fireEvent.click(trigger);
  const panel = screen.getByRole("group", { name: "내보내기" });
  expect(panel.id).toBe(trigger.getAttribute("aria-controls"));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect((screen.getByTestId("shaper-dock-psd-hair-split") as HTMLInputElement).checked).toBe(true);
  expect(screen.queryByTestId("shaper-dock-psd-outline-alpha")).toBeNull();
  expect(screen.getByRole("checkbox", { name: "머리카락 그룹 분리 (선 · 음영 · 밑색)" })).toBeTruthy();
  fireEvent.click(screen.getByTestId("shaper-dock-psd-hair-split"));
  expect((screen.getByTestId("shaper-dock-psd-hair-split") as HTMLInputElement).checked).toBe(false);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(document.querySelector("[data-character-export-sheet]")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it("작업실 밖의 HUD는 연결되지 않은 조작을 비활성화한다", () => {
  const h = makeHost();
  render(<><CharacterShaperCameraControls h={h} compact />
    <CharacterShaperViewportHud h={h} binding={makeBinding()} compact={false} /></>);
  const cameraStyle = screen.getByTestId("shaper-camera-style-select") as HTMLSelectElement;
  expect(cameraStyle.disabled).toBe(true);
  const eyeballTracking = screen.getByTestId("shaper-eyeball-tracking-select") as HTMLSelectElement;
  expect(eyeballTracking.disabled).toBe(true);
  expect(screen.getByText("이 모델에는 시선 따라보기(LookAt) 기능이 연결돼 있지 않아요.")).toBeTruthy();

  const keycaps = screen.getByTestId("shaper-hud-context-keycaps");
  expect(keycaps.textContent).toContain("RMB / Alt+LMB");
  expect(keycaps.textContent).toContain("턴테이블 회전");
});


it("공유 preflight 옵션을 바꾸면 실제 PSD 출력 인자도 동일한 옵션을 사용한다", async () => {
  const h = makeHost({ captureRef: { current: { gl: { domElement: document.createElement("canvas") }, scene: {}, camera: new PerspectiveCamera() } } });
  const binding = makeBinding({ profile: EMPTY_CHARACTER_CAPABILITY_PROFILE });
  function Preflight() {
    const { psdOptions, setPsdOptions, exportEdge, setExportEdge, framing, setFraming } = useCharacterShaperOutputSettings();
    const size = characterFramedExportSize(512, 640, exportEdge, framing.aspect);
    const preflight = createCharacterExportPreflight({ format: "psd", ...size, transparent: true,
      profile: binding.profile, compatibility: createCharacterCompatibilityReport(binding.profile), hasSurfacePaint: false, canonical: false,
      ...psdOptions });
    return <><button onClick={() => { setPsdOptions({ createHairLayer: false }); setExportEdge(1024); setFraming({ aspect: "portrait", guide: "none", safeArea: false }); }}>검수에서 출력 설정</button>
      <output data-testid="shared-preflight">{preflight.width}×{preflight.height}/{preflight.hairGroupLayers.length ? "hair" : "no-hair"}</output></>;
  }
  function SharedDock() {
    const { framing, setFraming } = useCharacterShaperOutputSettings();
    return <CharacterShaperOutputDock h={h} binding={binding} framing={framing} onFramingChange={setFraming}
      drawer={null} onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact={false} />;
  }
  render(<CharacterShaperSessionSettingsProvider><Preflight /><SharedDock /></CharacterShaperSessionSettingsProvider>);
  fireEvent.click(screen.getByRole("button", { name: "검수에서 출력 설정" }));
  expect(screen.getByTestId("shared-preflight").textContent).toBe("768×1024/no-hair");
  expect((screen.getByTestId("shaper-dock-psd-hair-split") as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "PSD 내보내기" }));
  await waitFor(() => expect(exportCharacterSemanticPsd).toHaveBeenCalled());
  expect(exportCharacterSemanticPsd.mock.calls[0]?.[0]).toMatchObject({ createHairLayer: false, width: 768, height: 1024 });
  expect(exportCharacterSemanticPsd.mock.calls[0]?.[0]).not.toHaveProperty("extractLuminanceOutline");
});


it("HUD 단축키 안내는 실제 세션 카메라 조작 방식과 함께 바뀐다", () => {
  const h = makeHost();
  render(<CharacterShaperSessionSettingsProvider><CharacterShaperCameraControls h={h} compact />
    <CharacterShaperViewportHud h={h} binding={makeBinding()} compact={false} /></CharacterShaperSessionSettingsProvider>);
  const keycaps = screen.getByTestId("shaper-hud-context-keycaps");
  expect(keycaps.textContent).toContain("LMB / RMB");
  fireEvent.change(screen.getByLabelText("카메라 조작 방식"), { target: { value: "blender" } });
  expect(keycaps.textContent).toContain("중간 버튼");
  expect(keycaps.textContent).toContain("뷰포트 회전 (Shift 이동)");
});
it("출력 설정 시트가 Escape·바깥 클릭으로 닫히면 열기 검토를 취소한다", () => {
  const cancelReview = vi.fn();
  const projectFile: CharacterProjectFileControl = {
    busy: false, busyReason: null, cancellable: false, saveDisabledReason: null, openDisabledReason: null,
    status: { tone: "info", text: { raw: "확인을 마쳤어요. 내용을 보고 「이 프로젝트 열기」를 눌러 주세요." }, details: [] },
    review: {
      fileName: "hero.toonchar.zip", displayName: "히어로", savedAt: "2026-12-01T00:00:00.000Z", fromBlender: false, modelName: "히어로",
      modelSize: "1.00 MB", modelEmbedded: true, licenseLine: "재배포 제한", licensePersonal: true,
      entries: [{ role: "model", ok: true }], issues: [], notes: [], thumbnailUrl: null,
    },
    save: vi.fn(), openFile: vi.fn(), confirmOpen: vi.fn(), cancelReview, cancelTask: vi.fn(), dismiss: vi.fn(),
  };
  render(<CharacterShaperOutputDock h={makeHost()} binding={makeBinding()} drawer={null} projectFile={projectFile}
    onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact={false} collapsedSettings />);
  const trigger = screen.getByRole("button", { name: "출력 설정" });
  fireEvent.click(trigger);
  expect(screen.getByRole("group", { name: "열 프로젝트" })).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(document.querySelector("[data-character-export-sheet]")).toBeNull();
  expect(cancelReview).toHaveBeenCalledTimes(1);
  // 검토가 남아 있어도 말풍선에 버튼 없는 「이 프로젝트 열기」 안내를 띄우지 않는다.
  expect(document.querySelector("[data-character-project-file-bubble]")).toBeNull();
  fireEvent.click(trigger);
  const sheet = screen.getByRole("dialog", { name: "출력 설정" });
  fireEvent.pointerDown(sheet);
  expect(cancelReview).toHaveBeenCalledTimes(1);
  fireEvent.click(sheet);
  expect(document.querySelector("[data-character-export-sheet]")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(cancelReview).toHaveBeenCalledTimes(2);
});

describe("3D 캐릭터에서 같은 원고의 배경에 배치", () => {
  it.each([false, true])("현재 장면을 원고 호스트에 한 번만 전달하고 라우트를 유지한다 (모바일 %s)", (compact) => {
    const place = vi.fn();
    const h = makeHost({ handlePlaceInBackground: place });
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const url = "/studio/character?id=work-1&page=page-4";
    function LocationObserver() {
      const { pathname, search } = useLocation();
      return <output data-testid="character-route">{pathname}{search}</output>;
    }
    render(
      <MemoryRouter initialEntries={[url]}>
        <LocationObserver />
        <CharacterShaperOutputDock h={h} binding={makeBinding()} drawer={null}
          onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact={compact} collapsedSettings />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "3D 배경에 배치" }));
    expect(place).toHaveBeenCalledTimes(1);
    expect(h.handleInsert).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalledWith("toonstudio:character-handoff:v1", expect.anything());
    expect(screen.getByTestId("character-route").textContent).toBe(url);
    expect(screen.queryByText(/배치했어요/u)).toBeNull();
  });

  it("상단에서 현재 인물을 기존 배경에 넘길 때 하단과 같은 장면 선택과 대기 상태를 쓴다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.startsWith("(min-width:"), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    try {
      let finish: (placed: boolean) => void = () => { throw new Error("배치 대기 없음"); };
      const place = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
      const h = makeHost({
        handlePlaceInBackground: place, onClose: vi.fn(), dialogRef: { current: null }, closeButtonRef: { current: null },
        stageDestinations: [{ id: "my-room", label: "내 방" }],
      });
      const binding = makeBinding();
      const screenFor = (compareActive: boolean, returningToStage = false) => (
        <CharacterShaperSessionSettingsProvider>
          <StudioCharacterShaperDialog h={{ ...h, returningToStage }} binding={{ ...binding, compareActive }} />
        </CharacterShaperSessionSettingsProvider>
      );
      const view = render(screenFor(false));
      const header = document.querySelector<HTMLElement>("[data-character-shaper-summary]");
      if (!header) throw new Error("작업실 상단이 없습니다.");
      expect(header.querySelector('a[href="/studio/bg3d"]')).toBeNull();
      const top = within(header).getByRole("button", { name: "장면에 배치" });
      expect(top.getAttribute("data-app-tooltip-preferred-side")).toBe("left");
      const bottom = screen.getByRole("button", { name: "3D 배경에 배치" });
      const picker = screen.getByText("캐릭터를 놓을 장면").closest("dialog");
      if (!picker) throw new Error("배치할 장면 선택창이 없습니다.");
      picker.showModal = () => { picker.open = true; };
      picker.close = () => { picker.open = false; fireEvent(picker, new Event("close")); };
      fireEvent.click(top);
      expect(picker.open).toBe(true);
      expect(document.activeElement).toBe(top);
      fireEvent.click(within(picker).getByRole("button", { name: "내 방" }));
      expect(picker.open).toBe(false);
      expect(top.getAttribute("aria-busy")).toBe("true");
      expect(bottom.hasAttribute("disabled")).toBe(true);
      fireEvent.click(bottom);
      expect(place).toHaveBeenCalledExactlyOnceWith("my-room");
      await act(async () => finish(true));
      expect(top.hasAttribute("disabled")).toBe(false);
      view.rerender(screenFor(true));
      expect(top.hasAttribute("disabled")).toBe(true);
      expect(bottom.hasAttribute("disabled")).toBe(true);
      view.rerender(screenFor(false, true));
      expect(within(header).queryByRole("button", { name: "장면에 배치" })).toBeNull();
      expect(screen.queryByRole("button", { name: "3D 배경에 배치" })).toBeNull();
      expect(h.handleInsert).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("장면 선택창에서 Esc·Tab은 브라우저가 처리하고 작업실 이력은 취소 후에만 조작한다", () => {
    const place = vi.fn();
    const binding = makeBinding();
    const h = makeHost({
      handlePlaceInBackground: place, onClose: vi.fn(), dialogRef: { current: null }, closeButtonRef: { current: null },
      stageDestinations: [{ id: "stage-train", label: "저녁 정류장" }],
    });
    render(<CharacterShaperSessionSettingsProvider>
      <StudioCharacterShaperDialog h={h} binding={binding} />
    </CharacterShaperSessionSettingsProvider>);
    const dialog = screen.getByText("캐릭터를 놓을 장면").closest("dialog");
    if (!dialog) throw new Error("장면 선택창이 없습니다.");
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; fireEvent(dialog, new Event("close")); };
    const launch = screen.getByRole("button", { name: "3D 배경에 배치" });
    fireEvent.click(launch);
    expect(dialog.open).toBe(true);
    const cancel = within(dialog).getByRole("button", { name: "취소" });
    expect(fireEvent.keyDown(cancel, { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(cancel, { key: "Escape" })).toBe(true);
    fireEvent.keyDown(cancel, { key: "z", ctrlKey: true });
    fireEvent.keyDown(cancel, { key: "Z", shiftKey: true, metaKey: true });
    expect(h.onClose).not.toHaveBeenCalled();
    expect(binding.undo).not.toHaveBeenCalled();
    expect(binding.redo).not.toHaveBeenCalled();
    fireEvent.click(cancel);
    expect(dialog.open).toBe(false);
    expect(place).not.toHaveBeenCalled();
    fireEvent.keyDown(launch, { key: "z", ctrlKey: true });
    expect(binding.undo).toHaveBeenCalledOnce();
    fireEvent.click(launch);
    fireEvent.click(within(dialog).getByRole("button", { name: "저녁 정류장" }));
    expect(place).toHaveBeenCalledWith("stage-train");
    expect(h.handleInsert).not.toHaveBeenCalled();
  });

  it("배치 응답을 기다리는 중 중복 실행을 막고 거절 뒤 같은 인물로 재시도한다", async () => {
    let finish: (accepted: boolean) => void = () => { throw new Error("배치 요청 없음"); };
    const place = vi.fn().mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(true);
    const { h } = renderDock({ h: makeHost({ handlePlaceInBackground: place }), compact: true });
    const button = screen.getByRole("button", { name: "3D 배경에 배치" });
    fireEvent.click(button);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "캔버스에 추가" }));
    expect(place).toHaveBeenCalledTimes(1);
    expect(h.handleInsert).not.toHaveBeenCalled();
    await act(async () => { finish(false); });
    expect(screen.getByText(/배경에 배치하지 못했어요/u)).toBeTruthy();
    expect(button.hasAttribute("disabled")).toBe(false);
    await act(async () => { fireEvent.click(button); });
    expect(place).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/배경에 배치하지 못했어요/u)).toBeNull();
  });

  it("저장 오류 뒤 배치·캔버스·파일 저장이 다시 가능하다", async () => {
    const place = vi.fn().mockRejectedValue(new Error("저장 실패"));
    renderDock({ h: makeHost({ handlePlaceInBackground: place }) });
    fireEvent.click(screen.getByRole("button", { name: "3D 배경에 배치" }));
    expect(await screen.findByText(/배경에 배치하지 못했어요/u)).toBeTruthy();
    for (const name of ["3D 배경에 배치", "캔버스에 추가", "PNG 저장", "PSD 내보내기"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(false);
    }
  });

  it.each([
    { host: { vrm: null }, binding: {} },
    { host: { activeModelId: "missing" }, binding: {} },
    { host: { status: "loading" }, binding: {} },
    { host: { isCapturing: true }, binding: {} },
    { host: { insertPreparationMessage: "소품을 준비하고 있어요…" }, binding: {} },
    { host: { vrmCreativeReadOnly: true }, binding: {} },
    { host: {}, binding: { previewEntryId: "hair:ponytail" } },
    { host: {}, binding: { compareActive: true } },
  ])("선택한 모델이 없거나 편집이 미확정이면 대체 모델을 배치하지 않는다 (%#)", ({ host, binding }) => {
    const place = vi.fn();
    renderDock({ h: makeHost({ ...host, handlePlaceInBackground: place }), binding: makeBinding(binding) });
    const button = screen.getByRole("button", { name: "3D 배경에 배치" });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(place).not.toHaveBeenCalled();
  });

  it("원고가 연결되지 않은 파일 전용 화면은 배치를 약속하지 않고 파일 저장을 제공한다", () => {
    render(<CharacterShaperOutputDock h={makeHost({ handlePlaceInBackground: vi.fn() })} outputTarget="file" binding={makeBinding()} drawer={null}
      onOpenDrawer={vi.fn()} paintActive={false} onTogglePaint={vi.fn()} compact={false} />);
    expect(screen.queryByRole("button", { name: "3D 배경에 배치" })).toBeNull();
    expect(screen.queryByRole("button", { name: "캔버스에 추가" })).toBeNull();
    expect(screen.getByRole("button", { name: "PNG 저장" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PSD 내보내기" })).toBeTruthy();
  });
});
