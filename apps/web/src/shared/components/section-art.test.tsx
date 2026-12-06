/// <reference types="node" />
// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SectionArt, type SectionArtImage } from "./section-art";

const ALL_IMAGES: readonly SectionArtImage[] = [
  "explore",
  "market",
  "learn",
  "community",
  "fortune",
  "studio-lobby",
];

afterEach(cleanup);

describe("SectionArt 공통 비주얼 계약", () => {
  it.each(ALL_IMAGES)("%s 에셋이 public 디렉터리에 존재하고 고유 비율과 object-cover 기본 클래스를 유지한다", (image) => {
    const { container } = render(<SectionArt image={image} className="h-36 w-full" />);
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    const src = img?.getAttribute("src") ?? "";
    expect(src.startsWith("/")).toBe(true);
    expect(existsSync(resolve(process.cwd(), "apps/web/public", src.slice(1))), `누락된 파일: ${src}`).toBe(true);
    expect(Number(img?.getAttribute("width"))).toBeGreaterThan(0);
    expect(Number(img?.getAttribute("height"))).toBeGreaterThan(0);
    expect(img?.className).toContain("object-cover");
    expect(img?.getAttribute("aria-hidden")).toBe("true");
  });

  it("learn 섹션 아트는 가로 배너 왜곡이 없도록 가로 비율 에셋을 사용한다", () => {
    const { container } = render(<SectionArt image="learn" />);
    const img = container.querySelector("img");
    expect(Number(img?.getAttribute("width"))).toBeGreaterThan(Number(img?.getAttribute("height")));
  });

  it("이미지 로드 실패 시 깨진 img 대신 시맨틱 폴백 표면으로 전환하고 부모 onErrorCapture를 유지한다", () => {
    const onCapture = vi.fn();
    const { container, rerender } = render(
      <div onErrorCapture={onCapture}>
        <SectionArt image="explore" alt="작품 탐색 일러스트" className="h-32 w-full rounded-2xl" />
      </div>,
    );
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    if (img) fireEvent.error(img);

    expect(onCapture).toHaveBeenCalledTimes(1);
    expect(container.querySelector("img")).toBeNull();
    const fallback = container.querySelector('[data-section-art-fallback="explore"]');
    expect(fallback).not.toBeNull();
    expect(fallback?.getAttribute("role")).toBe("img");
    expect(fallback?.getAttribute("aria-label")).toBe("작품 탐색 일러스트");

    // 다른 섹션 이미지로 바뀌면 다시 정상 렌더링한다.
    rerender(
      <div onErrorCapture={onCapture}>
        <SectionArt image="community" />
      </div>,
    );
    expect(container.querySelector('img[src="/images/section-community.webp"]')).not.toBeNull();
  });
});
