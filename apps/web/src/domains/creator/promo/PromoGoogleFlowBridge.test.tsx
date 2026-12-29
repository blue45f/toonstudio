// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GOOGLE_VIDS_URL } from "@/shared/audio/google-vids-atelier-pack";
import { GOOGLE_FLOW_MAX_VIDEO_BYTES, GOOGLE_FLOW_URL } from "./google-flow-bridge";
import { PromoGoogleFlowBridge } from "./PromoGoogleFlowBridge";
import { emptyPromoProject, type PromoPanel, type PromoProject } from "./promo-model";
import { StudioPromoPage } from "./StudioPromoPage";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

vi.mock("./promo-draft", async (original) => ({
  ...(await original<typeof import("./promo-draft")>()),
  usePromoDraft: () => ({ ready: true, status: "테스트 초안", dirty: false }),
}));
vi.mock("./PromoPreview", () => ({ PromoPreview: () => null }));
vi.mock("./PromoVoiceDirector", () => ({ PromoVoiceDirector: () => null }));

const SAMPLE_PNG = "data:image/png;base64,aGVsbG8=";

function makeProjectWithPanels(count: number): PromoProject {
  const panels: PromoPanel[] = Array.from({ length: count }, (_, index) => ({
    id: `cut-${index + 1}`,
    src: SAMPLE_PNG,
    description: `장면 설명 ${index + 1}`,
    caption: `자막 ${index + 1}`,
    motion: "push-in",
    fit: "cover",
    weight: 1,
  }));
  return {
    ...emptyPromoProject(),
    title: "은하수 레시피",
    synopsis: "우주 정거장의 작은 빵집에서 펼쳐지는 힐링 드라마",
    panels,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PromoGoogleFlowBridge", () => {
  it("현재 생성 비용과 미확인 잔액을 표시하고 프롬프트 복사와 팩 저장을 지원한다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:flow-pack");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const onAttachPanel = vi.fn();
    render(
      <PromoGoogleFlowBridge
        project={makeProjectWithPanels(3)}
        hookArchetype="cliffhanger-0to3s"
        maxPanels={12}
        onAttachPanel={onAttachPanel}
      />,
    );

    const root = screen.getByTestId("promo-google-flow-bridge");
    const moodCard = within(root).getByTestId("flow-stage-mood-card");
    const moodImg = within(moodCard).getByRole("img");
    expect(moodImg.getAttribute("src")).toBe("/images/atelier-flow-promo-stage.webp");
    expect(moodImg.getAttribute("width")).toBe("1280");
    expect(moodImg.getAttribute("height")).toBe("720");

    expect(screen.getByTestId("flow-bridge-counts").textContent).toContain("샷 3개");
    expect(screen.getByTestId("flow-bridge-credits").textContent).toContain("예상 45 크레딧");
    expect(screen.getByTestId("flow-bridge-tier-badge").textContent).toContain("잔액 확인 필요");
    expect(screen.getByTestId("flow-bridge-overage-badge").textContent).toContain("잔액 미확인");
    expect(within(root).getByRole("heading", { name: "콘티로 예고편 만들기" })).toBeTruthy();
    expect(within(root).getByRole("link", { name: /Google AI 크레딧 내역/u }).getAttribute("href"))
      .toBe("https://one.google.com/ai/activity");

    // External Google Flow link uses https://flow.google.com, strict security attributes, and >= 44px hit target
    const flowLink = within(root).getByRole("link", { name: /Google Flow 열기/u });
    expect(flowLink.getAttribute("href")).toBe("https://flow.google.com");
    expect(flowLink.getAttribute("href")).toBe(GOOGLE_FLOW_URL);
    expect(flowLink.getAttribute("target")).toBe("_blank");
    expect(flowLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(flowLink.className).toContain("min-h-11");

    // External Google Vids link uses https://vids.new, strict security attributes, and >= 44px hit target
    const vidsLink = within(root).getByRole("link", { name: /Google Vids 열기/u });
    expect(vidsLink.getAttribute("href")).toBe("https://vids.new");
    expect(vidsLink.getAttribute("href")).toBe(GOOGLE_VIDS_URL);
    expect(vidsLink.getAttribute("target")).toBe("_blank");
    expect(vidsLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(vidsLink.className).toContain("min-h-11");
    expect(root.textContent).toContain("Google Vids에서 파일 > 다운로드 > MP4(.mp4)로 내려받은 영상도 바로 가져와 자막·콘티 컷에 연결할 수 있어요.");

    // 첫 클릭으로 영상만 재생하고, 닫으면 배경음까지 멈춘다.
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const sampleFold = within(root).getByTestId("promo-google-vids-sample-fold") as HTMLDetailsElement;
    expect(sampleFold.open).toBe(false);
    expect(sampleFold.querySelector("video")).toBeNull();
    expect(sampleFold.querySelector("audio")).toBeNull();
    sampleFold.open = true;
    fireEvent.click(within(sampleFold).getByRole("button", { name: /10초 미리보기 재생/u }));
    expect(playSpy).toHaveBeenCalledTimes(1);
    const sampleVideo = sampleFold.querySelector("video");
    expect(sampleVideo?.getAttribute("preload")).toBe("none");
    expect(sampleVideo?.getAttribute("src")).toBe("/brand/google-vids-walkthroughs/vids-promo-trailer-cut.mp4");
    expect(sampleVideo?.querySelectorAll("track")).toHaveLength(2);
    fireEvent.click(within(sampleFold).getByRole("button", { name: /작업 집중 배경음 열기/u }));
    const sampleAudio = sampleFold.querySelector("audio");
    expect(sampleAudio?.getAttribute("preload")).toBe("none");
    expect(sampleAudio?.getAttribute("src")).toBe("/audio/google-vids-lyria/lyria-trailer-opening-pulse.mp3");

    expect(playSpy).toHaveBeenCalledTimes(1);
    sampleFold.open = false;
    fireEvent(sampleFold, new Event("toggle"));
    expect(pauseSpy.mock.contexts).toContain(sampleVideo);
    expect(pauseSpy.mock.contexts).toContain(sampleAudio);
    fireEvent.click(within(sampleFold).getByRole("button", { name: /10초 미리보기 닫기/u }));
    expect(sampleFold.querySelector("video")).toBeNull();
    playSpy.mockRestore();
    pauseSpy.mockRestore();

    // 현재 모델과 장면별 제작 프롬프트를 표시한다.
    expect(screen.getByTestId("flow-bridge-models").textContent).toContain("Omni Flash 1.2 · Veo 3.1 Lite · Nano Banana 3");

    // 해상도 변경으로 예상 비용은 바뀌어도 잔액을 새로 추정하지 않는다.
    fireEvent.change(within(root).getByLabelText("Flow 영상 생성 모델"), {
      target: { value: "omni-flash-360p" },
    });
    expect(screen.getByTestId("flow-bridge-credits").textContent).toContain("예상 15 크레딧");
    expect(screen.getByTestId("flow-bridge-tier-badge").textContent).toContain("잔액 확인 필요");

    // Copy prompts
    fireEvent.click(within(root).getByRole("button", { name: /Flow 프롬프트 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    const copiedPayload = String(copyTextMock.mock.calls[0]?.[0] ?? "");
    expect(copiedPayload).toContain("은하수 레시피");
    expect(copiedPayload).toContain("Omni Flash 1.2 · Veo 3.1 Lite · Nano Banana 3");
    expect(copiedPayload).toContain("Check the Flow balance and cost before generating.");
    expect(within(root).getByRole("button", { name: /Flow 프롬프트 복사됨/u })).toBeTruthy();
    expect(within(root).getByRole("status").textContent).toContain("생성 전에 Flow에서 무료·구독 잔액");
    expect(within(root).getByRole("status").textContent).not.toContain("바로 생성");

    // Download JSON bundle
    fireEvent.click(within(root).getByRole("button", { name: /Ingredients 팩 JSON 저장/u }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Graceful fallback notice when clipboard copy fails
    copyTextMock.mockResolvedValueOnce(false);
    fireEvent.click(within(root).getByRole("button", { name: /Flow 프롬프트 복사/u }));
    await waitFor(() => {
      expect(within(root).getByRole("status").textContent).toContain("클립보드에 복사하지 못했어요");
    });

    // Atelier art direction lock defaults to enabled and updates prompt output when toggled
    const atelierCheckbox = within(root).getByRole("checkbox", {
      name: /아틀리에 톤 잠금/u,
    }) as HTMLInputElement;
    expect(atelierCheckbox.checked).toBe(true);
    fireEvent.click(atelierCheckbox);
    expect(atelierCheckbox.checked).toBe(false);
    fireEvent.click(within(root).getByRole("button", { name: /Flow 프롬프트 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(3));
    expect(String(copyTextMock.mock.calls[2]?.[0] ?? "")).toContain("Atelier Art Direction Lock: OFF");

    // 오래된 비공식 생성 명령을 앱에서 실행하거나 복사하지 않는다.
    expect(within(root).queryByTestId("flow-cli-disclosure")).toBeNull();
    expect(root.textContent).not.toMatch(/gflow|Veo 3.1 Fast|Veo 3.1 Quality/u);

    // Mood reference image hides cleanly on error without leaving a broken img node
    fireEvent.error(moodImg);
    expect(within(moodCard).queryByRole("img")).toBeNull();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("복사 완료 안내는 소진·부족 잔액과 미확인 생성 조건에서 생성을 보류한다", async () => {
    const project = makeProjectWithPanels(3);
    const props = { project, hookArchetype: "cliffhanger-0to3s" as const, maxPanels: 12, onAttachPanel: vi.fn() };
    const { rerender } = render(<PromoGoogleFlowBridge {...props} />);
    const root = screen.getByTestId("promo-google-flow-bridge");
    const disclosure = within(root).getByTestId("flow-ai-pro-ecosystem-disclosure");
    fireEvent.click(within(disclosure).getByText(/예고편 예산 짜기/u));
    fireEvent.change(within(disclosure).getByLabelText("현재 Google AI 구독"), { target: { value: "pro" } });
    const videoBalance = within(disclosure).getByLabelText("영상 잔여 크레딧");
    let copies = 0;
    const copyAndExpect = async (expected: string) => {
      fireEvent.click(within(root).getByRole("button", { name: /Flow 프롬프트 복사/u }));
      copies += 1;
      await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(copies));
      await waitFor(() => expect(within(root).getByRole("status").textContent).toContain(expected));
      expect(within(root).getByRole("status").textContent).not.toContain("바로 생성");
    };
    for (const balance of ["0", "20"]) {
      fireEvent.change(videoBalance, { target: { value: balance } });
      await copyAndExpect("입력한 영상 잔액이 부족하니 생성을 보류하세요");
    }
    fireEvent.change(videoBalance, { target: { value: "50" } });
    await copyAndExpect("생성 전에 Flow에서 무료·구독 잔액");
    rerender(<PromoGoogleFlowBridge {...props} project={{ ...project, ratio: "1:1" }} />);
    await copyAndExpect("생성 조건과 비용이 확인될 때까지 생성을 보류하세요");
  });

  it("keeps promo-studio.css select caret high-specificity override and atelier specular rim intact", () => {
    const promoCss = readFileSync(resolve(__dirname, "./promo-studio.css"), "utf8");
    expect(promoCss).toContain("box-shadow: var(--atelier-specular-top, none);");
    expect(promoCss).toContain(":root .promo-studio select:not([multiple]):not([size]):not([data-select-native])");
    expect(promoCss).toContain("background-position: right 12px center !important;");
    expect(promoCss).toContain("height: 44px; min-height: 44px; line-height: 1.25;");
    expect(promoCss).toContain("background-image: none !important;");
    expect(promoCss).not.toMatch(/\btransition\s*:\s*all\b/iu);
    expect(promoCss).not.toMatch(/(?<![-\w])backdrop-filter\s*:/iu);
  });

  it("validates imported Flow clips, renders preview + paired captions, and extracts a keyframe panel", () => {
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValueOnce("blob:flow-video")
      .mockReturnValueOnce("blob:flow-vtt-track")
      .mockReturnValueOnce("blob:flow-srt-download")
      .mockReturnValueOnce("blob:flow-vtt-download");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const onAttachPanel = vi.fn();
    render(
      <PromoGoogleFlowBridge
        project={makeProjectWithPanels(2)}
        hookArchetype="worldview-lore-reveal"
        maxPanels={12}
        onAttachPanel={onAttachPanel}
      />,
    );

    const fileInput = screen.getByLabelText("Flow 영상 불러오기 (MP4, WebM)");

    // 1. Reject unsupported file MIME with alert feedback
    const badFile = new File(["not-a-video"], "banner.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByRole("alert").textContent).toContain("MP4(video/mp4)");

    // 2. Reject oversized video (> 120MB)
    const oversizedFile = new File(["x"], "huge.mp4", { type: "video/mp4" });
    Object.defineProperty(oversizedFile, "size", { value: GOOGLE_FLOW_MAX_VIDEO_BYTES + 1024 });
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    expect(screen.getByRole("alert").textContent).toContain("120MB");

    // 3. Accept valid Flow MP4 render and hydrate video metadata
    const goodFile = new File(["fake-mp4-bytes"], "../renders/veo_shot_01.mp4", { type: "video/mp4" });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });
    expect(screen.queryByRole("alert")).toBeNull();
    const previewContainer = screen.getByTestId("flow-imported-preview");
    expect(previewContainer).toBeTruthy();
    expect(screen.getByTestId("flow-imported-name").textContent).toBe("veo_shot_01.mp4");

    const videoEl = previewContainer.querySelector("video");
    expect(videoEl).toBeTruthy();
    if (videoEl) {
      Object.defineProperty(videoEl, "duration", { value: 14.8, configurable: true });
      Object.defineProperty(videoEl, "videoWidth", { value: 1080, configurable: true });
      Object.defineProperty(videoEl, "videoHeight", { value: 1920, configurable: true });
      fireEvent.loadedMetadata(videoEl);
    }
    expect(within(previewContainer).getByText("14.8초")).toBeTruthy();
    expect(within(previewContainer).getByText("1080×1920")).toBeTruthy();

    // 4. Extract keyframe as panel (uses safe fallback PNG in jsdom)
    fireEvent.click(screen.getByRole("button", { name: /대표 프레임을 컷으로 추가/u }));
    expect(onAttachPanel).toHaveBeenCalledTimes(1);
    const attachedPanel = onAttachPanel.mock.calls[0]?.[0] as PromoPanel;
    expect(attachedPanel.id.startsWith("flow-")).toBe(true);
    expect(attachedPanel.src.startsWith("data:image/png;base64,")).toBe(true);

    // 5. Download paired SRT and VTT captions
    fireEvent.click(screen.getByRole("button", { name: /연동 자막 SRT 저장/u }));
    fireEvent.click(screen.getByRole("button", { name: /연동 자막 VTT 저장/u }));
    expect(clickSpy).toHaveBeenCalledTimes(2);

    // 6. Close clip preview cleanly
    fireEvent.click(screen.getByRole("button", { name: /영상 닫기/u }));
    expect(screen.queryByTestId("flow-imported-preview")).toBeNull();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("disables extracting keyframes when the project has reached its max panel cap", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:flow-cap");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <PromoGoogleFlowBridge
        project={makeProjectWithPanels(6)}
        hookArchetype="action-beat-drop"
        maxPanels={6}
        onAttachPanel={vi.fn()}
      />,
    );

    const fileInput = screen.getByLabelText("Flow 영상 불러오기 (MP4, WebM)");
    fireEvent.change(fileInput, {
      target: { files: [new File(["video"], "clip.webm", { type: "video/webm" })] },
    });

    const extractBtn = screen.getByRole("button", { name: /대표 프레임을 컷으로 추가/u });
    expect(extractBtn.hasAttribute("disabled")).toBe(true);

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
  });
});

describe("StudioPromoPage Google Flow bridge wiring", () => {
  it("mounts the Google Flow bridge inside StudioPromoPage and supports undo after attaching a Flow keyframe", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:page-flow");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <StudioPromoPage />
      </MemoryRouter>,
    );

    // 같은 Suspense 경계의 카드뉴스 도구까지 지연 로딩한 뒤 연결 동작을 검증한다.
    const bridge = await screen.findByTestId("promo-google-flow-bridge", {}, { timeout: 5_000 });
    expect(bridge).toBeTruthy();
    expect(screen.getByText("0 / 12컷")).toBeTruthy();

    const fileInput = within(bridge).getByLabelText("Flow 영상 불러오기 (MP4, WebM)");
    fireEvent.change(fileInput, {
      target: { files: [new File(["mp4-data"], "flow-opener.mp4", { type: "video/mp4" })] },
    });

    fireEvent.click(within(bridge).getByRole("button", { name: /대표 프레임을 컷으로 추가/u }));
    expect(screen.getByText("1 / 12컷")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    expect(screen.getByText("0 / 12컷")).toBeTruthy();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
  });
});
