// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlazaAtelierMediaStrip } from "./PlazaAtelierMediaStrip";
import { PlazaInteractiveMinimap } from "./floor/PlazaInteractiveMinimap";

afterEach(cleanup);

describe("PlazaAtelierMediaStrip & PlazaInteractiveMinimap", () => {
  it("초기 마운트 시 오디오·비디오 네트워크 요청을 일으키지 않고 클릭 시에만 preload='none'으로 마운트한다", () => {
    const onJumpZone = vi.fn();
    const { container } = render(<PlazaAtelierMediaStrip onJumpZone={onJumpZone} />);

    const hero = container.querySelector<HTMLImageElement>("img[src='/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp']");
    expect(hero).not.toBeNull();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();

    // 6개 작업 구역 빠른 이동 칩 동작 + 해당 아틀리에 룸 원화 전환
    fireEvent.click(screen.getByTestId("plaza-quick-zone-character-art"));
    expect(onJumpZone).toHaveBeenCalledWith("character-art");
    const roomImg = screen.getByTestId("plaza-atelier-showcase-img") as HTMLImageElement;
    expect(roomImg.getAttribute("src")).toBe("/brand/atelier-plaza-rooms/room-character-art.webp");
    fireEvent.click(screen.getByTestId("plaza-showcase-reset-btn"));
    expect(roomImg.getAttribute("src")).toBe("/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp");

    // Flow Music 라디오 버튼 클릭 시에만 <audio preload="none"> 마운트
    fireEvent.click(screen.getByTestId("plaza-radio-btn-ink"));
    const audio = screen.getByTestId("plaza-radio-audio-ink");
    expect(audio.tagName).toBe("AUDIO");
    expect(audio.getAttribute("preload")).toBe("none");

    // 가이드 서랍 → Veo 무드 영상 클릭 시에만 <video preload="none"> 마운트
    fireEvent.click(screen.getByTestId("plaza-media-guide-toggle"));
    expect(screen.getByTestId("plaza-media-guide-drawer")).toBeTruthy();
    expect(container.querySelector("video")).toBeNull();
    fireEvent.click(screen.getByTestId("plaza-reel-play-btn"));
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("preload")).toBe("none");
  });

  it("6구역 레이더 미니맵의 구역을 클릭하면 해당 구역 ID로 이동 콜백을 호출하고 img 태그 없이 2.5D 룸 미니어처를 표시한다", () => {
    const onWalkToZone = vi.fn();
    const { container } = render(
      <PlazaInteractiveMinimap
        portrait={false}
        activeZone="story-directing"
        people={[]}
        posts={[]}
        onWalkToZone={onWalkToZone}
      />,
    );
    const minimap = screen.getByTestId("plaza-interactive-minimap");
    expect(minimap.getAttribute("data-plaza-minimap-open")).toBe("false");
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(minimap.getAttribute("data-plaza-minimap-open")).toBe("true");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-plaza-minimap-art='coloring-vfx']")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /채색/ }));
    expect(onWalkToZone).toHaveBeenCalledWith("coloring-vfx");
  });
  it("세로형 미니맵은 무대 안에 펼쳐져 전체 보기보다 위에 있고 구역 이동 뒤 다시 접힌다", () => {
    const onWalkToZone = vi.fn();
    render(<PlazaInteractiveMinimap portrait activeZone="story-directing" people={[]} posts={[]} onWalkToZone={onWalkToZone} />);
    const minimap = screen.getByTestId("plaza-interactive-minimap");
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(minimap.className).toContain("left-2 right-14");
    expect(minimap.className).toContain("z-[7]");
    expect(screen.getByRole("group").className).toContain("w-full max-w-[312px]");
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(minimap.getAttribute("data-plaza-minimap-open")).toBe("false");
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    fireEvent.click(screen.getByTestId("plaza-minimap-zone-coloring-vfx"));
    expect(onWalkToZone).toHaveBeenCalledWith("coloring-vfx");
    expect(minimap.getAttribute("data-plaza-minimap-open")).toBe("false");
  });

});
