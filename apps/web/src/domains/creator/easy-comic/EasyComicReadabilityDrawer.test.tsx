// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";

import { createStarterEasyComicProject } from "./easy-comic-director";
import { NO_GEMINI_KEY_NOTICE_KO } from "./easy-comic-readability-qa";
import { EasyComicPanelCanvas } from "./EasyComicPanelCanvas";
import { EasyComicReadabilityDrawer } from "./EasyComicReadabilityDrawer";

afterEach(() => {
  cleanup();
  lockUserAi();
  resetFreeAiRuntimeBudget();
  vi.restoreAllMocks();
});

describe("EasyComicReadabilityDrawer (컷 가독성 사전 점검 서랍)", () => {
  it("기본 접힘 상태로 렌더되고 얼굴 겹침 이슈 발견 시 원클릭 자동 다듬기가 onUpdateBubble을 호출한다", () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const collidedPanel = {
      ...project.panels[0]!,
      shotAngle: "closeup" as const,
      bubble: { ...project.panels[0]!.bubble, speakerSlot: "left" as const, offsetX: 0, offsetY: 140 },
    };
    const onUpdateBubble = vi.fn();
    const onAutoFixApplied = vi.fn();

    render(
      <MemoryRouter>
        <EasyComicReadabilityDrawer
          panel={collidedPanel}
          panelIndex={0}
          characters={project.characters}
          formatId="four-cut-grid"
          onUpdateBubble={onUpdateBubble}
          onAutoFixApplied={onAutoFixApplied}
        />
      </MemoryRouter>,
    );

    const drawer = screen.getByTestId("easy-comic-readability-drawer") as HTMLDetailsElement;
    expect(drawer.open).toBe(false);
    expect(screen.getByTestId("easy-comic-readability-badge").textContent).toMatch(/이슈 [1-9]\d*건/u);

    // 서랍 열기 -> 이슈 목록, 자동 다듬기, AI 설정 안내 확인
    fireEvent.click(drawer.querySelector("summary")!);
    expect(screen.getByTestId("easy-comic-readability-issues").textContent).toContain("말풍선이 인물 얼굴을 가림");
    expect(screen.getByTestId("easy-comic-readability-ai-notice").textContent).toBe(NO_GEMINI_KEY_NOTICE_KO);
    expect(screen.getByRole("link", { name: /AI 설정\(\/studio\/ai-lab\) 열기/ }).getAttribute("href")).toBe("/studio/ai-lab");

    fireEvent.click(screen.getByTestId("easy-comic-readability-autofix-btn"));
    expect(onUpdateBubble).toHaveBeenCalledTimes(1);
    const patch = onUpdateBubble.mock.calls[0]?.[0] as { offsetX: number; offsetY: number };
    expect(patch.offsetY).toBeLessThan(140);
    expect(onAutoFixApplied).toHaveBeenCalledTimes(1);
  });

  it("본인 무료 Gemini 키가 연결된 경우 심화 비전 점검 버튼이 활성화되고 결과를 표시한다", async () => {
    setUserAiConfiguration({
      ...structuredClone(EMPTY_AI_CONFIGURATION),
      connections: [
        {
          id: "quick-gemini",
          label: "Google Gemini",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
          apiKey: "AIzaSyDrawerFreeKeyExample0000000001",
          textModel: "gemini-2.5-flash",
          imageModel: "",
          imageGenerationPath: "/images/generations",
          imageEditPath: "/images/edits",
          chatCompletionsPath: "/chat/completions",
          costPolicy: "provider-free-tier",
          enabled: true,
          priority: 100,
        },
      ],
      assignments: { text: "quick-gemini", image: null, inference: null, "three-d": null },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summaryKo: "말풍선 위치가 인물 시선과 자연스럽게 이어져요.",
                        suggestionsKo: ["대사 호흡이 모바일 컷에 알맞아요."],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const project = createStarterEasyComicProject("four-cut-grid");
    render(
      <EasyComicReadabilityDrawer
        panel={project.panels[2]!}
        panelIndex={2}
        characters={project.characters}
        formatId="four-cut-grid"
        onUpdateBubble={vi.fn()}
      />,
    );

    expect(screen.getByTestId("easy-comic-readability-badge").textContent).toBe("이슈 0건 · 통과");
    const visionBtn = screen.getByTestId("easy-comic-readability-vision-btn");
    fireEvent.click(visionBtn);

    await waitFor(() => {
      expect(screen.getByTestId("easy-comic-readability-vision-result").textContent).toContain(
        "말풍선 위치가 인물 시선과 자연스럽게 이어져요.",
      );
    });
  });

  it("9:16 세로 크롭 안전선 토글과 클릭 가능한 리뷰 핀 선택이 캔버스 오버레이와 동기화된다", () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const onQaOverlayChange = vi.fn();
    const onSelectQaPin = vi.fn();

    render(
      <MemoryRouter>
        <EasyComicReadabilityDrawer
          panel={project.panels[0]!}
          panelIndex={0}
          characters={project.characters}
          formatId="four-cut-grid"
          onUpdateBubble={vi.fn()}
          onQaOverlayChange={onQaOverlayChange}
        />
      </MemoryRouter>,
    );

    const cropToggle = screen.getByTestId("easy-comic-readability-crop9x16-toggle");
    expect(cropToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(cropToggle);
    expect(cropToggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("easy-comic-readability-pin-local-crop-9x16-bubble")).toBeTruthy();

    fireEvent.click(screen.getByTestId("easy-comic-readability-pin-local-crop-9x16-bubble"));
    expect(screen.getByTestId("easy-comic-readability-active-pin-fix").textContent).toContain("중앙 9:16 안전선");
    expect(onQaOverlayChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ showCrop9x16Guide: true }),
    );

    cleanup();
    const samplePin = {
      id: "local-crop-9x16-bubble",
      xPct: 24,
      yPct: 20,
      category: "crop-9x16" as const,
      severity: "error" as const,
      titleKo: "9:16 안전선 밖 말풍선",
      fixKo: "중앙 안전선 안으로 옮겨 주세요.",
    };
    render(
      <EasyComicPanelCanvas
        editing
        panels={project.panels}
        characters={project.characters}
        formatId="four-cut-grid"
        previewMode="grid"
        selectedIndex={0}
        onSelectPanel={vi.fn()}
        onNudgeBubble={vi.fn()}
        qaPins={[samplePin]}
        activeQaPinId={samplePin.id}
        showCrop9x16Guide
        onSelectQaPin={onSelectQaPin}
      />,
    );

    const cropOverlay = screen.getByTestId("easy-comic-crop-9x16-overlay");
    // 420×330 source: retained width is 330 × 9/16 = 185.625px.
    expect(Number(cropOverlay.querySelector("rect")?.getAttribute("width"))).toBeCloseTo((420 - 330 * 9 / 16) / 2, 5);
    const canvasPin = screen.getByTestId("easy-comic-canvas-pin-local-crop-9x16-bubble");
    expect(canvasPin.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(canvasPin);
    expect(onSelectQaPin).toHaveBeenCalledWith("local-crop-9x16-bubble");
  });

  it("외부 PNG 컷 이미지를 업로드해 미리보기·번호 핀·수정 제안을 인터랙티브하게 확인한다", async () => {
    setUserAiConfiguration({
      ...structuredClone(EMPTY_AI_CONFIGURATION),
      connections: [
        {
          id: "quick-gemini",
          label: "Google Gemini",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
          apiKey: "AIzaSyDrawerUploadFreeKeyExample000001",
          textModel: "gemini-2.5-flash",
          imageModel: "",
          imageGenerationPath: "/images/generations",
          imageEditPath: "/images/edits",
          chatCompletionsPath: "/chat/completions",
          costPolicy: "provider-free-tier",
          enabled: true,
          priority: 100,
        },
      ],
      assignments: { text: "quick-gemini", image: null, inference: null, "three-d": null },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summaryKo: "외부 컷 상단 말풍선 오탈자와 대비를 손보면 좋아요.",
                        eyeFlowScore: 79,
                        crop9x16Safe: true,
                        pins: [
                          {
                            id: "typo-1",
                            xPct: 48,
                            yPct: 22,
                            category: "typo",
                            severity: "warn",
                            titleKo: "문장부호 띄어쓰기",
                            fixKo: "물음표 앞 공백을 지워 주세요.",
                          },
                          {
                            id: "contrast-2",
                            xPct: 60,
                            yPct: 72,
                            category: "contrast",
                            severity: "info",
                            titleKo: "하단 대사 대비 보강",
                            fixKo: "말풍선 테두리를 조금 더 선명하게 유지해 주세요.",
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const project = createStarterEasyComicProject("four-cut-grid");
    render(
      <EasyComicReadabilityDrawer
        panel={project.panels[2]!}
        panelIndex={2}
        characters={project.characters}
        formatId="four-cut-grid"
        onUpdateBubble={vi.fn()}
      />,
    );

    const uploadInput = screen.getByTestId("easy-comic-readability-upload-input") as HTMLInputElement;
    const pngFile = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "scene-05.png", { type: "image/png" });
    fireEvent.change(uploadInput, { target: { files: [pngFile] } });

    const previewContainer = screen.getByTestId("easy-comic-readability-upload-preview");
    expect(previewContainer.textContent).toContain("scene-05.png");
    expect(previewContainer.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByTestId("easy-comic-readability-upload-vision-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("easy-comic-readability-upload-result").textContent).toContain(
        "외부 컷 상단 말풍선 오탈자와 대비를 손보면 좋아요.",
      );
    });

    const secondPin = screen.getByTestId("easy-comic-upload-pin-upload-gemini-contrast-2");
    fireEvent.click(secondPin);
    expect(secondPin.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("easy-comic-upload-active-pin-fix").textContent).toContain("말풍선 테두리를 조금 더 선명하게");
  });

  it("SVG 업로드는 차단하고 안내 오류를 표시하며 blob URL을 생성하지 않는다", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL");
    const project = createStarterEasyComicProject("four-cut-grid");

    render(
      <EasyComicReadabilityDrawer
        panel={project.panels[0]!}
        panelIndex={0}
        characters={project.characters}
        formatId="four-cut-grid"
        onUpdateBubble={vi.fn()}
      />,
    );

    const uploadInput = screen.getByTestId("easy-comic-readability-upload-input") as HTMLInputElement;
    const svgFile = new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "malicious.svg", {
      type: "image/svg+xml",
    });
    fireEvent.change(uploadInput, { target: { files: [svgFile] } });

    expect(screen.getByTestId("easy-comic-readability-upload-error").textContent).toContain(
      "PNG, WebP, JPEG 래스터 이미지만 올릴 수 있어요.",
    );
    expect(screen.queryByTestId("easy-comic-readability-upload-preview")).toBeNull();
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
  });

  it.each([
    {width: 320, height: 180, x: 34.1796875, y: 0, safeW: 31.640625, safeH: 100},
    {width: 400, height: 1000, x: 0, y: 14.444444444, safeW: 100, safeH: 71.111111111},
  ])("래스터 미리보기 $width×$height 는 실제 이미지 위치에 9:16 안내를 렌더링한다", async ({width, height, x, y, safeW, safeH}) => {
    const closeBitmap = vi.fn();
    const drawImage = vi.fn();
    const clearRect = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width, height, close: closeBitmap }) as unknown as ImageBitmap),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      (() => ({ drawImage, clearRect })) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    );
    const project = createStarterEasyComicProject("four-cut-grid");

    try {
      render(
        <EasyComicReadabilityDrawer
          panel={project.panels[0]!}
          panelIndex={0}
          characters={project.characters}
          formatId="four-cut-grid"
          onUpdateBubble={vi.fn()}
        />,
      );

      const uploadInput = screen.getByTestId("easy-comic-readability-upload-input") as HTMLInputElement;
      const pngFile = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "scene-canvas.png", {
        type: "image/png",
      });
      fireEvent.change(uploadInput, { target: { files: [pngFile] } });

      await waitFor(() => {
        const previewCanvas = screen.getByRole("img", { name: "업로드한 컷 미리보기 — scene-canvas.png" });
        expect(previewCanvas.tagName).toBe("CANVAS");
      });
      expect(screen.getByTestId("easy-comic-readability-upload-preview").querySelector("img")).toBeNull();
      expect(closeBitmap).toHaveBeenCalledTimes(1);
      expect(drawImage).toHaveBeenCalled();
      fireEvent.click(screen.getByTestId("easy-comic-readability-crop9x16-toggle"));
      const guide = screen.getByTestId("easy-comic-upload-crop-guide");
      expect(parseFloat(guide.style.left)).toBeCloseTo(x, 3);
      expect(parseFloat(guide.style.top)).toBeCloseTo(y, 3);
      expect(parseFloat(guide.style.width)).toBeCloseTo(safeW, 3);
      expect(parseFloat(guide.style.height)).toBeCloseTo(safeH, 3);
      expect(guide.parentElement).toBe(screen.getByRole("img", {name: "업로드한 컷 미리보기 — scene-canvas.png"}).parentElement);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
