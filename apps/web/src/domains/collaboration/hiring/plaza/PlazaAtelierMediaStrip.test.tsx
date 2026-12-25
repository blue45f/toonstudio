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

  it("무대의 현재 구역(stageZoneId)에 따라 룸 원화를 자동 연동하고, 전체 광장 복귀 뒤 다른 구역에 들어가면 다시 갱신한다", () => {
    const onJumpZone = vi.fn();
    const { rerender } = render(<PlazaAtelierMediaStrip stageZoneId="bg3d-rigging" onJumpZone={onJumpZone} />);

    const img = screen.getByTestId("plaza-atelier-showcase-img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/brand/atelier-plaza-rooms/room-bg3d-rigging.webp");
    expect(img.getAttribute("data-showcase-zone")).toBe("bg3d-rigging");

    // 같은 구역에 서 있더라도 [광장 전체 풍경] 복귀 버튼은 전체 파노라마로 되돌린다
    fireEvent.click(screen.getByTestId("plaza-showcase-reset-btn"));
    expect(img.getAttribute("src")).toBe("/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp");
    expect(img.getAttribute("data-showcase-zone")).toBe("plaza");

    // 다른 방으로 걸어 들어가면 새 구역의 룸 원화로 자동 전환된다
    rerender(<PlazaAtelierMediaStrip stageZoneId="story-directing" onJumpZone={onJumpZone} />);
    expect(img.getAttribute("src")).toBe("/brand/atelier-plaza-rooms/room-story-directing.webp");
    expect(img.getAttribute("data-showcase-zone")).toBe("story-directing");

    // 무대 자동 연동으로 눌린(aria-pressed=true) 칩을 한 번만 눌러도 전체 광장 보기로 돌아간다
    const storyChip = screen.getByTestId("plaza-quick-zone-story-directing");
    expect(storyChip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(storyChip);
    expect(img.getAttribute("data-showcase-zone")).toBe("plaza");
    expect(storyChip.getAttribute("aria-pressed")).toBe("false");
    expect(onJumpZone).not.toHaveBeenCalled();

    // 비활성 칩을 누르면 수동 고정 + 걷기 호출, 다시 누르면 전체 광장 보기로 토글된다
    fireEvent.click(screen.getByTestId("plaza-quick-zone-coloring-vfx"));
    expect(onJumpZone).toHaveBeenCalledWith("coloring-vfx");
    expect(img.getAttribute("data-showcase-zone")).toBe("coloring-vfx");
    fireEvent.click(screen.getByTestId("plaza-quick-zone-coloring-vfx"));
    expect(img.getAttribute("data-showcase-zone")).toBe("plaza");
    expect(onJumpZone).toHaveBeenCalledTimes(1);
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
