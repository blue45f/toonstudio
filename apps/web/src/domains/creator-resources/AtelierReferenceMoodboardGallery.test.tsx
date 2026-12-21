// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ATELIER_REFERENCE_CATEGORIES,
  ATELIER_REFERENCE_PACK_24,
} from "./atelier-reference-pack-data";
import { AtelierReferenceMoodboardGallery } from "./AtelierReferenceMoodboardGallery";

import { getFlowAmbienceForReferenceCategory } from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/lib/i18n-runtime-translation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n-runtime-translation")>();
  return { ...actual, loadRuntimeTranslationBundle: vi.fn(async () => undefined) };
});

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);
const HANGUL = /[가-힣]/;

function renderGallery() {
  return render(
    <MemoryRouter>
      <AtelierReferenceMoodboardGallery />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: "ko" });
});

describe("AtelierReferenceMoodboardGallery", () => {
  it("초기 화면(전체)에서 24개 WebP 레퍼런스 이미지를 모두 렌더링한다", () => {
    renderGallery();

    expect(
      screen.getByRole("heading", { level: 2, name: "웹툰 배경·조명 레퍼런스 24선" }),
    ).toBeTruthy();

    const images = screen.getAllByRole("img");
    expect(images).toHaveLength(24);
    images.forEach((img, index) => {
      const expected = ATELIER_REFERENCE_PACK_24[index]!;
      expect(img.getAttribute("src")).toBe(expected.src);
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");
    });

    const allPill = screen.getByRole("button", { name: "전체 24" });
    expect(allPill.getAttribute("aria-pressed")).toBe("true");
  });

  it("4개 카테고리 필터 필을 누르면 각각 정확히 6개 항목만 표시한다", () => {
    renderGallery();

    const categoryButtons = [
      { id: "hanok", label: "한옥·골목 6" },
      { id: "cafe", label: "서점·카페 6" },
      { id: "bridge", label: "강변·다리 6" },
      { id: "greenhouse-coast", label: "온실·해안 6" },
    ] as const;

    for (const category of categoryButtons) {
      const pill = screen.getByRole("button", { name: category.label });
      fireEvent.click(pill);

      expect(pill.getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByRole("button", { name: "전체 24" }).getAttribute("aria-pressed")).toBe("false");

      const images = screen.getAllByRole("img");
      expect(images).toHaveLength(6);

      const expectedSrcs = ATELIER_REFERENCE_PACK_24
        .filter((item) => item.category === category.id)
        .map((item) => item.src);
      expect(images.map((img) => img.getAttribute("src"))).toEqual(expectedSrcs);
    }

    fireEvent.click(screen.getByRole("button", { name: "전체 24" }));
    expect(screen.getAllByRole("img")).toHaveLength(24);
  });

  it("프롬프트 복사 버튼이 항목 프롬프트를 복사하고 상태 안내를 표시한다", async () => {
    renderGallery();

    const firstScene = ATELIER_REFERENCE_PACK_24[0]!;
    const firstCard = document.querySelector(`[data-reference-id="${firstScene.id}"]`) as HTMLElement;
    expect(firstCard).toBeTruthy();

    const copyButton = within(firstCard).getByRole("button", { name: /프롬프트 복사/ });
    fireEvent.click(copyButton);

    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite).toHaveBeenCalledWith(firstScene.prompt);

    await waitFor(() => {
      expect(within(firstCard).getByRole("button", { name: /프롬프트 복사됨/ })).toBeTruthy();
      expect(screen.getByRole("status").textContent).toContain("프롬프트를 복사했어요.");
    });
  });

  it("다운로드 링크가 ref-01.webp를 가리키고 3D 무대 링크가 /studio/bg3d로 연결된다", () => {
    renderGallery();

    const firstCard = document.querySelector('[data-reference-id="ref-01"]') as HTMLElement;
    expect(firstCard).toBeTruthy();

    const downloadLink = within(firstCard).getByRole("link", { name: /WebP 저장/ });
    expect(downloadLink.getAttribute("href")).toBe("/brand/atelier-reference-pack/ref-01.webp");
    expect(downloadLink.getAttribute("download")).toBe("ref-01.webp");

    const stageLink = within(firstCard).getByRole("link", { name: "3D 무대 열기" });
    expect(stageLink.getAttribute("href")).toBe("/studio/bg3d");
  });

  it("영문 로케일(en)에서 한글 없이 모든 제목·필터·버튼을 렌더링한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderGallery();

    expect(
      screen.getByRole("heading", { level: 2, name: "24 Webtoon Background & Lighting Studies" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "All 24" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Open 3D Stage" })).toHaveLength(24);
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);

    for (const category of ATELIER_REFERENCE_CATEGORIES) {
      expect(HANGUL.test(category.labelEn)).toBe(false);
    }
    for (const item of ATELIER_REFERENCE_PACK_24) {
      expect(HANGUL.test(item.titleEn)).toBe(false);
      expect(HANGUL.test(item.lightingEn)).toBe(false);
      expect(HANGUL.test(item.cameraEn)).toBe(false);
      expect(HANGUL.test(item.prompt)).toBe(false);
    }

    const enAudioBtn = screen.getByTestId("atelier-ref-audio-btn-ref-01");
    expect(enAudioBtn.textContent).toContain("Ambience");
    fireEvent.click(enAudioBtn);
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
    const track = document.querySelector("audio track");
    expect(track?.getAttribute("label")).toBe("Captions");
  });

  it("초기 마운트 시 오디오를 생성하지 않고 공간음 버튼 클릭 시에만 해당 카테고리 루프를 지연 마운트한다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    renderGallery();

    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    const samples = [
      { id: "ref-01", category: "hanok", expectedLabel: "북촌 한옥 처마 풍경" },
      { id: "ref-07", category: "cafe", expectedLabel: "성수 원목 북카페 공기" },
      { id: "ref-13", category: "bridge", expectedLabel: "한강 대교 야경 강바람" },
      { id: "ref-19", category: "greenhouse-coast", expectedLabel: "해안 유리온실 파도결" },
    ] as const;

    for (const sample of samples) {
      const btn = screen.getByTestId(`atelier-ref-audio-btn-${sample.id}`);
      expect(btn.getAttribute("aria-pressed")).toBe("false");
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).not.toContain("transition-all");

      fireEvent.click(btn);
      expect(btn.getAttribute("aria-pressed")).toBe("true");

      const audios = document.querySelectorAll("audio");
      expect(audios).toHaveLength(1);

      const expectedTrack = getFlowAmbienceForReferenceCategory(sample.category);
      const player = screen.getByTestId(`atelier-ref-audio-player-${sample.id}`) as HTMLAudioElement;
      expect(player.getAttribute("src")).toBe(expectedTrack.src);
      expect(player.getAttribute("preload")).toBe("none");
      expect(player.hasAttribute("controls")).toBe(true);
      expect(player.hasAttribute("loop")).toBe(true);

      const captionTrack = player.querySelector('track[kind="captions"]');
      expect(captionTrack).toBeTruthy();
      expect(captionTrack?.getAttribute("src")).toBe("data:text/vtt;charset=utf-8,WEBVTT");

      const panel = screen.getByTestId(`atelier-ref-audio-panel-${sample.id}`);
      expect(panel.textContent).toContain(sample.expectedLabel);
    }

    const lastBtn = screen.getByTestId("atelier-ref-audio-btn-ref-19");
    fireEvent.click(lastBtn);
    expect(lastBtn.getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(setItemSpy).not.toHaveBeenCalled();
  });
});
