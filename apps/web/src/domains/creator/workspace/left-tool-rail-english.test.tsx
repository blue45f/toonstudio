// @vitest-environment jsdom

/** 영어 화면의 왼쪽 도구줄과 «전체 도구» 창에, 도구 위에 올리면 나오는 설명까지 한국어가 남지 않는지 지킨다. */

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { createStudioLeftToolRailClient, type StudioLeftToolRailClientInput } from "../editor-client/studio-left-tool-rail-client";
import { pinAllStudioToolbarTools, pinStudioToolbarTools } from "../inspector/toolbar-configuration";
import { defaultStudioAppSettings } from "../studio-app-settings";
import { StudioLeftToolRail } from "../StudioLeftToolRail";

import { railToolText } from "./rail-tool-text";

vi.mock("../studio-page-lazy-ui", async () => ({ ...(await vi.importActual("../studio-page-lazy-ui")), preloadStudioReferencePanel: vi.fn() }));
vi.mock("../render/studio-raster-retouch-preload", () => ({ preloadStudioRasterRetouchRuntime: () => Promise.resolve() }));
// 3D 도구 버튼 hover/focus 시 predictive-prefetch 동적 import가 환경 해제 뒤에 끝나면
// EnvironmentTeardownError(compute-pressure)로 스위트가 깨질 수 있어 차단한다.
vi.mock("@/shared/navigation/predictive-prefetch", () => ({
  registerStudioPrefetchLoaders: vi.fn(),
  prefetchStudio3dToolIntent: vi.fn(() => false),
  warmupEditorPresetsInIdle: vi.fn(),
}));

const PICTURE = { id: "picture", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 100, height: 100, rotation: 0 } as const;
const LINE = { id: "line", type: "draw", points: [0, 0, 9, 9], stroke: "#000", strokeWidth: 2 } as const;

/** 도구줄이 읽는 상태를 모두 채운다. 이름이 동사인 값은 빈 함수다. */
function railClient(state: Record<string, unknown>) {
  const settings = defaultStudioAppSettings();
  const input = {
    activeSurfaceReviewLocked: false, pixelToolTargetAvailable: true, rasterRetouchTargetAvailable: true, advancedFillActive: false, advancedFillUnsupportedReason: null,
    appSettings: { ...settings, toolbar: pinAllStudioToolbarTools(settings.toolbar) }, appSettingsOpen: false, canvasOnlyMode: false, commentPinArmed: false, cropActive: false, drawMode: "pen", drawShape: "rect",
    eyedropperActive: false, frameAnimOpen: false, frameAnimTargetId: null, isRailToolVisible: () => true, liquifyActive: false, mobileImmersive: false, perspectiveRulerActive: false, pixelForceCircle: false,
    pixelSel: null, pixelTool: null, quickShapeActive: false, railMoreOpen: false, referencePanelOpen: false, mannequinPoserOpen: false, characterShaperOpen: false, poserVrmOpen: false, bg3dOpen: false, hybridDccOpen: false,
    selected: null, selectedImageMutationLocked: false, dodgeBurnActive: false, wetMixActive: false, smudgeActive: false, tool: "select", uiDensityMode: "full", viewTool: null, viewTransformSuppressed: false,
    ...Object.fromEntries([
      "activatePrimaryCanvasTool", "fitCanvasToWidth", "openFrameAnimationForSelected", "openPixelSelectionTransform", "openSelectedLayerCrop", "toggleBg3dEditor", "addBubble", "addText", "announceDrawingShortcut",
      "clearPolyLassoDraft", "commitAppSettings", "disarmAllPixelTools", "onRequestPixelSelection", "onRequestSelectImage", "returnToSelectTool", "toggleHandTool", "onPickImage", "revealDrawToolProperties",
      "toggleAdvancedFill", "toggleDodgeBurnTool", "toggleWetMixTool", "toggleLiquifyTool", "togglePixelMarquee", "toggleSmudgeTool", "toggleStudioCommentPinPlacement", "setAppSettingsInitialTab", "setAppSettingsOpen",
      "setDrawShape", "setEyedropperActive", "setMenu", "setPerspectiveRulerActive", "setPixelForceCircle", "setPixelTool", "setQuickShapeActive", "setRailMoreOpen", "setReferencePanelOpen", "setMannequinPoserOpen",
      "setPoserVrmOpen", "setCharacterShaperOpen", "setHybridDccOpen", "setViewTool",
    ].map((name) => [name, vi.fn()])),
    ...state,
  };
  return { input, client: createStudioLeftToolRailClient(input as unknown as StudioLeftToolRailClientInput) };
}

/** 단추마다 말풍선을 열어 글을 모은다. */
async function openedHints(root: ParentNode): Promise<string[]> {
  const found = new Set<string>();
  for (const button of root.querySelectorAll<HTMLElement>("[data-studio-tool-description], [data-studio-catalog-tool-id]")) {
    fireEvent.focus(button);
    fireEvent.pointerEnter(button.parentElement ?? button);
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    for (const tip of document.querySelectorAll("[role=tooltip]")) { hangulOnScreen(tip).forEach((text) => found.add(text)); found.add("opened"); }
    fireEvent.blur(button);
    fireEvent.pointerLeave(button.parentElement ?? button);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  }
  return [...found];
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  showStudioIn("en");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  showStudioIn("ko");
});

describe("영어 화면의 왼쪽 도구줄", () => {
  it.each<[string, Record<string, unknown>]>([
    ["처음 상태", {}],
    ["그림을 골랐을 때", { selected: PICTURE }],
    ["선을 골랐을 때", { selected: LINE, tool: "draw" }],
    ["검토로 잠겼을 때", { activeSurfaceReviewLocked: true, viewTransformSuppressed: true }],
    ["그림이 잠겼을 때", { selected: PICTURE, selectedImageMutationLocked: true }],
    ["도구를 켰을 때", { pixelTool: "lasso", quickShapeActive: true, commentPinArmed: true, viewTool: "zoom", cropActive: true }],
    ["다각형 올가미일 때", { pixelTool: "poly-lasso", viewTool: "rotate", rasterRetouchTargetAvailable: false }],
    ["채울 것이 없을 때", { advancedFillUnsupportedReason: "채울 래스터 이미지나 표시 중인 벡터 선화가 없어요." }],
  ])("%s에도 이름과 설명에 한글이 남지 않는다", async (_name, state) => {
    const { client } = railClient(state);
    const { container } = render(<StudioLeftToolRail client={client} />);
    expect(screen.getByRole("toolbar", { name: "Drawing tools", hidden: true })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
    expect(await openedHints(container)).toEqual(["opened"]);
  }, 60_000);

  it("고정하지 않은 «현재» 도구의 이름도 영어로 보인다", () => {
    const settings = defaultStudioAppSettings();
    const { client } = railClient({ tool: "hand", appSettings: { ...settings, toolbar: { ...pinStudioToolbarTools(settings.toolbar, ["pen"]), visibleIds: ["pen"], view: "list" } }, isRailToolVisible: (id: string) => id === "pen" });
    const { container } = render(<StudioLeftToolRail client={client} />);
    expect(container.querySelector("[data-studio-unpinned-current-tool=hand]")?.textContent).toBe("CurrentHand");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("«전체 도구» 창과 그 안의 설명에도 한글이 남지 않는다", async () => {
    const { client } = railClient({ railMoreOpen: true, activeSurfaceReviewLocked: true });
    render(<StudioLeftToolRail client={client} />);
    const dialog = await screen.findByRole("dialog", { name: "All tools" });
    await waitFor(() => expect(dialog.querySelectorAll("[data-studio-catalog-tool-id]").length).toBeGreaterThan(20), { timeout: 20_000 });
    expect(hangulOnScreen(dialog)).toEqual([]);
    expect(await openedHints(dialog)).toEqual(["opened"]);
  }, 60_000);

  it("단축키가 바뀐 댓글 설명은 그 단축키로 말하고, 한국어 화면은 그대로다", () => {
    const t = (key: string) => key;
    expect(railToolText("캔버스에서 댓글을 남길 위치를 클릭하세요. ⌘K로 바로 시작하고, ⇧·C로 핀을 숨길 수 있어요.", "en", t)).toBe("Click where you want to leave a comment. Press ⌘K to start, or ⇧C to hide the pins.");
    expect(railToolText("핸드 (팬)", "en", t)).toBe("Hand");
    expect(railToolText("펜 (B)", "en", t)).toBe("Pen (B)");
    expect(railToolText("펜 (B)", "ko", t)).toBe("펜 (B)");
  });
});
