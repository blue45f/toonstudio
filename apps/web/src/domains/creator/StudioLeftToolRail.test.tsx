// @vitest-environment jsdom
import { studioDrawingPinnedToolbar, unpinStudioToolbarTools, pinAllStudioToolbarTools, pinStudioToolbarTools } from "./inspector/toolbar-configuration";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStudioLeftToolRailClient,
  type StudioLeftToolRailClient,
  type StudioLeftToolRailClientInput,
} from "./editor-client/studio-left-tool-rail-client";
import { studioDrawingVisibleTools } from "./drawing/drawing-core-tools";
import { DEFAULT_STUDIO_RAIL_TOOL_ORDER, defaultStudioAppSettings, normalizeStudioAppSettings } from "./studio-app-settings";
import {
  StudioLeftToolRail,
  type StudioLeftToolRailHandlers,
} from "./StudioLeftToolRail";

import type { El } from "./studio-element-model";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/shared/lib/i18n";

// 이 파일의 기대값은 전부 **한국어 제품 문구**다. 레일 셸 문구는 이제 로케일을 따라가므로,
// jsdom 의 기본 navigator 로케일(en)에 기대면 한국어를 검증하는 테스트가 영어를 받게 된다.
// 검증하려는 로케일을 명시적으로 고정한다.
beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

const preloadRasterRetouchRuntime = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock("./render/studio-raster-retouch-preload", () => ({
  preloadStudioRasterRetouchRuntime: preloadRasterRetouchRuntime,
}));

// "참고 이미지" 버튼 클릭은 참조 패널 모듈을 동적 import 로 미리 불러오는데,
// 테스트 환경이 먼저 해제되면 Vitest EnvironmentTeardownError 로 스위트 전체가
// 깨지는 레이스가 있다(2026-09-29 Full Test Diagnostic CI flake). 레일 동작
// 검증에는 패널 본체가 필요 없으므로 preload 만 끊고 나머지 export 는 그대로 둔다.
vi.mock("./studio-page-lazy-ui", async () => {
  const actual = await vi.importActual("./studio-page-lazy-ui");
  return {
    ...actual,
    preloadStudioReferencePanel: vi.fn(),
  };
});

interface MockRailButtonProps {
  readonly "aria-controls"?: string;
  readonly "aria-expanded"?: boolean;
  readonly "aria-keyshortcuts"?: string;
  readonly "data-studio-rail-tool-id"?: string;
  readonly active?: boolean;
  readonly className?: string;
  readonly description?: string;
  readonly disabled?: boolean;
  readonly hintPreview?: string;
  readonly hintPreviewVariant?: string;
  readonly id?: string;
  readonly icon?: LucideIcon;
  readonly label: string;
  readonly onClick?: () => void;
  readonly onFocus?: () => void;
  readonly onPointerDown?: () => void;
  readonly onPointerEnter?: () => void;
  readonly unavailableReason?: string;
}

vi.mock("./workspace/chrome-ui", () => ({
  STUDIO_ICON_SIZE: {
    rail: 14,
    subtab: 14,
  },
  STUDIO_ICON_STROKE: 2,
  studioChromeIconClass: () => "",
}));

vi.mock("./workspace/chrome-tool-rail", () => ({
  StudioRailDivider: (props: Record<string, string | undefined>) => (
    <hr
      data-studio-rail-group-divider={props["data-studio-rail-group-divider"]}
      data-studio-rail-group-label={props.label}
      aria-label={props.label}
    />
  ),
  StudioRailToolButton: ({
    "aria-controls": ariaControls,
    "aria-expanded": ariaExpanded,
    "aria-keyshortcuts": ariaKeyShortcuts,
    "data-studio-rail-tool-id": railToolId,
    active,
    className,
    description,
    disabled,
    hintPreview,
    hintPreviewVariant,
    id,
    icon: Icon,
    label,
    onClick,
    onFocus,
    onPointerDown,
    onPointerEnter,
    unavailableReason,
  }: MockRailButtonProps) => (
    <button
      id={id}
      type="button"
      aria-controls={ariaControls}
      aria-expanded={ariaExpanded}
      aria-keyshortcuts={ariaKeyShortcuts}
      aria-label={label}
      aria-pressed={active}
      className={className}
      data-hint-description={description}
      data-hint-preview={hintPreview}
      data-hint-preview-variant={hintPreviewVariant}
      data-studio-rail-tool-id={railToolId}
      data-unavailable-reason={unavailableReason}
      disabled={disabled}
      onClick={onClick}
      onFocus={onFocus}
      onPointerDown={onPointerDown}
      onPointerEnter={onPointerEnter}
    >
      {Icon ? <Icon aria-hidden /> : null}
      {label}
    </button>
  ),
  StudioVerticalToolRail: ({
    children,
    footer,
  }: {
    children: ReactNode;
    footer?: ReactNode;
  }) => (
    <div role="toolbar" aria-label="그리기 도구">
      <div data-studio-tool-rail-scroll="true">{children}</div>
      {footer ? <div data-studio-tool-rail-footer="true">{footer}</div> : null}
    </div>
  ),
}));

vi.mock("./inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

type RailProps = StudioLeftToolRailClientInput & {
  readonly client: StudioLeftToolRailClient;
  readonly stableHandlers: StudioLeftToolRailHandlers;
  readonly setStrokeWidth: ReturnType<typeof vi.fn>;
};

const IMAGE: El = {
  id: "image-1",
  type: "image",
  src: "data:image/png;base64,AA==",
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
};

const USABLE_SELECTION = {
  subpaths: [{
    mode: "add" as const,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
    ],
  }],
  featherPx: 0,
  invert: false,
};

function createHandlers(): StudioLeftToolRailHandlers {
  return {
    activatePrimaryCanvasTool: vi.fn(),
    fitCanvasToWidth: vi.fn(),
    openFrameAnimationForSelected: vi.fn(),
    openPixelSelectionTransform: vi.fn(),
    openSelectedLayerCrop: vi.fn(),
    toggleBg3dEditor: vi.fn(),
    addBubble: vi.fn(),
    addText: vi.fn(),
    announceDrawingShortcut: vi.fn(),
    clearPolyLassoDraft: vi.fn(),
    commitAppSettings: vi.fn(),
    disarmAllPixelTools: vi.fn(),
    onRequestPixelSelection: vi.fn(),
    onRequestSelectImage: vi.fn(),
    returnToSelectTool: vi.fn(),
    toggleHandTool: vi.fn(),
    onPickImage: vi.fn(async () => undefined),
    revealDrawToolProperties: vi.fn(),
    toggleAdvancedFill: vi.fn(),
    toggleDodgeBurnTool: vi.fn(),
    toggleWetMixTool: vi.fn(),
    toggleLiquifyTool: vi.fn(),
    togglePixelMarquee: vi.fn(),
    toggleSmudgeTool: vi.fn(),
    toggleStudioCommentPinPlacement: vi.fn(),
  };
}

function createProps(overrides: Partial<RailProps> = {}): RailProps {
  const stableHandlers = overrides.stableHandlers ?? createHandlers();
  const defaults = {
    activeSurfaceReviewLocked: false,
    pixelToolTargetAvailable: true,
    rasterRetouchTargetAvailable: true,
    advancedFillActive: false,
    advancedFillUnsupportedReason: null,
    appSettings: defaultStudioAppSettings(),
    appSettingsOpen: false,
    canvasOnlyMode: false,
    commentPinArmed: false,
    cropActive: false,
    drawMode: "pen" as const,
    drawShape: "rect" as const,
    eyedropperActive: false,
    frameAnimOpen: false,
    frameAnimTargetId: null,
    isRailToolVisible: () => true,
    liquifyActive: false,
    mobileImmersive: false,
    perspectiveRulerActive: false,
    pixelForceCircle: false,
    pixelSel: null,
    pixelTool: null,
    quickShapeActive: false,
    railMoreOpen: false,
    referencePanelOpen: false,
    mannequinPoserOpen: false,
    poserVrmOpen: false,
    bg3dOpen: false,
    hybridDccOpen: false,
    selected: null,
    selectedImageMutationLocked: false,
    setAppSettingsInitialTab: vi.fn(),
    setAppSettingsOpen: vi.fn(),
    setDrawShape: vi.fn(),
    setEyedropperActive: vi.fn(),
    setMenu: vi.fn(),
    setPerspectiveRulerActive: vi.fn(),
    setPixelForceCircle: vi.fn(),
    setPixelTool: vi.fn(),
    setQuickShapeActive: vi.fn(),
    setRailMoreOpen: vi.fn(),
    setReferencePanelOpen: vi.fn(),
    setMannequinPoserOpen: vi.fn(),
    setPoserVrmOpen: vi.fn(),
    setHybridDccOpen: vi.fn(),
    setStrokeWidth: vi.fn(),
    setViewTool: vi.fn(),
    dodgeBurnActive: false,
    wetMixActive: false,
    smudgeActive: false,
    tool: "select" as const,
    uiDensityMode: "full" as const,
    viewTool: null,
    viewTransformSuppressed: false,
    stableHandlers,
  };
  const merged = { ...defaults, ...overrides, stableHandlers };
  const input = {
    ...merged,
    ...stableHandlers,
  } as StudioLeftToolRailClientInput;

  return {
    ...merged,
    ...stableHandlers,
    client: createStudioLeftToolRailClient(input),
  } as RailProps;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("shows the configured comment shortcut in the placement tool and preserves the toggle action", () => {
  const props = createProps();
  render(<StudioLeftToolRail {...props} />);

  const comment = screen.getByRole("button", { name: "댓글 핀 배치 (⌥·C)" });
  expect(comment.getAttribute("aria-keyshortcuts")).toBe("Alt+C");
  expect(comment.getAttribute("aria-pressed")).toBe("false");
  expect(comment.getAttribute("data-hint-description")).toContain("⌥·C로 바로 시작");
  expect(comment.getAttribute("data-hint-description")).toContain("⇧·C로 핀을 숨길");

  fireEvent.click(comment);
  expect(props.stableHandlers.toggleStudioCommentPinPlacement).toHaveBeenCalledOnce();

  const unboundSettings = defaultStudioAppSettings();
  unboundSettings.shortcuts["tool-comment"] = "";
  cleanup();
  render(<StudioLeftToolRail {...createProps({ appSettings: unboundSettings })} />);
  const unboundComment = screen.getByRole("button", { name: "댓글 핀 배치" });
  expect(unboundComment.getAttribute("aria-keyshortcuts")).toBeNull();

});

it("delegates the 3D background rail entry to the selection-aware editor toggle", () => {
  const props = createProps();
  render(<StudioLeftToolRail {...props} />);

  fireEvent.click(screen.getByRole("button", { name: "3D 장면" }));

  expect(props.stableHandlers.toggleBg3dEditor).toHaveBeenCalledOnce();
});

it("keeps all four retouch labels and aria shortcuts in sync with remapped settings", () => {
  const appSettings = defaultStudioAppSettings();
  appSettings.shortcuts["tool-blend"] = "Alt+S";
  appSettings.shortcuts["tool-wet-mix"] = "Mod+Shift+W";
  appSettings.shortcuts["tool-dodge-burn"] = "D";
  appSettings.shortcuts["tool-liquify"] = "";
  render(<StudioLeftToolRail {...createProps({ appSettings })} />);

  const smudge = screen.getByRole("button", { name: "색 밀어 섞기 · 스머지 (⌥·S)" });
  const wetMix = screen.getByRole("button", { name: "물감 섞어 칠하기 · 혼색 (⌘·⇧·W)" });
  const dodgeBurn = screen.getByRole("button", { name: "밝기·채도 붓 · 닷지·번 (D)" });
  const liquify = screen.getByRole("button", { name: "형태 밀어 변형 · 리퀴파이" });

  expect(smudge.getAttribute("aria-keyshortcuts")).toBe("Alt+S");
  expect(wetMix.getAttribute("aria-keyshortcuts")).toBe("Mod+Shift+W");
  expect(dodgeBurn.getAttribute("aria-keyshortcuts")).toBe("D");
  expect(liquify.getAttribute("aria-keyshortcuts")).toBeNull();
});

function stubAnimationFrame(): void {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
}

function hiddenToolSettings(): ReturnType<typeof defaultStudioAppSettings> {
  const defaults = defaultStudioAppSettings();
  return {
    ...defaults,
    toolbar: { visibleIds: ["select"] },
  };
}

describe("StudioLeftToolRail", () => {
  it("새 레일은 명시한 고정만 한 번 표시하고, 저장·재열기 후에도 같은 실행·해제 명령을 사용한다", () => {
    const host = document.createElement("div"); document.body.append(host);
    try {
      const settings = defaultStudioAppSettings();
      const launch = vi.fn();
      const pins = (toolbar: typeof settings.toolbar) => createProps({ appSettings: { ...settings, toolbar }, setCharacterShaperOpen: launch });
      const view = render(<StudioLeftToolRail {...pins(settings.toolbar)} pinnedToolHost={host} />);
      expect(host.childElementCount).toBe(0);
      const added = pinStudioToolbarTools(studioDrawingPinnedToolbar(settings.toolbar), ["vrm3d", "bg3d", "vrm3d"]);
      const restored = normalizeStudioAppSettings(JSON.parse(JSON.stringify({ ...settings, toolbar: added })));
      view.rerender(<StudioLeftToolRail {...pins(restored.toolbar)} pinnedToolHost={host} />);
      const tools = host.querySelectorAll("button[data-studio-rail-tool-id]");
      expect([...tools].map(button => button.getAttribute("data-studio-rail-tool-id"))).toEqual(["vrm3d"]);
      fireEvent.click(tools[0]!);
      expect(launch).toHaveBeenCalledOnce();
      view.rerender(<StudioLeftToolRail {...pins(unpinStudioToolbarTools(restored.toolbar, ["vrm3d"]))} pinnedToolHost={host} />);
      expect(host.childElementCount).toBe(0);
    } finally { host.remove(); }
  });

  it("uses dashed selection silhouettes that remain distinct from solid shape tools", () => {
    render(<StudioLeftToolRail {...createProps()} />);

    const iconClass = (label: string): string => (
      screen
        .getByRole("button", { name: label })
        .querySelector("svg")
        ?.getAttribute("class")
      ?? ""
    );

    const rectangleSelection = iconClass("사각 선택 (M)");
    const circleSelection = iconClass("원형 선택");
    const rectangleShape = iconClass("사각형 도형");
    const ellipseShape = iconClass("타원 도형");

    expect(rectangleSelection).toContain("lucide-square-dashed-mouse-pointer");
    expect(circleSelection).toContain("lucide-circle-dashed");
    expect(rectangleShape).toContain("lucide-square");
    expect(rectangleShape).not.toContain("dashed");
    expect(ellipseShape).toContain("lucide-circle");
    expect(ellipseShape).not.toContain("dashed");
    expect(rectangleSelection).not.toBe(rectangleShape);
    expect(circleSelection).not.toBe(ellipseShape);
  });

  it("wires core draw, insertion, image, and view actions to their single owners", () => {
    const props = createProps({ selected: IMAGE });
    render(<StudioLeftToolRail {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "펜 (B)" }));
    expect(props.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pen");

    fireEvent.click(screen.getByRole("button", { name: "픽셀 펜 (P)" }));
    expect(props.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pixel");
    expect(props.setStrokeWidth).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "사각형 도형" }));
    expect(props.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "shape");
    expect(props.setDrawShape).toHaveBeenCalledWith("rect");

    fireEvent.click(screen.getByRole("button", { name: "텍스트 추가" }));
    expect(props.stableHandlers.addText).toHaveBeenCalledWith(undefined, true);
    fireEvent.click(screen.getByRole("button", { name: "말풍선 추가" }));
    expect(props.stableHandlers.addBubble).toHaveBeenCalledWith("speech", undefined, true);

    const imageFileInput = document.querySelector<HTMLInputElement>(
      'input[type="file"][accept]',
    );
    expect(imageFileInput).not.toBeNull();
    expect(imageFileInput?.getAttribute("aria-label")).toBe("캔버스 이미지 파일 선택");
    const openPicker = vi.spyOn(imageFileInput!, "click");
    fireEvent.click(screen.getByRole("button", { name: "이미지 추가" }));
    expect(openPicker).toHaveBeenCalledOnce();
    fireEvent.change(imageFileInput!, {
      target: { files: [new File(["image"], "image.png", { type: "image/png" })] },
    });
    expect(props.stableHandlers.onPickImage).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "너비에 맞춤 (Home)" }));
    expect(props.stableHandlers.fitCanvasToWidth).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "보기 확대·축소 (Z)" }));
    expect(props.setViewTool).toHaveBeenCalledExactlyOnceWith("zoom");
  });

  it("prefers workspace-aware fit-width handler when it is provided", () => {
    const stableHandlers: StudioLeftToolRailHandlers = {
    ...createHandlers(),
    fitCanvasToWidthWithFocus: vi.fn(),
  };
    const props = createProps({
      stableHandlers,
      selected: IMAGE,
    });

    render(<StudioLeftToolRail {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "너비에 맞춤 (Home)" }));
    expect(stableHandlers.fitCanvasToWidthWithFocus).toHaveBeenCalledOnce();
    expect(stableHandlers.fitCanvasToWidth).not.toHaveBeenCalled();
  });

  it("keeps fill discoverable and clickable while explaining how an unavailable selection recovers", () => {
    const props = createProps({
      advancedFillUnsupportedReason: "래스터 이미지 레이어를 먼저 선택하세요.",
    });
    render(<StudioLeftToolRail {...props} />);

    const fill = screen.getByRole<HTMLButtonElement>("button", { name: "채우기 (G)" });
    expect(fill.disabled).toBe(false);
    expect(fill.getAttribute("data-hint-description")).toContain(
      "래스터 이미지 레이어를 먼저 선택하세요.",
    );
    expect(fill.getAttribute("data-hint-description")).toContain("채울 수 있는 이미지 레이어 하나");

    fireEvent.click(fill);
    expect(props.stableHandlers.toggleAdvancedFill).toHaveBeenCalledOnce();
  });

  it("keeps image-only entries actionable through explicit 44px recovery CTAs", () => {
    const props = createProps({
      pixelSel: USABLE_SELECTION,
      pixelToolTargetAvailable: false,
      rasterRetouchTargetAvailable: true,
      selected: null,
    });
    render(<StudioLeftToolRail {...props} />);

    for (const name of [
      "자르기 (C)",
      "색 밀어 섞기 · 스머지 (N)",
      "물감 섞어 칠하기 · 혼색 (⇧·N)",
      "밝기·채도 붓 · 닷지·번 (O)",
      "형태 밀어 변형 · 리퀴파이 (J)",
    ]) {
      const button = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("data-hint-description")).toContain(
        "편집용 이미지 복사본을 자동",
      );
    }

    // No raster target: transform arms object select ("선택 후 변형"), not pixel marquee.
    const transformPickRecovery = screen.getByRole<HTMLButtonElement>("button", {
      name: "변형 (⇧T)",
    });
    const imageRecovery = screen.getByRole<HTMLButtonElement>("button", {
      name: "이미지 선택하기",
    });
    expect(transformPickRecovery.disabled).toBe(false);
    expect(transformPickRecovery.className).toContain("size-11");
    expect(imageRecovery.disabled).toBe(false);
    expect(imageRecovery.className).toContain("size-11");

    fireEvent.click(transformPickRecovery);
    fireEvent.click(imageRecovery);
    expect(props.stableHandlers.returnToSelectTool).toHaveBeenCalledOnce();
    expect(props.stableHandlers.onRequestPixelSelection).not.toHaveBeenCalled();
    expect(props.stableHandlers.onRequestSelectImage).toHaveBeenCalledOnce();
  });

  it("starts pixel marquee recovery when a raster target exists but nothing is free-transformable", () => {
    const props = createProps({
      pixelSel: null,
      pixelToolTargetAvailable: true,
      rasterRetouchTargetAvailable: true,
      selected: null,
    });
    render(<StudioLeftToolRail {...props} />);

    const selectionRecovery = screen.getByRole<HTMLButtonElement>("button", {
      name: "변형 (⇧T)",
    });
    expect(selectionRecovery.disabled).toBe(false);
    fireEvent.click(selectionRecovery);
    expect(props.stableHandlers.onRequestPixelSelection).toHaveBeenCalledOnce();
    expect(props.stableHandlers.returnToSelectTool).not.toHaveBeenCalled();
  });

  it("disables only inactive raster-retouch tools when neither image nor page target is available", () => {
    render(<StudioLeftToolRail {...createProps({
      pixelToolTargetAvailable: false,
      rasterRetouchTargetAvailable: false,
      selected: null,
    })} />);

    for (const name of [
      "자르기 (C)",
      "색 밀어 섞기 · 스머지 (N)",
      "물감 섞어 칠하기 · 혼색 (⇧·N)",
      "밝기·채도 붓 · 닷지·번 (O)",
      "형태 밀어 변형 · 리퀴파이 (J)",
    ]) {
      const button = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(button.disabled).toBe(true);
      expect(button.getAttribute("data-unavailable-reason")).toContain(
        "편집용 이미지 복사본을 자동",
      );
    }
  });

  it("always leaves an armed raster-retouch tool clickable for a direct exit", () => {
    const cases: ReadonlyArray<{
      readonly name: string;
      readonly overrides: Partial<RailProps>;
      readonly handler: (props: RailProps) => ReturnType<typeof vi.fn>;
    }> = [
      {
        name: "자르기 (C)",
        overrides: { cropActive: true },
        handler: (props) => props.stableHandlers.openSelectedLayerCrop as ReturnType<typeof vi.fn>,
      },
      {
        name: "색 밀어 섞기 · 스머지 (N)",
        overrides: { smudgeActive: true },
        handler: (props) => props.stableHandlers.toggleSmudgeTool as ReturnType<typeof vi.fn>,
      },
      {
        name: "물감 섞어 칠하기 · 혼색 (⇧·N)",
        overrides: { wetMixActive: true },
        handler: (props) => props.stableHandlers.toggleWetMixTool as ReturnType<typeof vi.fn>,
      },
      {
        name: "밝기·채도 붓 · 닷지·번 (O)",
        overrides: { dodgeBurnActive: true },
        handler: (props) => props.stableHandlers.toggleDodgeBurnTool as ReturnType<typeof vi.fn>,
      },
      {
        name: "형태 밀어 변형 · 리퀴파이 (J)",
        overrides: { liquifyActive: true },
        handler: (props) => props.stableHandlers.toggleLiquifyTool as ReturnType<typeof vi.fn>,
      },
    ];

    for (const testCase of cases) {
      const props = createProps({
        activeSurfaceReviewLocked: true,
        pixelToolTargetAvailable: false,
        rasterRetouchTargetAvailable: false,
        ...testCase.overrides,
      });
      const view = render(<StudioLeftToolRail {...props} />);
      const button = screen.getByRole<HTMLButtonElement>("button", {
        name: testCase.name,
      });
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("data-unavailable-reason")).toBeNull();
      fireEvent.click(button);
      expect(testCase.handler(props)).toHaveBeenCalledOnce();
      view.unmount();
    }
  });

  it("prewarms raster workers from pointer, touch and keyboard intent", () => {
    render(<StudioLeftToolRail {...createProps()} />);
    const smudge = screen.getByRole("button", { name: "색 밀어 섞기 · 스머지 (N)" });
    const liquify = screen.getByRole("button", { name: "형태 밀어 변형 · 리퀴파이 (J)" });

    fireEvent.pointerEnter(smudge);
    fireEvent.pointerDown(smudge);
    fireEvent.focus(smudge);
    fireEvent.pointerEnter(liquify);

    expect(preloadRasterRetouchRuntime).toHaveBeenCalledTimes(4);
    expect(preloadRasterRetouchRuntime).toHaveBeenNthCalledWith(1);
    expect(preloadRasterRetouchRuntime).toHaveBeenNthCalledWith(2);
    expect(preloadRasterRetouchRuntime).toHaveBeenNthCalledWith(3);
    expect(preloadRasterRetouchRuntime).toHaveBeenNthCalledWith(4, { liquify: true });
  });

  it("prewarms the svg export worker when advanced fill is previewed", () => {
    render(<StudioLeftToolRail {...createProps()} />);
    const fill = screen.getByRole("button", { name: "채우기 (G)" });

    fireEvent.pointerEnter(fill);
    fireEvent.pointerDown(fill);
    fireEvent.focus(fill);

    expect(preloadRasterRetouchRuntime).toHaveBeenCalledTimes(3);
    expect(preloadRasterRetouchRuntime).toHaveBeenNthCalledWith(1);
    expect(preloadRasterRetouchRuntime).toHaveBeenNthCalledWith(2);
    expect(preloadRasterRetouchRuntime).toHaveBeenNthCalledWith(3);
  });

  it("shows one primary pointer tool while selection and draw subtools are armed", () => {
    const view = render(
      <StudioLeftToolRail
        {...createProps({
          pixelTool: "rect",
          selected: IMAGE,
          tool: "select",
        })}
      />
    );

    expect(screen.getByRole("button", { name: "선택 (V)" }).getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(
      screen.getByRole("button", { name: "사각 선택 (M)" }).getAttribute("aria-pressed")
    ).toBe("true");

    view.rerender(
      <StudioLeftToolRail
        {...createProps({
          advancedFillActive: true,
          selected: IMAGE,
          tool: "select",
        })}
      />
    );
    expect(screen.getByRole("button", { name: "선택 (V)" }).getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(screen.getByRole("button", { name: "채우기 (G)" }).getAttribute("aria-pressed")).toBe(
      "true"
    );

    view.rerender(
      <StudioLeftToolRail
        {...createProps({
          eyedropperActive: true,
          selected: IMAGE,
          tool: "draw",
          drawMode: "pen",
        })}
      />
    );
    expect(screen.getByRole("button", { name: "펜 (B)" }).getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(
      screen.getByRole("button", { name: "스포이드 (I / Alt+클릭)" }).getAttribute("aria-pressed")
    ).toBe("true");

    view.rerender(
      <StudioLeftToolRail
        {...createProps({
          selected: IMAGE,
          smudgeActive: true,
          tool: "select",
        })}
      />
    );
    expect(screen.getByRole("button", { name: "선택 (V)" }).getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(
      screen.getByRole("button", { name: "색 밀어 섞기 · 스머지 (N)" }).getAttribute("aria-pressed")
    ).toBe("true");

    view.rerender(
      <StudioLeftToolRail
        {...createProps({
          commentPinArmed: true,
          selected: IMAGE,
          tool: "select",
        })}
      />
    );
    expect(screen.getByRole("button", { name: "선택 (V)" }).getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(
      screen.getByRole("button", { name: "댓글 핀 배치 취소" }).getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("gives the eyedropper exclusive pointer ownership and still allows a direct exit", () => {
    const activating = createProps({ advancedFillActive: true });
    const view = render(<StudioLeftToolRail {...activating} />);

    fireEvent.click(screen.getByRole("button", { name: "스포이드 (I / Alt+클릭)" }));
    expect(activating.stableHandlers.disarmAllPixelTools).toHaveBeenCalledOnce();
    expect(activating.setEyedropperActive).toHaveBeenCalledWith(true);
    expect(activating.setMenu).toHaveBeenCalledWith(null);

    const exiting = createProps({
      eyedropperActive: true,
      stableHandlers: activating.stableHandlers,
      setEyedropperActive: activating.setEyedropperActive,
    });
    view.rerender(<StudioLeftToolRail {...exiting} />);
    fireEvent.click(screen.getByRole("button", { name: "스포이드 (I / Alt+클릭)" }));
    expect(activating.stableHandlers.disarmAllPixelTools).toHaveBeenCalledOnce();
    expect(activating.setEyedropperActive).toHaveBeenLastCalledWith(false);
  });

  it("keeps remapped and unbound view shortcut labels synchronized with app settings", () => {
    const appSettings = defaultStudioAppSettings();
    appSettings.shortcuts = {
      ...appSettings.shortcuts,
      "tool-zoom": "Shift+Z",
      "tool-rotate-view": "",
    };

    render(<StudioLeftToolRail {...createProps({ appSettings })} />);

    expect(screen.getByRole("button", { name: "보기 확대·축소 (⇧·Z)" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "보기 회전" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "보기 회전 (R)" })).toBeNull();
  });

  it("previews opening and closing each view HUD instead of implying a direct canvas transform", () => {
    const base = createProps();
    const view = render(<StudioLeftToolRail {...base} />);

    const closedZoom = screen.getByRole("button", { name: "보기 확대·축소 (Z)" });
    expect(closedZoom.getAttribute("aria-expanded")).toBe("false");
    expect(closedZoom.getAttribute("aria-controls")).toBe("studio-view-tools-hud-zoom");
    expect(closedZoom.getAttribute("data-hint-preview")).toBe("view-hud");
    expect(closedZoom.getAttribute("data-hint-preview-variant")).toBe("zoom-open");
    expect(closedZoom.getAttribute("data-hint-description")).toContain("조절 패널을 열어");
    const closedRotate = screen.getByRole("button", { name: "보기 회전 (R)" });
    expect(closedRotate.getAttribute("data-hint-preview")).toBe("view-hud");
    expect(closedRotate.getAttribute("data-hint-preview-variant")).toBe("rotate-open");

    view.rerender(<StudioLeftToolRail {...createProps({ viewTool: "zoom" })} />);
    const openZoom = screen.getByRole("button", { name: "확대·축소 조절 패널 닫기 (Z)" });
    expect(openZoom.getAttribute("aria-expanded")).toBe("true");
    expect(openZoom.getAttribute("data-hint-preview")).toBe("view-hud");
    expect(openZoom.getAttribute("data-hint-preview-variant")).toBe("zoom-close");
    expect(openZoom.getAttribute("data-hint-description")).toContain("조절 패널을 닫아요");

    view.rerender(<StudioLeftToolRail {...createProps({ viewTool: "rotate" })} />);
    const openRotate = screen.getByRole("button", { name: "회전 조절 패널 닫기 (R)" });
    expect(openRotate.getAttribute("aria-expanded")).toBe("true");
    expect(openRotate.getAttribute("aria-controls")).toBe("studio-view-tools-hud-rotate");
    expect(openRotate.getAttribute("data-hint-preview")).toBe("view-hud");
    expect(openRotate.getAttribute("data-hint-preview-variant")).toBe("rotate-close");
    expect(openRotate.getAttribute("data-hint-description")).toContain("회전 조절 패널을 닫아요");
  });

  it("activates perspective as a usable pen workflow instead of preserving an eraser or pixel gesture", () => {
    const props = createProps({ drawMode: "eraser", tool: "draw" });
    render(<StudioLeftToolRail {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "투시도" }));

    expect(props.setPerspectiveRulerActive).toHaveBeenCalledWith(true);
    // 획 취소·disarm(스포이드 해제 포함)은 전이 함수가 단독으로 책임진다.
    expect(props.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith(
      "draw",
      "pen",
    );
    expect(props.stableHandlers.disarmAllPixelTools).not.toHaveBeenCalled();
    expect(props.stableHandlers.returnToSelectTool).not.toHaveBeenCalled();
    expect(props.stableHandlers.announceDrawingShortcut).toHaveBeenCalledWith(
      "투시도 켜짐 · 소실점 방향으로 펜 선을 맞춰요",
    );
    expect(props.setMenu).toHaveBeenCalledWith(null);
  });

  it("cycles free lasso to polygon lasso to off with labels that describe the real next action", () => {
    const base = createProps({ selected: IMAGE });
    const view = render(<StudioLeftToolRail {...base} />);

    const inactiveLasso = screen.getByRole("button", { name: "올가미 선택" });
    expect(inactiveLasso.getAttribute("data-hint-preview")).toBe("lasso");
    expect(inactiveLasso.getAttribute("data-hint-description")).toContain("자유 곡선");
    fireEvent.click(inactiveLasso);
    expect(base.setPixelTool).toHaveBeenCalledWith("lasso");
    expect(base.stableHandlers.disarmAllPixelTools).toHaveBeenCalledOnce();

    const free = createProps({
      selected: IMAGE,
      pixelTool: "lasso",
      setPixelTool: base.setPixelTool,
      stableHandlers: base.stableHandlers,
    });
    view.rerender(<StudioLeftToolRail {...free} />);
    const freeLasso = screen.getByRole("button", {
      name: "자유 올가미 · 다시 누르면 다각형 올가미",
    });
    expect(freeLasso.getAttribute("data-hint-preview")).toBe("polygon-lasso");
    expect(freeLasso.getAttribute("data-hint-preview-variant")).toBeNull();
    expect(freeLasso.getAttribute("data-hint-description")).toContain("다각형 올가미로 바뀌어요");
    fireEvent.click(freeLasso);
    expect(base.setPixelTool).toHaveBeenCalledWith("poly-lasso");

    const polygon = createProps({
      selected: IMAGE,
      pixelTool: "poly-lasso",
      setPixelTool: base.setPixelTool,
      stableHandlers: base.stableHandlers,
    });
    view.rerender(<StudioLeftToolRail {...polygon} />);
    const polygonLasso = screen.getByRole("button", {
      name: "다각형 올가미 · 다시 누르면 끄기",
    });
    expect(polygonLasso.getAttribute("data-hint-preview")).toBe("dismiss");
    expect(polygonLasso.getAttribute("data-hint-description")).toContain("선택 도구를 꺼요");
    fireEvent.click(polygonLasso);
    expect(base.setPixelTool).toHaveBeenCalledWith(null);
  });

  it("exposes review and element locks before mutation buttons can silently no-op", () => {
    const props = createProps({
      activeSurfaceReviewLocked: true,
      pixelSel: USABLE_SELECTION,
      // StudioPage 파생식과 동일: 검토 잠금이거나 선택 이미지가 잠기면 대상 확보 불가.
      pixelToolTargetAvailable: false,
      selected: IMAGE,
      selectedImageMutationLocked: true,
    });
    render(<StudioLeftToolRail {...props} />);

    for (const name of [
      "펜 (B)",
      "픽셀 펜 (P)",
      "지우개 (E)",
      "올가미 채우기",
      "투시도",
      "스마트 도형 켜기",
      "사각형 도형",
      "타원 도형",
      "텍스트 추가",
      "말풍선 추가",
      "변형 (⇧T)",
      "자르기 (C)",
      "프레임 애니메이션",
    ]) {
      expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
    }
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "이미지 추가" }).disabled).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[type="file"][accept]')?.disabled).toBe(true);
  });

  it("renders lock reasons resolved at render time instead of module constants (D3)", () => {
    // 모듈 상수 시절의 상수 단언이 아니라, 실제 렌더된 사유 문구를 단언한다.
    const reviewLocked = render(<StudioLeftToolRail {...createProps({
      activeSurfaceReviewLocked: true,
    })} />);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "펜 (B)" })
        .getAttribute("data-unavailable-reason"),
    ).toBe("현재 작업면의 검토 잠금을 먼저 해제하세요.");
    reviewLocked.unmount();

    const imageLocked = render(<StudioLeftToolRail {...createProps({
      selected: IMAGE,
      selectedImageMutationLocked: true,
    })} />);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "사각 선택 (M)" })
        .getAttribute("data-unavailable-reason"),
    ).toBe("선택한 이미지 레이어의 편집 잠금을 먼저 해제하세요.");
    imageLocked.unmount();

    render(<StudioLeftToolRail {...createProps({
      pixelToolTargetAvailable: false,
      rasterRetouchTargetAvailable: false,
      selected: null,
    })} />);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "자르기 (C)" })
        .getAttribute("data-unavailable-reason"),
    ).toBe("편집 가능한 이미지도, 편집용 이미지 복사본을 자동 준비할 벡터 선·도형도 없어요.");
  });

  it("keeps toolbar settings outside the independently scrolling tool list", () => {
    render(<StudioLeftToolRail {...createProps()} />);

    const rail = screen.getByRole("toolbar", { name: "그리기 도구" });
    const scrollRegion = rail.querySelector('[data-studio-tool-rail-scroll="true"]');
    const footer = rail.querySelector('[data-studio-tool-rail-footer="true"]');
    const settings = screen.getByRole("button", { name: "전체 도구" });

    expect(scrollRegion).not.toBeNull();
    expect(footer).not.toBeNull();
    expect(scrollRegion?.contains(settings)).toBe(false);
    expect(footer?.contains(settings)).toBe(true);
  });

  it("ports the More dialog to the body and restores focus after choosing a hidden tool", () => {
    stubAnimationFrame();
    const props = createProps({
      appSettings: hiddenToolSettings(),
      isRailToolVisible: (id) => id === "select",
      railMoreOpen: true,
    });

    render(<StudioLeftToolRail {...props} />);

    const dialog = screen.getByRole("dialog", { name: "전체 도구" });
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.getAttribute("aria-modal")).toBe("false");
    expect(dialog.className).toContain("fixed");
    expect(dialog.querySelector(".overflow-y-auto")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /선택·변형·이동.*3개 도구/u }));
    fireEvent.click(screen.getByRole("button", { name: "화면 이동 사용" }));

    expect(props.stableHandlers.commitAppSettings).not.toHaveBeenCalled();
    expect(props.stableHandlers.toggleHandTool).toHaveBeenCalledOnce();
    expect(props.setRailMoreOpen).toHaveBeenCalledWith(false);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "전체 도구" })
    );
  });

  it("groups additional tools and appends them beyond the configured default", () => {
    stubAnimationFrame();
    const appSettings = defaultStudioAppSettings();
    const visible = new Set(appSettings.toolbar.visibleIds);
    const props = createProps({
      appSettings,
      isRailToolVisible: (id) => visible.has(id),
      railMoreOpen: true,
    });

    render(<StudioLeftToolRail {...props} />);

    expect(screen.getByText("선택·변형·이동")).toBeTruthy();
    expect(screen.getByText(`고정 ${studioDrawingVisibleTools(appSettings.toolbar.visibleIds).length} · 전체 34`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /선택·변형·이동.*3개 도구/u }));
    fireEvent.click(screen.getByRole("button", { name: "화면 이동 고정" }));

    expect(props.stableHandlers.commitAppSettings).toHaveBeenCalledWith({
      ...appSettings,
      toolbar: pinStudioToolbarTools(appSettings.toolbar, ["hand"]),
    }, { before: appSettings.toolbar, restore: false });
  });

  it("opens the toolbar settings tab while preserving the More trigger as modal return focus", () => {
    stubAnimationFrame();
    const props = createProps({
      appSettings: hiddenToolSettings(),
      isRailToolVisible: (id) => id === "select",
      railMoreOpen: true,
    });

    render(<StudioLeftToolRail {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "구성 편집" }));

    expect(props.setRailMoreOpen).toHaveBeenCalledWith(false);
    expect(props.setAppSettingsInitialTab).toHaveBeenCalledWith("toolbar");
    expect(props.setAppSettingsOpen).toHaveBeenCalledWith(true);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "전체 도구" })
    );
  });

  it("closes More with Escape or an outside pointer without trapping the canvas chrome", () => {
    stubAnimationFrame();
    const escapeProps = createProps({
      appSettings: hiddenToolSettings(),
      isRailToolVisible: (id) => id === "select",
      railMoreOpen: true,
    });
    const view = render(<StudioLeftToolRail {...escapeProps} />);

    fireEvent.keyDown(screen.getByRole("dialog", { name: "전체 도구" }), { key: "Escape" });
    expect(escapeProps.setRailMoreOpen).toHaveBeenCalledWith(false);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "전체 도구" })
    );

    const outsideProps = createProps({
      appSettings: hiddenToolSettings(),
      isRailToolVisible: (id) => id === "select",
      railMoreOpen: true,
    });
    view.rerender(<StudioLeftToolRail {...outsideProps} />);
    fireEvent.pointerDown(document.body);

    expect(outsideProps.setRailMoreOpen).toHaveBeenCalledWith(false);
  });

  it("renders the live tool belt in STUDIO_CHROME_RAIL_TOOL_GROUPS order", async () => {
    const { STUDIO_CHROME_DEFAULT_RAIL_TOOL_ORDER } = await import("./workspace/chrome-ia-map");
    const appSettings = defaultStudioAppSettings();
    appSettings.toolbar.visibleIds = [...DEFAULT_STUDIO_RAIL_TOOL_ORDER];
    render(<StudioLeftToolRail {...createProps({ appSettings })} />);
    const rail = screen.getByRole("toolbar", { name: "그리기 도구" });
    const scroll = rail.querySelector('[data-studio-tool-rail-scroll="true"]');
    expect(scroll).not.toBeNull();
    const liveIds = Array.from(
      scroll!.querySelectorAll<HTMLElement>("[data-studio-rail-tool-id]"),
    ).map((node) => node.getAttribute("data-studio-rail-tool-id"));
    expect(liveIds).toEqual([...STUDIO_CHROME_DEFAULT_RAIL_TOOL_ORDER]);
    // Draw tools before marquee/transform; view tools after 3D/reference.
    expect(liveIds.indexOf("pen")).toBeLessThan(liveIds.indexOf("marquee-rect"));
    expect(liveIds.indexOf("transform")).toBeLessThan(liveIds.indexOf("pen"));
    expect(liveIds.indexOf("vrm3d")).toBeLessThan(liveIds.indexOf("zoom"));
  });

  it("omits empty group dividers from a compact customized rail", () => {
    const visible = new Set(["select", "pen"]);
    render(
      <StudioLeftToolRail
        {...createProps({ isRailToolVisible: (id) => visible.has(id) })}
      />,
    );

    expect(document.querySelector('[data-studio-rail-group-divider="navigate-select"]'))
      .not.toBeNull();
    expect(document.querySelector('[data-studio-rail-group-divider="draw"]'))
      .not.toBeNull();
    expect(document.querySelector('[data-studio-rail-group-divider="media-3d"]'))
      .toBeNull();
    expect(document.querySelector('[data-studio-rail-group-divider="view"]'))
      .toBeNull();
  });

  it("labels rail group dividers from the chrome IA map (CSP scannable groups)", async () => {
    const { STUDIO_CHROME_RAIL_TOOL_GROUPS } = await import("./workspace/chrome-ia-map");
    render(<StudioLeftToolRail {...createProps()} />);
    for (const group of STUDIO_CHROME_RAIL_TOOL_GROUPS) {
      const divider = document.querySelector(
        `[data-studio-rail-group-divider="${group.id}"]`,
      );
      expect(divider, `missing divider for ${group.id}`).not.toBeNull();
      expect(divider!.getAttribute("data-studio-rail-group-label")).toBe(group.labelKo);
    }
  });

  it("reveals draw properties when a rail draw tool is picked", () => {
    const props = createProps();
    render(<StudioLeftToolRail {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "펜 (B)" }));
    expect(props.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pen");
    expect(props.stableHandlers.revealDrawToolProperties).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "지우개 (E)" }));
    expect(props.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "eraser");
    expect(props.stableHandlers.revealDrawToolProperties).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "사각형 도형" }));
    expect(props.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "shape");
    expect(props.setDrawShape).toHaveBeenCalledWith("rect");
    expect(props.stableHandlers.revealDrawToolProperties).toHaveBeenCalledTimes(3);
  });

  it("offers free transform (not marquee recovery) when a stroke layer is selected", () => {
    const stroke = {
      id: "draw-1",
      type: "draw",
      mode: "pen",
      points: [10, 10, 80, 60],
      strokeWidth: 4,
      stroke: "#111",
      opacity: 1,
    } as El;
    const props = createProps({ selected: stroke });
    render(<StudioLeftToolRail {...props} />);
    const transform = screen.getByRole("button", { name: "변형 (⇧T)" });
    expect(transform.hasAttribute("disabled")).toBe(false);
    fireEvent.click(transform);
    expect(props.stableHandlers.openPixelSelectionTransform).toHaveBeenCalledOnce();
    expect(props.stableHandlers.onRequestPixelSelection).not.toHaveBeenCalled();
  });

  it("arms select tool instead of pixel marquee when nothing is selected on a vector page", () => {
    const props = createProps({
      selected: null,
      pixelToolTargetAvailable: false,
      rasterRetouchTargetAvailable: false,
    });
    render(<StudioLeftToolRail {...props} />);
    const transform = screen.getByRole("button", { name: "변형 (⇧T)" });
    fireEvent.click(transform);
    expect(props.stableHandlers.returnToSelectTool).toHaveBeenCalledOnce();
    expect(props.stableHandlers.announceDrawingShortcut).toHaveBeenCalled();
    expect(props.stableHandlers.onRequestPixelSelection).not.toHaveBeenCalled();
    expect(props.stableHandlers.openPixelSelectionTransform).not.toHaveBeenCalled();
  });
});

it("retains named core drawing and transform tools even in an old minimal toolbar", () => {
  const view = render(<StudioLeftToolRail {...createProps({ isRailToolVisible: () => false })} />);
  for (const id of ["select", "transform", "pen", "eraser", "fill", "marquee-rect", "lasso"]) {
    expect(view.container.querySelector(`[data-studio-rail-tool-id="${id}"]`)).not.toBeNull();
  }
  expect(screen.getByRole("button", { name: "변형 (⇧T)" })).toBeTruthy();
  expect(view.container.querySelector('[data-studio-rail-tool-id="bg3d"]')).toBeNull();
  const ids = Array.from(view.container.querySelectorAll("[data-studio-rail-tool-id]"))
    .map((node) => node.getAttribute("data-studio-rail-tool-id"));
  expect(ids).toEqual(studioDrawingVisibleTools(defaultStudioAppSettings().toolbar.visibleIds)
    .filter((id) => ["select", "transform", "pen", "eraser", "fill", "marquee-rect", "lasso"].includes(id)));
});


it("renders every saved tool in actual DOM order including view tools and pinned references in focus mode", () => {
  const appSettings = defaultStudioAppSettings();
  const first = ["rotate-view", "reference", "zoom", "pen"] as const;
  appSettings.toolbar.visibleIds = [...first, ...DEFAULT_STUDIO_RAIL_TOOL_ORDER.filter((id) => !first.some((item) => item === id))];
  const props = createProps({ appSettings, uiDensityMode: "focus" });
  const view = render(<StudioLeftToolRail {...props} />);
  const ids = Array.from(view.container.querySelectorAll("[data-studio-rail-tool-id]"))
    .map((node) => node.getAttribute("data-studio-rail-tool-id"));
  expect(ids).toEqual(appSettings.toolbar.visibleIds);
  expect(ids).toHaveLength(34);
  fireEvent.click(screen.getByRole("button", { name: "참고 이미지" }));
  expect(props.setReferencePanelOpen).toHaveBeenCalledWith(true);
});

it("restores all 34 tools in a single settings update without changing other preferences", async () => {
  stubAnimationFrame();
  const appSettings = hiddenToolSettings();
  const props = createProps({ appSettings, isRailToolVisible: (id) => id === "select", railMoreOpen: true });
  const view = render(<StudioLeftToolRail {...props} />);
  expect(screen.getByText("구성")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "모든 도구 고정" }));
  const pinnedSettings = { ...appSettings, toolbar: pinAllStudioToolbarTools(appSettings.toolbar) };
  expect(props.stableHandlers.commitAppSettings).toHaveBeenCalledExactlyOnceWith(pinnedSettings, { before: appSettings.toolbar, restore: false });
  expect(props.setRailMoreOpen).not.toHaveBeenCalled();
  view.rerender(<StudioLeftToolRail {...createProps({ ...props, appSettings: pinnedSettings })} />);
  fireEvent.click(await screen.findByRole("button", { name: "이전 구성" }));
  expect(props.stableHandlers.commitAppSettings).toHaveBeenLastCalledWith(appSettings, { before: pinnedSettings.toolbar, restore: true });
});

it("finds hidden tools by familiar aliases and reports an empty result", () => {
  stubAnimationFrame();
  render(<StudioLeftToolRail {...createProps({ appSettings: hiddenToolSettings(), isRailToolVisible: (id) => id === "select", railMoreOpen: true })} />);
  fireEvent.change(screen.getByRole("searchbox", { name: "전체 도구 검색" }), { target: { value: "스포이드" } });
  expect(screen.getByRole("button", { name: "색 가져오기 사용" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "화면 이동 사용" })).toBeNull();
  fireEvent.change(screen.getByRole("searchbox", { name: "전체 도구 검색" }), { target: { value: "존재하지않는도구" } });
  expect(screen.getByRole("status").textContent).toContain("일치하는 도구가 없어요");
});


it.each([1, 27, 34])("retains exactly %i configured pins and still permits unpinned tool execution", (count) => {
  stubAnimationFrame();
  const appSettings = defaultStudioAppSettings();
  appSettings.toolbar = { ...appSettings.toolbar, configured: true, visibleIds: [...DEFAULT_STUDIO_RAIL_TOOL_ORDER].reverse().slice(0, count) };
  const props = createProps({ appSettings, isRailToolVisible: () => true, eyedropperActive: true, railMoreOpen: true });
  const view = render(<StudioLeftToolRail {...props} />);
  const pinned = Array.from(view.container.querySelectorAll("[data-studio-rail-tool-id]"))
    .map((item) => item.getAttribute("data-studio-rail-tool-id"));
  expect(pinned).toEqual(appSettings.toolbar.visibleIds);
  expect(pinned).toHaveLength(count);
  fireEvent.click(screen.getByRole("button", { name: /채색·보정.*7개 도구/u }));
  fireEvent.click(screen.getByRole("button", { name: "색 가져오기 사용" }));
  expect(props.setEyedropperActive).toHaveBeenCalled();
  expect(props.stableHandlers.commitAppSettings).not.toHaveBeenCalled();
});

it("shows disabled tools and reasons in the catalog without mutating the document", () => {
  stubAnimationFrame();
  const props = createProps({ railMoreOpen: true, activeSurfaceReviewLocked: true });
  render(<StudioLeftToolRail {...props} />);
  fireEvent.click(screen.getByRole("button", { name: /그리기.*3개 도구/u }));
  const pen = screen.getByRole("button", { name: "펜 사용" });
  expect(pen.getAttribute("aria-disabled")).toBe("true");
  expect(pen.getAttribute("aria-describedby")).toBeTruthy();
  fireEvent.click(pen);
  expect(props.stableHandlers.activatePrimaryCanvasTool).not.toHaveBeenCalled();
});


// Catalog interaction tests run with the already-loaded real UI. The asynchronous slot has its own lifecycle tests.
vi.mock("./StudioAllToolsCatalogSlot", async () => {
  const module = await import("./StudioAllToolsCatalog");
  return { StudioAllToolsCatalogSlot: module.StudioAllToolsCatalog };
});

it("repositions the tool dialog after lazy results change its height", () => {
  let resize: (() => void) | undefined;
  let frame: FrameRequestCallback | undefined;
  const observe = vi.fn(); const disconnect = vi.fn();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe = observe; disconnect = disconnect;
  });
  const view = render(<StudioLeftToolRail {...createProps({ railMoreOpen: true })} />);
  const dialog = screen.getByRole("dialog", { name: "전체 도구" });
  const trigger = screen.getByRole("button", { name: "전체 도구" });
  vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({ left: 0, right: 56, bottom: 700 } as DOMRect);
  let height = 120;
  vi.spyOn(dialog, "getBoundingClientRect").mockImplementation(() => ({ height, width: 352 } as DOMRect));
  act(() => { resize?.(); frame?.(0); });
  const smallTop = parseFloat(dialog.style.top);
  height = 448;
  act(() => { resize?.(); frame?.(1); });
  expect(observe).toHaveBeenCalledWith(dialog);
  expect(parseFloat(dialog.style.top)).toBeLessThan(smallTop);
  expect(parseFloat(dialog.style.top) + height).toBeLessThanOrEqual(innerHeight - 8);
  view.unmount(); expect(disconnect).toHaveBeenCalled();
});
