// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { DEFAULT_CAPTION_STYLE, type CaptionStyle } from "./motion-webtoon-captions";
import type { MotionEpisode } from "./motion-webtoon-model";
import { MotionWebtoonCaptionImportBar } from "./MotionWebtoonCaptionImportBar";
import { MotionWebtoonCaptionPanel } from "./MotionWebtoonCaptionPanel";

function makeEpisode(withDialogue = true): MotionEpisode {
  return {
    id: "ep-import-ui",
    titleKo: "자막 테스트 회차",
    titleEn: "Subtitle Test Episode",
    characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "data:image/png;base64,AAA",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: { cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.5 },
        transitionIn: "fade",
        bgm: { sceneMood: "daily", crossfadeSeconds: 2 },
        dialogues: withDialogue
          ? [{ id: "dlg-1", text: "원본 첫 대사", characterId: "char-1", startOffsetSeconds: 1 }]
          : [],
      },
    ],
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("MotionWebtoonCaptionImportBar & Panel integration", () => {
  it("WebVTT 파일을 업로드하면 대사·화자·상단 위치를 반영하고 1클릭 되돌리기로 복원한다", async () => {
    function Harness() {
      const [episode, setEpisode] = useState<MotionEpisode>(() => makeEpisode(true));
      const [style, setStyle] = useState<CaptionStyle>(DEFAULT_CAPTION_STYLE);
      return (
        <MotionWebtoonCaptionPanel
          episode={episode}
          onEpisodeChange={setEpisode}
          style={style}
          onStyleChange={setStyle}
          aspectRatio="9:16"
        />
      );
    }

    render(<Harness />);
    expect(screen.getByDisplayValue("원본 첫 대사")).toBeTruthy();
    expect(
      (screen.getByTestId("mw-caption-position-select") as HTMLSelectElement).value,
    ).toBe("bottom");

    const vttContent = [
      "WEBVTT",
      "",
      "00:00:01.200 --> 00:00:05.000 line:14%",
      "<v 안내원>번역 검수를 마친 새 대사!</v>",
    ].join("\n");
    const vttFile = new File([vttContent], "translated.vtt", { type: "text/vtt" });
    const fileInput = screen.getByTestId("mw-caption-import-file-input") as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [vttFile] } });

    await waitFor(() => {
      expect(screen.getByDisplayValue("번역 검수를 마친 새 대사!")).toBeTruthy();
    });
    expect(
      (screen.getByTestId("mw-caption-position-select") as HTMLSelectElement).value,
    ).toBe("top");
    expect(screen.getByTestId("mw-caption-import-status").textContent).toContain(
      "신규 화자 1명 등록",
    );

    fireEvent.click(screen.getByTestId("mw-caption-import-undo-btn"));
    expect(screen.getByDisplayValue("원본 첫 대사")).toBeTruthy();
    expect(
      (screen.getByTestId("mw-caption-position-select") as HTMLSelectElement).value,
    ).toBe("bottom");
  });

  it("대사가 없던 빈 컷 회차에서도 SRT 붙여넣기로 즉시 자막 트랙을 생성한다", () => {
    function EmptyDialogueHarness() {
      const [episode, setEpisode] = useState<MotionEpisode>(() => makeEpisode(false));
      return <MotionWebtoonCaptionPanel episode={episode} onEpisodeChange={setEpisode} />;
    }

    render(<EmptyDialogueHarness />);
    expect(screen.getByText("대사가 있는 컷이 없어 자막을 만들 수 없어요.")).toBeTruthy();

    const textarea = screen.getByTestId("mw-caption-paste-textarea") as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: {
        value: "1\n00:00:00,800 --> 00:00:04,200\n주인공: 빈 회차에 바로 채운 자막",
      },
    });
    fireEvent.click(screen.getByTestId("mw-caption-paste-apply-btn"));

    expect(screen.getByDisplayValue("빈 회차에 바로 채운 자막")).toBeTruthy();
    expect(textarea.value).toBe("");
  });

  it("유효하지 않은 자막 텍스트는 오류 알림을 띄우고 영문 모드에서 한글 잔존이 없다", () => {
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    const { container } = render(
      <MotionWebtoonCaptionImportBar
        episode={makeEpisode(true)}
        style={DEFAULT_CAPTION_STYLE}
        onApplyImport={() => {}}
      />,
    );

    const textarea = screen.getByTestId("mw-caption-paste-textarea") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "not a subtitle file" } });
    fireEvent.click(screen.getByTestId("mw-caption-paste-apply-btn"));

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("No valid SRT or WebVTT");

    const allVisibleAndAttrs = [
      container.textContent ?? "",
      textarea.getAttribute("placeholder") ?? "",
      textarea.getAttribute("aria-label") ?? "",
    ].join(" ");
    expect(/[가-힣]/u.test(allVisibleAndAttrs)).toBe(false);
  });
});
