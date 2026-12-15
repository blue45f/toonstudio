// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "../editorial-remix/pacing/spark-pace-motion-bridge";
import type { EpisodeCutInput } from "../publishing/platform-preflight/platform-publishing-specs";
import { StudioPublishingPreflightPanel } from "../publishing/platform-preflight/StudioPublishingPreflightPanel";
import {
  auditDialogueReviewKoreanMtpe,
  auditEpisodeCutsKoreanLetteringPreflight,
  buildStoryEditorKoreanEditorialDrafts,
} from "./lettering-korean-mtpe-preflight";
import { SOURCE_LOCALE } from "./studio-dialogue-source-locale";
import { StudioDialogueReviewSection } from "./StudioDialogueReviewSection";
import { StudioStoryEditorSurface } from "./StudioStoryEditorSurface";

beforeEach(() => {
  window.sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
});

afterEach(cleanup);

describe("Lettering · MTPE Review · Publishing Preflight × Korean Editorial Gate", () => {
  it("flags missing source LOCK tokens ({{user}}, $29) and stages MTPE Korean drafts in StudioDialogueReviewSection", () => {
    const pages = [
      {
        id: "p1",
        elements: [
          {
            id: "el-1",
            type: "bubble" as const,
            text: "Hello {{user}}, can you send $29 by 2026-12-05?",
          },
        ],
        dialogueI18n: {
          "el-1": {
            [SOURCE_LOCALE]: "Hello {{user}}, can you send $29 by 2026-12-05?",
            "ko-KR": "안녕하세요, 2026-12-05까지 보내주실 수 있으신가요?",
          },
        },
      },
    ];

    const onTextChange = vi.fn();
    render(
      <StudioDialogueReviewSection
        pages={pages}
        activeLocale="ko-KR"
        availableLocales={["ko-KR"]}
        glossary=""
        onTextChange={onTextChange}
        onStatusChange={() => {}}
      />,
    );

    expect(screen.getByTestId("dialogue-review-ko-mtpe-banner")).toBeTruthy();
    const lockWarn = screen.getByTestId("dialogue-review-lock-warning-el-1").textContent ?? "";
    expect(lockWarn).toContain("{{user}}");
    expect(lockWarn).toContain("$29");

    fireEvent.click(screen.getByTestId("dialogue-review-apply-ko-mtpe-drafts"));
    expect(onTextChange).not.toHaveBeenCalled();
    const textarea = screen.getByLabelText("1페이지 대사 번역") as HTMLTextAreaElement;
    expect(textarea.value).toContain("보내주실 수 있을까요?");
  });

  it("stages non-destructive Korean editorial drafts and counts 390px crowded bubbles in StudioStoryEditorSurface", () => {
    const pages = [
      {
        id: "page-1",
        elements: [
          {
            id: "nar-1",
            type: "text" as const,
            text: "결론적으로, 왕국은 70컷 전쟁에서의 결정을 내렸고, API이 연결된 성문을 열었다.",
          },
          {
            id: "bub-1",
            type: "bubble" as const,
            text: "몇일 동안 소식이 안되서 걱정했잖아! 지금 당장 열세 번째 우체국 지하 비밀 통로로 내려가야만 살아남을 수 있어.",
          },
        ],
      },
    ];

    const onSaveDrafts = vi.fn(() => ({ pages, applied: [], conflicts: [], changedPageIds: [] }));
    render(
      <StudioStoryEditorSurface
        pages={pages}
        currentPageId="page-1"
        selectedId={null}
        onClose={() => {}}
        onSelectElement={() => {}}
        onSaveDrafts={onSaveDrafts}
      />,
    );

    expect(screen.getByTestId("story-editor-crowded-bubble-badge").textContent).toContain("1개");
    fireEvent.click(screen.getByTestId("story-editor-apply-korean-ortho-drafts"));
    expect(onSaveDrafts).not.toHaveBeenCalled();

    const narArea = screen.getByLabelText("1페이지 1번째 대사 편집") as HTMLTextAreaElement;
    const bubArea = screen.getByLabelText("1페이지 2번째 대사 편집") as HTMLTextAreaElement;
    expect(narArea.value).toContain("결정했고");
    expect(narArea.value).toContain("API가");
    expect(bubArea.value).toContain("며칠 동안");
    expect(bubArea.value).toContain("안 돼서");
  });

  it("renders Korean lettering & 390px preflight card inside StudioPublishingPreflightPanel with 1-click preview fix", () => {
    const cuts: readonly EpisodeCutInput[] = [
      {
        cutId: "c1",
        order: 1,
        widthPx: 800,
        heightPx: 1200,
        estimatedBytes: 240_000,
        format: "jpg",
        colorProfile: "sRGB",
        dpi: 72,
        caption: "결론적으로, 북부 원정대는 새벽 안개가 자욱한 협곡에서의 결정을 내렸고, 대원들의 컨텐츠 탐사 기록을 성벽 아래 온전히 남겼다.",
        balloons: [
          {
            id: "b1",
            text: "몇일 동안 API이 응답하지 않았어. 지금 바로 중앙 관제탑 최상층까지 뛰어올라가서 봉인 장치를 직접 해제해야만 해!",
            x: 90,
            y: 120,
            width: 300,
            height: 110,
          },
        ],
        emotionIntensity: 75,
        actionIntensity: 65,
        blankGapBelowPx: 120,
      },
    ];

    const directAudit = auditEpisodeCutsKoreanLetteringPreflight(cuts);
    expect(directAudit.captionHumanizerCount).toBeGreaterThan(0);
    expect(directAudit.orthographyAndJosaCount).toBeGreaterThan(0);
    expect(directAudit.crowdedBalloonCount).toBe(1);

    render(<StudioPublishingPreflightPanel initialCuts={cuts} />);
    expect(screen.getByTestId("ppf-korean-lettering-editorial-card")).toBeTruthy();
    expect(screen.getByTestId("ppf-korean-lettering-status").textContent).toContain("교열 권고");

    fireEvent.click(screen.getByTestId("ppf-ko-toggle-editorial-fix"));
    expect(screen.getByTestId("ppf-korean-lettering-status").textContent).toContain("통과");

    // 390px 과밀 말풍선이 남아 있으므로 5-Lens 펀치업 브리지 전송 버튼이 노출되고 실제 Pace 핸드오프를 발행한다
    fireEvent.click(screen.getByTestId("ppf-ko-send-fresh-ideas-punchup-btn"));
    const envelope = loadFreshIdeasBridgeEnvelope();
    expect(envelope.paceHandoff).not.toBeNull();
    expect(envelope.paceHandoff?.bottleneckStageId).toBe("lettering");
    expect(envelope.paceHandoff?.sourceContentKo).toContain("과밀 말풍선");
    expect(screen.getByTestId("ppf-ko-fresh-ideas-punchup-notice").textContent).toContain(
      "5-Lens 펀치업 브리지로 보냈어요",
    );

    expect(auditDialogueReviewKoreanMtpe([], new Map()).improvableRowCount).toBe(0);
    expect(buildStoryEditorKoreanEditorialDrafts([], {}).actionableCount).toBe(0);
  });
});
