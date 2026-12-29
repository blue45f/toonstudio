// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioBackgroundPanel } from "../StudioBackgroundPanel";
import { StudioSceneToolPopoverBody } from "../StudioSceneToolPopoverBody";
import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";
import type { El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("../studio-page-lazy-ui", async () => ({
  Studio2dSceneBrowser: () => null,
  StudioTonePanel: () => null,
  StudioCanvasResizer: () => null,
  StudioBackgroundPanel: (props: Parameters<typeof StudioBackgroundPanel>[0]) => (
    <StudioBackgroundPanel
      {...props}
      acquireUiPreferences={async () => ({
        loadBackgroundRecent: async () => ({ version: 1 as const, ids: [] }),
        saveBackgroundRecent: async () => undefined,
        loadStudioUiPreferences: async () => null,
        saveStudioUiPreferences: async () => undefined,
      }) as never}
    />
  ),
}));

vi.mock("../lt-convert/studio-lt-convert-source", () => ({
  decodeStudioLtSourceFile: vi.fn(async () => {
    const data = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < data.length; i += 4) {
      const value = (i / 4) % 8 < 4 ? 30 : 220;
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 255;
    }
    return new ImageData(data, 8, 8);
  }),
}));

const INITIAL_LANG = useI18n.getState().lang;

beforeAll(() => {
  const context = document.createElement("canvas").getContext("2d");
  if (context) {
    vi.stubGlobal("ImageData", context.createImageData(1, 1).constructor);
  } else {
    vi.stubGlobal(
      "ImageData",
      class FakeImageData {
        readonly data: Uint8ClampedArray;
        readonly width: number;
        readonly height: number;
        constructor(dataOrWidth: Uint8ClampedArray | number, widthOrHeight: number, height?: number) {
          if (typeof dataOrWidth === "number") {
            this.width = dataOrWidth;
            this.height = widthOrHeight;
            this.data = new Uint8ClampedArray(this.width * this.height * 4);
          } else {
            this.data = dataOrWidth;
            this.width = widthOrHeight;
            this.height = height ?? Math.floor(dataOrWidth.length / (widthOrHeight * 4));
          }
        }
      },
    );
  }
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,LT==");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: INITIAL_LANG });
});

function createElements(): readonly El[] {
  return [
    { id: "frame-1", type: "frame", x: 40, y: 80, width: 640, height: 900 },
    {
      id: "hero-1",
      type: "image",
      name: "주인공 캐릭터",
      src: "data:image/png;base64,HERO==",
      x: 240,
      y: 260,
      width: 220,
      height: 580,
      rotation: 0,
    },
    {
      id: "bubble-1",
      type: "bubble",
      variant: "speech",
      text: "여기서 기다려!",
      x: 460,
      y: 120,
      width: 190,
      height: 110,
      fill: "oklch(0.98 0 0)",
      textFill: "oklch(0.18 0 0)",
      rotation: 0,
    },
    {
      id: "text-1",
      type: "text",
      text: "두근",
      x: 70,
      y: 140,
      width: 120,
      fontSize: 28,
      fill: "oklch(0.18 0 0)",
      rotation: 0,
    },
  ];
}

function makeToolBelt(overrides: Partial<{
  masterEditMode: boolean;
  activeSurfaceReviewLocked: boolean;
  addRenderedImage: ReturnType<typeof vi.fn>;
}> = {}): { toolBelt: StudioToolBeltContentProps; addRenderedImage: ReturnType<typeof vi.fn> } {
  const addRenderedImage = overrides.addRenderedImage ?? vi.fn(() => true);
  const elements = createElements();
  const toolBelt = {
    menu: "bgFill",
    setMenu: vi.fn(),
    canvasH: 1080,
    bg: "oklch(0.98 0 0)",
    bgGrad: null,
    selected: elements[0] ?? null,
    marqueeIds: [],
    magicResizeStrategy: "smart",
    masterEditMode: overrides.masterEditMode ?? false,
    activeSurfaceReviewLocked: overrides.activeSurfaceReviewLocked ?? false,
    activePage: { id: "page-1", elements, bg: "oklch(0.98 0 0)", bgGrad: null, canvasH: 1080 },
    studioOptionalAssets: { bgSceneGenreGroups: [] },
    studioComments: { threads: [] },
    setCanvasH: vi.fn(),
    setBg3dInitialDataUrl: vi.fn(),
    setBg3dInitialElementId: vi.fn(),
    setBg3dInitialScene: vi.fn(),
    setBg3dOpen: vi.fn(),
    setCharacterShaperOpen: vi.fn(),
    setMannequinPoserOpen: vi.fn(),
    setBgSceneGenreFilter: vi.fn(),
    setBgSceneSearchQuery: vi.fn(),
    setMagicResizeStrategy: vi.fn(),
    setToneSearchQuery: vi.fn(),
    stableHandlers: {
      addBgScene: vi.fn(),
      addTone: vi.fn(),
      addRenderedImage,
      applyMagicResizePreset: vi.fn(),
      applyStudioBackgroundFill: vi.fn(async () => undefined),
      setCanvasH: vi.fn(),
    },
  } as unknown as StudioToolBeltContentProps;
  return { toolBelt, addRenderedImage };
}

describe("StudioSceneToolPopoverBody · 4층 분리 군중·배경 및 Photo LT 연결", () => {
  it("실시간 캔버스 문맥을 반영하고 4층 분리 레이어를 aiProvenance undefined로 캔버스에 삽입한다", async () => {
    const { toolBelt, addRenderedImage } = makeToolBelt();
    render(<StudioSceneToolPopoverBody toolBelt={toolBelt} />);

    fireEvent.click(screen.getByRole("button", { name: /어울리는 배경·군중 자동 그리기/u }));

    const contextSummary = await screen.findByText(/선택 컷\(640×900\)/u);
    expect(contextSummary.textContent).toContain("캐릭터 감지");
    expect(contextSummary.textContent).toContain("말풍선·텍스트 2개 회피");

    const sepButton = await screen.findByRole("button", { name: "배경·원경·중경·전경 4층 분리 삽입" });
    fireEvent.click(sepButton);

    await waitFor(() => {
      expect(addRenderedImage).toHaveBeenCalledTimes(4);
    });

    const calls = addRenderedImage.mock.calls;
    expect(calls[0]?.[5]?.name).toContain("배경 ·");
    expect(calls[1]?.[5]?.name).toContain("원경 군중 ·");
    expect(calls[2]?.[5]?.name).toContain("중경 군중 ·");
    expect(calls[3]?.[5]?.name).toContain("전경 군중 ·");

    for (const call of calls) {
      expect(call[3]).toBeUndefined();
      expect(call[5]?.x).toBe(40);
      expect(call[5]?.y).toBe(80);
      expect(call[5]?.width).toBe(640);
      expect(call[5]?.height).toBe(900);
      expect(call[5]?.frameClipId).toBe("frame-1");
    }
    expect(calls[0]?.[5]?.locked).toBe(true);
  });

  it("Photo LT 배치 콜백이 연결되어 aiProvenance undefined로 선화·톤 레이어를 캔버스에 넣는다", async () => {
    const { toolBelt, addRenderedImage } = makeToolBelt();
    render(<StudioSceneToolPopoverBody toolBelt={toolBelt} />);

    const fileInput = screen.getByLabelText("사진 고르기") as HTMLInputElement;
    const file = new File(["img"], "street.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const placeButton = await screen.findByRole("button", { name: "선화 배경으로 배치" });
    fireEvent.click(placeButton);

    await waitFor(() => {
      expect(addRenderedImage).toHaveBeenCalledTimes(2);
    });

    for (const call of addRenderedImage.mock.calls) {
      expect(call[3]).toBeUndefined();
      expect(call[5]?.locked).toBe(true);
      expect(call[5]?.noClip).toBe(true);
    }
    expect(addRenderedImage.mock.calls[0]?.[5]?.layerRole).toBe("tone");
    expect(addRenderedImage.mock.calls[1]?.[5]?.layerRole).toBe("lineart");
  });

  it("편집 잠금 상태(masterEditMode)에서는 4층 분리 삽입과 Photo LT 배치가 쓰기를 막는다", async () => {
    const { toolBelt, addRenderedImage } = makeToolBelt({ masterEditMode: true });
    render(<StudioSceneToolPopoverBody toolBelt={toolBelt} />);

    expect(screen.queryByLabelText("사진 고르기")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /어울리는 배경·군중 자동 그리기/u }));
    const sepButton = await screen.findByRole("button", { name: "배경·원경·중경·전경 4층 분리 삽입" });
    fireEvent.click(sepButton);

    expect(addRenderedImage).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("잠금 상태");
  });
});
