// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import { buildThreeCutStoryboardSeedPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import {
  clearPendingMotionTimelineSeed,
  peekPendingMotionTimelineSeed,
  stagePendingMotionTimelineSeed,
} from "../editorial-remix/storyboard/motion-timeline-bridge";
import { MotionWebtoonEditor } from "./MotionWebtoonEditor";
import { validateMotionEpisode, type MotionEpisode } from "./motion-webtoon-model";

function makeEmptyEpisode(): MotionEpisode {
  return {
    id: "ep-1",
    titleKo: "",
    titleEn: "",
    characters: [],
    cuts: [],
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  clearPendingMotionTimelineSeed();
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MotionWebtoonEditor", () => {
  it("빈 원고는 그림 불러오기부터 시작한다", () => {
    render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} />);
    expect(screen.queryByRole("heading", { level: 1, name: "모션 웹툰" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "그림 불러오기" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "자동 연출" })).toBeNull();
  });

  it("3단계 안내 카드가 일러스트와 함께 보인다", () => {
    render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} />);
    expect(screen.getByRole("heading", { name: "그림 불러오기", hidden: true })).toBeTruthy();
    expect(screen.queryByText("AI 자동 연출")).toBeTruthy();
    expect(screen.queryByText("미리보기·공유")).toBeTruthy();
  });

  it("그림이 없어도 빈 컷을 추가하고 주소를 입력할 수 있다", () => {
    render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} />);
    fireEvent.click(screen.getByRole("button", { name: "빈 컷 추가" }));
    expect(screen.getByPlaceholderText("https://…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "자동 연출" })).toBeTruthy();
  });

  it("그림 세 장을 미리 보고 샘플 회차에 자동 연출을 적용한다", () => {
    const onChange = vi.fn();
    render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "샘플 3컷 자동 연출" }));
    expect(onChange).toHaveBeenCalled();
    const episode = onChange.mock.calls[0]![0] as MotionEpisode;
    expect(episode.cuts.length).toBe(3);
    expect(episode.cuts.every((c) => c.bgm.sceneMood !== "daily")).toBe(true);
    expect(
      screen.queryByText("AI가 연출, BGM, 음성을 입혔어요. 각 항목을 확인하고 수정하세요."),
    ).toBeTruthy();
  });

  it("샘플로 교체하면 이전 회차로 되돌릴 수 있다", () => {
    const onChange = vi.fn();
    render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "샘플 3컷 자동 연출" }));
    const directed = onChange.mock.calls[0]![0] as MotionEpisode;
    expect(directed.cuts.length).toBe(3);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "샘플 컷 열기" }));
    expect(screen.queryByText(/샘플 회차로 교체했어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이전 회차로 되돌리기" }));
    const restored = onChange.mock.calls.at(-1)![0] as MotionEpisode;
    expect(restored.id).toBe(directed.id);
    expect(screen.queryByText(/샘플 회차로 교체했어요/)).toBeNull();
  });

  it("고급 설정은 details로 접혀 있다", () => {
    const onChange = vi.fn();
    const { container } = render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "샘플 3컷 자동 연출" }));
    const details = container.querySelector("details.mw-details");
    expect(details).toBeTruthy();
    expect(details!.hasAttribute("open")).toBe(false);
    expect(screen.queryByText("고급 설정")).toBeTruthy();
  });

  it("검증 이슈가 있으면 컷으로 이동 버튼이 보인다", () => {
    const episode: MotionEpisode = {
      ...makeEmptyEpisode(),
      cuts: [
        {
          id: "cut-1",
          imageUrl: "",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { cameraMove: "static", durationSeconds: 6, intensity: 0.5 },
          transitionIn: "cut",
          bgm: { sceneMood: "daily", crossfadeSeconds: 2 },
          dialogues: [],
        },
      ],
    };
    render(<MotionWebtoonEditor initialEpisode={episode} />);
    expect(screen.queryByText(/고칠 점이 있어요/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /컷으로 이동/ })).toBeTruthy();
  });

  it("대사가 없는 컷에는 대사 빈 상태와 추가 버튼이 보인다", () => {
    const episode: MotionEpisode = {
      ...makeEmptyEpisode(),
      characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "https://example.com/1.png",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { cameraMove: "static", durationSeconds: 6, intensity: 0.5 },
          transitionIn: "cut",
          bgm: { sceneMood: "daily", crossfadeSeconds: 2 },
          dialogues: [],
        },
      ],
    };
    render(<MotionWebtoonEditor initialEpisode={episode} />);
    expect(screen.queryByText("대사가 없어요")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "첫 대사 추가하기" })).toBeTruthy();
  });

  it("예약된 5-Lens 콘티 패킷을 JSON 붙여넣기 없이 1클릭으로 바로 불러온다", () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "mw-seed-src",
        title: "봉인된 옥상 1화",
        kind: "article",
        content: "조심해! 마감 직전 70컷 리듬을 4컷 모션웹툰 타임라인으로 즉시 전환한다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const packet4 = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      sourceTitle: "봉인된 옥상 1화",
      cutCountOption: 4,
    });
    stagePendingMotionTimelineSeed(packet4, undefined, {
      autoPanelSlantGutter: true,
      autoGutterTransition: true,
      gutterTransitionByCut: { 1: "flash-white", 4: "fade-black" },
    });

    const onChange = vi.fn();
    render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} onChange={onChange} />);

    expect(screen.getByTestId("motion-webtoon-storyboard-seed-banner").textContent).toContain(
      "봉인된 옥상 1화",
    );
    expect(screen.getByTestId("motion-webtoon-seed-bridge-meta").textContent).toContain(
      "전환 브리지",
    );
    fireEvent.click(screen.getByTestId("motion-webtoon-import-5lens-seed-btn"));

    expect(onChange).toHaveBeenCalledTimes(1);
    const imported = onChange.mock.calls[0]![0] as MotionEpisode;
    expect(imported.cuts).toHaveLength(4);
    expect(imported.cuts[1]?.transitionIn).toBe("flash");
    expect(imported.cuts[1]?.bgm.duckingDb).toBe(-3);
    expect(validateMotionEpisode(imported)).toEqual([]);
    expect(peekPendingMotionTimelineSeed()).toBeNull();
    expect(screen.queryByTestId("motion-webtoon-storyboard-seed-banner")).toBeNull();
  });

  it("고급 설정의 컷 오디오 컨트롤에서 BGM 덕킹(-6dB)과 효과음 스팅어(impact)를 변경하면 플레이어 HUD에 즉시 반영된다", () => {
    const onChange = vi.fn();
    const initial: MotionEpisode = {
      id: "ep-audio-ctrl",
      titleKo: "오디오 제어 회차",
      titleEn: "Audio Control Episode",
      characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "https://example.com/1.png",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { cameraMove: "zoom-in", durationSeconds: 5, intensity: 0.6 },
          transitionIn: "flash",
          bgm: { sceneMood: "tension", crossfadeSeconds: 1 },
          dialogues: [],
        },
      ],
    };

    render(<MotionWebtoonEditor initialEpisode={initial} onChange={onChange} />);

    fireEvent.click(screen.getByTestId("mw-cut-ducking-preset-6"));
    expect(screen.getByTestId("mw-cut-ducking-readout").textContent).toBe("-6dB");

    fireEvent.change(screen.getByTestId("mw-cut-sfx-kind-select"), {
      target: { value: "impact" },
    });

    const latest = onChange.mock.calls.at(-1)?.[0] as MotionEpisode;
    expect(latest.cuts[0]?.bgm.duckingDb).toBe(-6);
    expect(latest.cuts[0]?.sfxCues).toEqual([{ kind: "impact", atSeconds: 0.06 }]);
    expect(screen.getByTestId("mw-player-audio-cue-meta").textContent).toContain("-6dB · SFX 1");
  });

  it("Living Panel 궤적 프리셋을 선택하면 cut.direction.livingPreset에 반영되고 부분 리테이크 마스크 UI를 연다", () => {
    const onChange = vi.fn();
    const initial: MotionEpisode = {
      id: "ep-trajectory-ctrl",
      titleKo: "궤적 리테이크 회차",
      titleEn: "Trajectory Retake Episode",
      characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "data:image/png;base64,YQ==",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { cameraMove: "static", durationSeconds: 4, intensity: 0.5 },
          transitionIn: "cut",
          bgm: { sceneMood: "daily", crossfadeSeconds: 1 },
          dialogues: [],
        },
      ],
    };

    render(<MotionWebtoonEditor initialEpisode={initial} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText("Living Panel 궤적 프리셋"), {
      target: { value: "hair-breeze" },
    });
    const latest = onChange.mock.calls.at(-1)?.[0] as MotionEpisode;
    expect(latest.cuts[0]?.direction.livingPreset).toBe("hair-breeze");
    expect(screen.getByTestId("motion-living-preset-summary").textContent).toContain("프레임");

    fireEvent.click(screen.getByRole("button", { name: /선택 컷 부분 수정/u }));
    expect(screen.getByTestId("motion-inline-retake-workspace")).toBeTruthy();
  });

  it("카메라 무브·전환 효과 시각 SVG 카드 클릭 시 컷 연출이 즉시 동기화되고 영문 모드에서 한글 문자열이 남지 않는다", () => {
    const onChange = vi.fn();
    const initial: MotionEpisode = {
      id: "ep-visual-cards",
      titleKo: "Visual Episode",
      titleEn: "Visual Episode",
      characters: [{ id: "char-1", nameKo: "Hero", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "data:image/png;base64,YQ==",
          altKo: "Cut 1",
          altEn: "Cut 1",
          direction: { cameraMove: "zoom-in", durationSeconds: 5, intensity: 0.5 },
          transitionIn: "cut",
          bgm: { sceneMood: "daily", crossfadeSeconds: 1 },
          dialogues: [],
        },
      ],
    };

    const { container } = render(<MotionWebtoonEditor initialEpisode={initial} onChange={onChange} />);
    expect(screen.getByTestId("mw-camera-card-zoom-in").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("mw-transition-card-cut").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("mw-camera-card-shake"));
    fireEvent.click(screen.getByTestId("mw-transition-card-flash"));

    const latest = onChange.mock.calls.at(-1)?.[0] as MotionEpisode;
    expect(latest.cuts[0]?.direction.cameraMove).toBe("shake");
    expect(latest.cuts[0]?.transitionIn).toBe("flash");
    expect(screen.getByTestId("mw-camera-card-shake").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("mw-transition-card-flash").getAttribute("aria-pressed")).toBe("true");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(screen.getByTestId("mw-visual-direction-picker").textContent).not.toMatch(/[가-힣]/u);
    expect(container.querySelector(".mw-cutlist")?.textContent ?? "").not.toMatch(/[가-힣]/u);
  });

  it("모션북 열기 버튼은 한 줄 정렬과 44px 터치 높이를 보장하는 mw-btn-touch 클래스를 사용한다", () => {
    render(<MotionWebtoonEditor initialEpisode={makeEmptyEpisode()} />);
    const button = screen.getByRole("button", { name: "모션북 열기" });
    expect(button.classList.contains("mw-btn-touch")).toBe(true);
    expect(button.classList.contains("min-h-11")).toBe(true);

    const css = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/motion-webtoon/motion-webtoon.css"),
      "utf8",
    );
    const touchIdx = css.indexOf(".mw-btn-touch {");
    const baseMinHeightIdx = css.indexOf("min-height: 2.25rem;");
    expect(touchIdx).toBeGreaterThan(baseMinHeightIdx);
    const touchBlock = css.slice(touchIdx, css.indexOf("}", touchIdx) + 1);
    expect(touchBlock).toContain("display: inline-flex;");
    expect(touchBlock).toContain("align-items: center;");
    expect(touchBlock).toContain("gap: 0.375rem;");
    expect(touchBlock).toContain("min-height: 2.75rem;");
    expect(touchBlock).toContain("white-space: nowrap;");
    expect(touchBlock).not.toContain("!important");
  });
});
