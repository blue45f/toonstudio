// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

import { MotionInteractiveDirectorPanel } from "./MotionInteractiveDirectorPanel";
import { MotionWebtoonPage } from "./MotionWebtoonPage";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionEpisode,
} from "./motion-webtoon-model";

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function makeEpisode(): MotionEpisode {
  return {
    id: "ep-panel-test",
    titleKo: "빗속의 갈림길",
    titleEn: "Crossroads in Rain",
    characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "/sample-1.webp",
        altKo: "빗소리 내리는 옥상",
        altEn: "Rainy rooftop",
        direction: { ...defaultCutDirection(), durationSeconds: 6, intensity: 0.6 },
        transitionIn: "fade",
        bgm: { ...defaultCutBgmCue(), sceneMood: "romance" },
        dialogues: [
          { id: "d1", characterId: "char-1", startOffsetSeconds: 0.5, text: "두근거려… 빗소리 너머로 종소리가 들려." },
        ],
      },
      {
        id: "cut-2",
        imageUrl: "/sample-2.webp",
        altKo: "충격의 문",
        altEn: "Impact door",
        direction: { ...defaultCutDirection(), cameraMove: "shake", durationSeconds: 5, intensity: 0.9 },
        transitionIn: "flash",
        bgm: { ...defaultCutBgmCue(), sceneMood: "battle" },
        dialogues: [
          { id: "d2", characterId: "char-1", startOffsetSeconds: 0.3, text: "콰앙! 조심해, 심장박동이 멈추지 않아!" },
        ],
      },
    ],
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  window.history.replaceState(null, "", "/studio/motion-webtoon");
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  window.history.replaceState(null, "", "/studio/motion-webtoon");
});

describe("MotionInteractiveDirectorPanel", () => {
  it("오디오 무드·SFX 탭에서 BPM·무드·SFX 큐를 표시하고 JSON/WebVTT 내보내기를 실행한다", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:interactive-audio");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

    render(<MotionInteractiveDirectorPanel episode={makeEpisode()} />);

    const details = screen.getByTestId("motion-interactive-director-details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    fireEvent.click(details.querySelector("summary")!);
    expect(details.open).toBe(true);

    // 44px 터치 타깃 & 유료 초과 과금 차단 배지 확인
    const panel = screen.getByTestId("motion-interactive-director-panel");
    for (const button of Array.from(panel.querySelectorAll("button"))) {
      expect(button.className).toContain("min-h-11");
    }
    expect(screen.getByTestId("interactive-director-overage-badge").textContent).toContain("유료 초과 과금 차단");

    // 컷 1: 두근·빗소리·종소리 매칭 확인
    expect(screen.getByTestId("audio-matched-bpm").textContent).toContain("BPM");
    expect(screen.getByTestId("audio-sfx-cue-heartbeat-soft")).toBeTruthy();
    expect(screen.getByTestId("audio-sfx-cue-rain-ambience")).toBeTruthy();
    expect(screen.getByTestId("audio-sfx-cue-bell-chime")).toBeTruthy();

    // 컷 2 전환: 콰앙!·심장박동 매칭 확인
    fireEvent.click(screen.getByTestId("audio-cut-select-1"));
    expect(screen.getByTestId("audio-sfx-cue-heavy-impact")).toBeTruthy();
    expect(screen.getByTestId("audio-sfx-cue-heartbeat-pulse")).toBeTruthy();

    // JSON / WebVTT 내보내기 및 복사
    fireEvent.click(screen.getByTestId("audio-export-json"));
    fireEvent.click(screen.getByTestId("audio-export-vtt"));
    expect(createObjectURL).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId("audio-copy-json"));
    await waitFor(() => expect(copyText).toHaveBeenCalledTimes(1));

    // localStorage 쓰기·외부 API 호출 0건
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("다국어 더빙 탭에서 한국어/English/日本語를 전환하고 paidOverageBlocked:true 큐시트를 복사한다", async () => {
    render(<MotionInteractiveDirectorPanel episode={makeEpisode()} defaultOpen />);

    fireEvent.click(screen.getByTestId("director-tab-dubbing"));
    expect(screen.getByTestId("director-tabpanel-dubbing")).toBeTruthy();
    expect(screen.getByTestId("dubbing-provider-gemini-tts")).toBeTruthy();
    expect(screen.getByTestId("dubbing-provider-deepgram")).toBeTruthy();
    expect(screen.getByTestId("dubbing-provider-elevenlabs")).toBeTruthy();

    // English 전환
    fireEvent.click(screen.getByTestId("dubbing-locale-en"));
    expect(screen.getByTestId("dubbing-locale-en").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("dubbing-webvtt-preview").textContent).toContain("<v Hero>");

    // 日本語 전환
    fireEvent.click(screen.getByTestId("dubbing-locale-ja"));
    expect(screen.getByTestId("dubbing-locale-ja").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("dubbing-webvtt-preview").textContent).toContain("<v 主人公>");

    // 보이스 톤 변경 후 JSON 복사 시 paidOverageBlocked: true 검증
    fireEvent.change(screen.getByTestId("dubbing-voice-tone-select"), {
      target: { value: "heroic-action" },
    });
    fireEvent.click(screen.getByTestId("dubbing-copy-json"));
    await waitFor(() => expect(copyText).toHaveBeenCalledTimes(1));
    const copiedPayload = JSON.parse((copyText as ReturnType<typeof vi.fn>).mock.calls[0][0] as string);
    expect(copiedPayload.locale).toBe("ja");
    expect(copiedPayload.routingPolicy.paidOverageBlocked).toBe(true);
    expect(copiedPayload.routingPolicy.liveApiCallExecuted).toBe(false);
  });

  it("독자 분기 플롯 탭에서 실시간 DAG 상태 배지·선택지 편집·순환 검출·시뮬레이터를 검증한다", () => {
    render(<MotionInteractiveDirectorPanel episode={makeEpisode()} defaultOpen />);

    fireEvent.click(screen.getByTestId("director-tab-branching"));
    expect(screen.getByTestId("branching-dag-health-badge").textContent).toContain("순환·끊김 없음");

    // 선택지 문구 편집 -> 시뮬레이터 버튼에 즉시 반영
    fireEvent.change(screen.getByTestId("branching-choice-input-0"), {
      target: { value: "옥상 문을 힘껏 연다" },
    });
    const simChoiceBtn = screen.getByTestId("simulator-choice-choice-truth");
    expect(simChoiceBtn.textContent).toContain("옥상 문을 힘껏 연다");

    // 시뮬레이터 클릭 -> 엔딩 도달 -> 다시 선택하기
    fireEvent.click(simChoiceBtn);
    expect(screen.getByTestId("branching-simulator-title").textContent).toContain("숨겨진 진실 공개");
    fireEvent.click(screen.getByTestId("simulator-restart"));
    expect(screen.getByTestId("simulator-choice-choice-truth")).toBeTruthy();

    // 선택지 삭제(3->2) 후 추가(2->3)해도 DAG 건강 유지
    fireEvent.click(screen.getByTestId("branching-remove-choice-2"));
    expect(screen.getByTestId("branching-dag-health-badge").textContent).toContain("순환·끊김 없음");
    fireEvent.click(screen.getByTestId("branching-add-choice"));
    expect(screen.getByTestId("branching-dag-health-badge").textContent).toContain("순환·끊김 없음");

    // 대상 노드를 자기 자신(node-cliffhanger)으로 바꾸면 순환·고아 경고가 즉시 표시된다
    fireEvent.change(screen.getByTestId("branching-choice-target-0"), {
      target: { value: "node-cliffhanger" },
    });
    expect(screen.getByTestId("branching-dag-health-badge").textContent).toContain("DAG 점검 필요");
    expect(screen.getByTestId("branching-dag-issues").textContent).toContain("순환 경로");

    // 기본 복원 클릭 시 다시 정상 DAG 복귀
    fireEvent.click(screen.getByTestId("branching-reset"));
    expect(screen.getByTestId("branching-dag-health-badge").textContent).toContain("순환·끊김 없음");
  });

  it("MotionWebtoonPage에 연결되어 영문 전환 및 기존 제목 위계(H1 시작)를 유지한다", () => {
    render(<MotionWebtoonPage />);
    expect(screen.getByTestId("motion-interactive-director-details")).toBeTruthy();

    const headings = screen.getAllByRole("heading");
    expect(headings[0].tagName).toBe("H1");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(screen.getByTestId("interactive-director-overage-badge").textContent).toContain(
      "Paid Overage Blocked",
    );
  });

  it("Atelier 표면 클래스·잉크 밑줄 탭·스냅 레일·무대 썸네일 안전 폴백을 적용한다", () => {
    const { container } = render(<MotionInteractiveDirectorPanel episode={makeEpisode()} defaultOpen />);
    const details = screen.getByTestId("motion-interactive-director-details");
    expect(details.className).toContain("atelier-surface-card");
    expect(details.className).toContain("ink-frame");
    expect(details.getAttribute("data-ink")).toBe("panel");

    expect(screen.getByRole("tablist").className).toContain("fx-swipe-snap-rail");
    expect(screen.getByTestId("director-tab-audio").className).toContain("ink-domain-underline");
    expect(screen.getByTestId("director-tab-dubbing").className).toContain("ink-domain-underline");
    expect(screen.getByTestId("director-tab-branching").className).toContain("ink-domain-underline");

    const img = container.querySelector<HTMLImageElement>('img[src="/images/onboarding-character-stage.webp"]');
    expect(img).not.toBeNull();
    expect(img?.getAttribute("width")).toBe("160");
    expect(img?.getAttribute("height")).toBe("90");
    expect(img?.getAttribute("decoding")).toBe("async");

    fireEvent.error(img!);
    expect(img?.style.display).toBe("none");
  });
});
