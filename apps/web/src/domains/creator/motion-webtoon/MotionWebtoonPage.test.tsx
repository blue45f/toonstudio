// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import "./__tests__/scenario-device-database";
import { MotionWebtoonPage } from "./MotionWebtoonPage";
import type { MotionEpisode } from "./motion-webtoon-model";
import type { AudioBufferLike } from "./motion-webtoon-flow-music";
import { loadLastEpisodeId, loadMotionEpisode, saveMotionEpisode } from "./motion-webtoon-storage";

function makeEpisode(id: string, titleKo = "공유 회차"): MotionEpisode {
  return {
    id,
    titleKo,
    titleEn: "Shared episode",
    characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
    cuts: [],
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  window.history.replaceState(null, "", window.location.pathname);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  window.history.replaceState(null, "", window.location.pathname);
  vi.restoreAllMocks();
});

describe("MotionWebtoonPage", () => {
  it("공유 해시의 회차를 복원하고 안내를 보여준다", () => {
    saveMotionEpisode(makeEpisode("ep-shared"));
    window.location.hash = "#motion-episode=ep-shared";
    render(<MotionWebtoonPage />);
    expect(
      screen.queryByText("공유 링크의 회차를 불러왔어요. 이어서 편집하거나 바로 재생해 보세요."),
    ).toBeTruthy();
    // 복원된 회차 제목이 에디터에 보인다
    const titleInput = screen.getByPlaceholderText("회차 제목") as HTMLInputElement;
    expect(titleInput.value).toBe("공유 회차");
  });

  it("페이지 제목이 h1 하나로 시작하는 제목 위계를 가진다", () => {
    render(<MotionWebtoonPage />);
    const headings = screen.getAllByRole("heading");
    expect(headings[0].tagName).toBe("H1");
    expect(headings.filter((heading) => heading.tagName === "H1")).toHaveLength(1);
    // 위계 건너뜀 없음: 각 제목은 직전보다 최대 한 단계만 깊어진다
    const levels = headings.map((heading) => Number(heading.tagName.slice(1)));
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
    }
  });

  it("공유 해시를 소비한 뒤 URL에서 지운다", () => {
    saveMotionEpisode(makeEpisode("ep-shared"));
    window.location.hash = "#motion-episode=ep-shared";
    render(<MotionWebtoonPage />);
    expect(window.location.hash).toBe("");
  });

  it("없는 공유 ID면 마지막 회차를 열고 안내를 보여준다", () => {
    saveMotionEpisode(makeEpisode("ep-last", "마지막 회차"));
    window.localStorage.setItem("toonstudio:motion-webtoon:last-episode-id", "ep-last");
    window.location.hash = "#motion-episode=ep-missing";
    render(<MotionWebtoonPage />);
    expect(
      screen.queryByText("링크의 회차를 이 브라우저에서 찾을 수 없어요. 저장된 마지막 회차를 열어요."),
    ).toBeTruthy();
    const titleInput = screen.getByPlaceholderText("회차 제목") as HTMLInputElement;
    expect(titleInput.value).toBe("마지막 회차");
  });

  it("해시가 없으면 마지막 회차를 이어서 연다", () => {
    saveMotionEpisode(makeEpisode("ep-last", "마지막 회차"));
    window.localStorage.setItem("toonstudio:motion-webtoon:last-episode-id", "ep-last");
    render(<MotionWebtoonPage />);
    expect(screen.queryByText("마지막으로 작업하던 회차를 이어서 열어요.")).toBeTruthy();
  });

  it("저장된 회차가 없으면 새 회차로 시작한다", () => {
    render(<MotionWebtoonPage />);
    expect(screen.queryByRole("heading", { level: 1, name: "모션 웹툰" })).toBeTruthy();
    const titleInput = screen.getByPlaceholderText("회차 제목") as HTMLInputElement;
    expect(titleInput.value).toBe("새 회차");
  });

  it("자동 저장에 실패하면 이 탭에서만 유지된다는 경고를 보여 주고, 다시 저장되면 거둔다", async () => {
    render(<MotionWebtoonPage />);
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    const titleInput = screen.getByPlaceholderText("회차 제목");
    fireEvent.change(titleInput, { target: { value: "저장 안 되는 회차" } });
    // 자동 저장은 입력 단위 폭주를 막기 위해 모아 두었다가 실행되므로 배너도 그 시점에 뜬다.
    expect((await screen.findByRole("alert")).textContent).toContain("자동 저장하지 못했어요");
    expect((titleInput as HTMLInputElement).value).toBe("저장 안 되는 회차");

    setItem.mockRestore();
    fireEvent.change(titleInput, { target: { value: "다시 저장되는 회차" } });
    await waitFor(() => {
      expect(screen.queryByText(/자동 저장하지 못했어요/u)).toBeNull();
      const episodeId = loadLastEpisodeId();
      expect(episodeId).not.toBeNull();
      expect(episodeId && loadMotionEpisode(episodeId)?.titleKo).toBe("다시 저장되는 회차");
    });
  });

  it("회차 전환 전 시작한 오디오 디코딩이 새 회차 BGM에 연결되지 않는다", async () => {
    saveMotionEpisode(makeEpisode("ep-music-first", "첫 회차"));
    let finishOld: (audio: AudioBufferLike) => void = () => {};
    const oldDecode = new Promise<AudioBufferLike>((resolve) => { finishOld = resolve; });
    const silentBuffer = { duration: 1, sampleRate: 8000, numberOfChannels: 1, getChannelData: () => new Float32Array(8000) };
    const decode = vi.fn().mockReturnValueOnce(oldDecode).mockResolvedValueOnce(silentBuffer);
    const close = vi.fn(async () => {});
    vi.stubGlobal("AudioContext", class { decodeAudioData = decode; close = close; });
    const wav = (name: string) => {
      const bytes = new Uint8Array(64);
      bytes.set([0x52, 0x49, 0x46, 0x46], 0);
      bytes.set([0x57, 0x41, 0x56, 0x45], 8);
      return new File([bytes], name, { type: "audio/wav" });
    };
    try {
      render(<MotionWebtoonPage />);
      const firstPanel = screen.getByTestId("motion-flow-music-panel");
      fireEvent.change(screen.getByTestId("motion-flow-music-file-input"), { target: { files: [wav("old-session.wav")] } });
      await waitFor(() => expect(decode).toHaveBeenCalledTimes(1));
      fireEvent.change(screen.getByPlaceholderText("회차 제목"), { target: { value: "첫 회차 편집" } });
      expect(screen.getByTestId("motion-flow-music-panel")).toBe(firstPanel);
      fireEvent.click(screen.getByTestId("mw-series-next-episode-btn"));
      await act(async () => { finishOld(silentBuffer); await oldDecode; });
      await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
      expect(screen.queryByTestId("motion-flow-music-receipt")).toBeNull();
      expect(screen.getByTestId("motion-flow-music-panel")).not.toBe(firstPanel);
      fireEvent.change(screen.getByTestId("motion-flow-music-file-input"), { target: { files: [wav("new-session.wav")] } });
      expect((await screen.findByTestId("motion-flow-music-receipt")).textContent).toContain("new-session.wav");
      expect(screen.getByTestId("mw-export-custom-bgm-badge").textContent).toContain("new-session.wav");

      // 에디터 내부에서 새 샘플 회차로 바꿔도 이미 적용한 BGM을 이어받지 않는다.
      fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitem", { name: "샘플 컷 열기" }));
      expect((screen.getByPlaceholderText("회차 제목") as HTMLInputElement).value).toBe("샘플 회차");
      expect(screen.queryByTestId("motion-flow-music-receipt")).toBeNull();
      expect(screen.queryByTestId("mw-export-custom-bgm-badge")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("문서 제목을 모션 웹툰으로 설정한다", () => {
    render(<MotionWebtoonPage />);
    expect(document.title).toContain("모션 웹툰");
  });

  it("REA 패럴랙스 워크벤치에서 스크롤 리그·동기화 페이싱을 전환하고 그룹 시맨틱·44px 터치 타깃·en 로케일 순수성을 유지한다", async () => {
    render(<MotionWebtoonPage />);
    const bar = screen.getByTestId("motion-webtoon-rea-parallax-bar");
    const fold = document.getElementById("motion-staging") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "깊이·음악·더빙" }));
    await waitFor(() => expect(fold.open).toBe(true));
    expect(fold.contains(bar)).toBe(true);
    const advanced = bar.closest("details")!;
    expect(advanced.open).toBe(false);
    fireEvent.click(advanced.querySelector("summary")!);
    expect(advanced.open).toBe(true);
    expect(bar.hasAttribute("data-own-control-size")).toBe(true);
    expect(bar.textContent).toContain("다층 깊이감(패럴랙스) · 스프링 말풍선 · 컷 전환 엔진");

    const rigGroup = screen.getByRole("group", { name: "스크롤 리그 프리셋" });
    const pacingGroup = screen.getByRole("group", { name: "동기화 페이싱 프리셋" });
    expect(rigGroup).toBeTruthy();
    expect(pacingGroup).toBeTruthy();

    for (const button of Array.from(bar.querySelectorAll("button"))) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("focus-visible:outline-2");
    }

    expect(screen.getByTestId("motion-rea-rig-zdepth-5layer-parallax").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("motion-rea-pacing-scroll-velocity-1to1").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("motion-rea-rig-spring-balloon-physics"));
    expect(screen.getByTestId("motion-rea-rig-spring-balloon-physics").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("motion-rea-rig-zdepth-5layer-parallax").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("motion-webtoon-rea-status").textContent).toContain("spring-balloon-physics");

    fireEvent.click(screen.getByTestId("motion-rea-rig-camera-shake-haptic"));
    expect(screen.getByTestId("motion-rea-rig-camera-shake-haptic").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("motion-webtoon-rea-status").textContent).toContain("camera-shake-haptic");

    fireEvent.click(screen.getByTestId("motion-rea-pacing-viewport-dwell-trigger"));
    expect(screen.getByTestId("motion-rea-pacing-viewport-dwell-trigger").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("motion-rea-pacing-scroll-velocity-1to1").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("motion-webtoon-rea-status").textContent).toContain("viewport-dwell-trigger");

    fireEvent.click(screen.getByTestId("motion-rea-pacing-reduced-motion-safe"));
    expect(screen.getByTestId("motion-rea-pacing-reduced-motion-safe").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("motion-webtoon-rea-status").textContent).toContain("reduced-motion-safe");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(screen.getByRole("group", { name: "Scroll Rig Presets" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Sync Pacing Presets" })).toBeTruthy();
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
  });

  it("상·하단 Calm Atelier 이동 바에서 작업실·쉬운 웹툰·프로 캔버스·홍보 쇼케이스·출고로 바로 이동할 수 있다", () => {
    render(<MotionWebtoonPage />);
    const expectedHrefs = ["/studio", "/studio/easy-comic", "/studio/canvas", "/showcase/promo", "/studio/publish"];
    const footerLinks = within(screen.getByTestId("motion-webtoon-footer-nav")).getAllByRole("link");
    expect(footerLinks.map((link) => link.getAttribute("href"))).toEqual(expectedHrefs);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((item) => item.getAttribute("href")).filter(Boolean)).toEqual(expectedHrefs);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.getAllByRole("heading")[0]?.tagName).toBe("H1");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    expect(screen.getByRole("menu").textContent).toContain("Studio Home");
    expect(screen.getByRole("menu").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("motion-webtoon-footer-nav").textContent).not.toMatch(/[가-힣]/u);
  });
});
