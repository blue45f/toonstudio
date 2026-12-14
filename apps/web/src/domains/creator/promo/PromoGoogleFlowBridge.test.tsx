// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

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
  it("shows shot/ingredients/credit counts, switches credit tiers, copies prompts, and exports JSON pack", async () => {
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
    expect(screen.getByTestId("flow-bridge-credits").textContent).toContain("예상 15 크레딧");
    expect(screen.getByTestId("flow-bridge-tier-badge").textContent).toContain("일일 지급량 기준");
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

    // Progressive disclosure exposes Veo 3.1 / Nano Banana / Gemini Omni stack & active 2026-12 model guidance
    expect(screen.getByTestId("flow-bridge-models").textContent).toContain("Veo 3.1 · Nano Banana · Gemini Omni");
    expect(screen.getByTestId("flow-bridge-models").textContent).not.toMatch(/Veo 3\.1 Fast|Veo 3\.1 Quality/u);

    // Switching to Omni 1.2 Flash 720p (18 credits/shot -> 54 credits) shows the estimated shortfall
    fireEvent.change(within(root).getByLabelText("Flow 영상 크레딧 계산 기준"), {
      target: { value: "omni-1-2-flash" },
    });
    expect(screen.getByTestId("flow-bridge-credits").textContent).toContain("예상 54 크레딧");
    expect(screen.getByTestId("flow-bridge-tier-badge").textContent).toContain("일일 지급량보다 4크레딧 많음");

    // Copy prompts
    fireEvent.click(within(root).getByRole("button", { name: /Flow 프롬프트 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    const copiedPayload = String(copyTextMock.mock.calls[0]?.[0] ?? "");
    expect(copiedPayload).toContain("은하수 레시피");
    expect(copiedPayload).toContain("Veo 3.1 · Nano Banana · Gemini Omni");
    expect(copiedPayload).toContain("Check the Flow balance and cost before generating.");
    expect(within(root).getByRole("button", { name: /Flow 프롬프트 복사됨/u })).toBeTruthy();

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

    // Collapsible gflow CLI disclosure renders credits/character/image commands and copies them
    const cliDisclosure = within(root).getByTestId("flow-cli-disclosure") as HTMLDetailsElement;
    expect(cliDisclosure.open).toBe(false);
    const cliSummary = within(cliDisclosure).getByText("gflow 연결과 명령 예시");
    fireEvent.click(cliSummary);
    expect(within(cliDisclosure).getByTestId("flow-cli-budget-note").textContent).toContain(
      "복사한 예시는 잔액만 조회해요.",
    );
    expect(cliDisclosure.querySelector(".atelier-surface-card.ink-frame")).not.toBeNull();
    expect(within(cliDisclosure).getByTestId("flow-cli-auth-notice").textContent).toContain("gflow auth login");
    expect(within(cliDisclosure).getByTestId("flow-cli-auth-notice").textContent).not.toContain("0건");
    expect(cliDisclosure.textContent).toContain("toonstudio design-tools --check flow-credits");
    expect(cliDisclosure.textContent).toContain("gflow character create");
    expect(cliDisclosure.textContent).toContain("gflow image gen");
    expect(cliDisclosure.textContent).toContain("gflow data download");

    fireEvent.click(within(cliDisclosure).getByRole("button", { name: /명령 예시 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(4));
    expect(String(copyTextMock.mock.calls[3]?.[0] ?? "")).toContain("toonstudio design-tools --check flow-credits");
    const cliText = String(copyTextMock.mock.calls[3]?.[0] ?? "");
    expect(cliText).toContain("# gflow data download");
    expect(cliText).toContain("# gflow video r2v --model 'omni-1.2-flash'");
    expect(cliText).toContain("# gflow video upscale");
    expect(cliText).not.toMatch(/veo-3\.1-(?:fast|quality)|imagen4/u);
    expect(cliText.split("\n").filter((line) => !line.startsWith("# "))).toEqual([
      "toonstudio design-tools --check flow-credits",
    ]);
    expect(within(cliDisclosure).getByRole("button", { name: /명령 예시 복사됨/u })).toBeTruthy();

    // Mood reference image hides cleanly on error without leaving a broken img node
    fireEvent.error(moodImg);
    expect(within(moodCard).queryByRole("img")).toBeNull();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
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

    const bridge = await screen.findByTestId("promo-google-flow-bridge", {}, { timeout: 5000 });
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
