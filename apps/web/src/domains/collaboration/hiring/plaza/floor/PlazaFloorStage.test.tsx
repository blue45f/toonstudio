// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { plazaText } from "../plaza-copy";
import { fakePerson, fakePlazaData, fakePost } from "../plaza-shell.test-fixtures";
import { resetPlazaStore, usePlazaStore } from "../plaza-store";
import type { PlazaFit } from "../plaza-types";

import { PlazaFloorEmpty } from "./PlazaFloorEmpty";
import { PlazaFloorEngine } from "./PlazaFloorEngine";
import type { FloorSnapshot } from "./PlazaFloorEngine";
import { PlazaFloorStage } from "./PlazaFloorStage";
import type { PlazaFloorStageProps } from "./PlazaFloorStage";
import { PlazaInteractiveMinimap } from "./PlazaInteractiveMinimap";
import { PlazaPersonCard, PlazaZoneCard } from "./PlazaProximityCard";
import { PlazaZoneArchitectureSvg } from "./PlazaZoneArchitectureSvg";
import { placeCard } from "./plaza-floor-card-place";
import { floorWorld } from "./plaza-floor-world";
import { usePlazaFloorEngine } from "./use-plaza-floor-engine";

vi.mock("./use-plaza-floor-engine", () => ({ usePlazaFloorEngine: vi.fn() }));
vi.mock("./use-plaza-floor-stream-motion", () => ({ usePlazaFloorStreamMotion: vi.fn() }));

const originalAnnounce = usePlazaStore.getState().announce;
const announce = vi.fn(originalAnnounce);
let engine: PlazaFloorEngine;
let snapshot: FloorSnapshot;

function stageProps(): PlazaFloorStageProps {
  return {
    people: [fakePerson()],
    posts: [],
    self: fakePlazaData().self,
    liveness: "live",
    selectedPostId: null,
    selectedSlotId: null,
    matchIds: new Set(),
    primaryId: null,
    fitFor: () => undefined,
    inviteGate: () => ({ ok: false, reason: "no-slot" }),
    onTalk: vi.fn(),
    onAssign: () => Promise.resolve(),
    onSelectPost: vi.fn(),
    onFilterPeopleByZone: vi.fn(),
    onNearbyChange: vi.fn(),
    exampleMode: false,
    startZone: null,
    onComposeInZone: vi.fn(),
    onPresenceInZone: vi.fn(),
    onExampleOn: vi.fn(),
    streamEvents: [],
  };
}

function firePrimaryPointer(target: HTMLElement, type: string, pointerType: "mouse" | "touch", clientY = 40) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 30, clientY });
  Object.defineProperties(event, {
    isPrimary: { value: true },
    pointerId: { value: 1 },
    pointerType: { value: pointerType },
  });
  fireEvent(target, event);
  return event;
}

beforeEach(() => {
  resetPlazaStore();
  useI18n.setState({ lang: "ko" });
  announce.mockReset().mockImplementation(originalAnnounce);
  usePlazaStore.setState({ announce });
  engine = new PlazaFloorEngine({ raf: () => 1, cancelRaf: () => undefined, now: () => 0 });
  snapshot = engine.getSnapshot();
  vi.mocked(usePlazaFloorEngine).mockImplementation(() => ({ engine, snapshot, reducedMotion: true }));
});

afterEach(() => {
  cleanup();
  engine.destroy();
  usePlazaStore.setState({ announce: originalAnnounce });
  resetPlazaStore();
  vi.restoreAllMocks();
});

describe("광장 바닥의 요청과 조작", () => {
  it("StrictMode와 목록·콜백 변경으로 같은 걷기 요청을 다시 실행하지 않는다", () => {
    const openCard = vi.spyOn(engine, "openPersonCard");
    usePlazaStore.getState().requestWalkTo({ personId: "p1" });
    const view = render(<StrictMode><PlazaFloorStage {...stageProps()} /></StrictMode>);
    expect(openCard).toHaveBeenCalledExactlyOnceWith("p1", "pointer", true);

    view.rerender(<StrictMode><PlazaFloorStage {...stageProps()} /></StrictMode>);
    expect(openCard).toHaveBeenCalledTimes(1);

    act(() => usePlazaStore.getState().requestWalkTo({ personId: "p1" }));
    expect(openCard).toHaveBeenCalledTimes(2);
  });

  it("저장소 초기화와 새 이동을 함께 받으면 재사용된 nonce라도 한 번 이동한다", () => {
    const openCard = vi.spyOn(engine, "openPersonCard");
    usePlazaStore.getState().requestWalkTo({ personId: "p1" });
    const firstNonce = usePlazaStore.getState().walkRequest?.nonce;
    const view = render(<StrictMode><PlazaFloorStage {...stageProps()} /></StrictMode>);
    expect(openCard).toHaveBeenCalledExactlyOnceWith("p1", "pointer", true);

    act(() => {
      resetPlazaStore();
      usePlazaStore.getState().requestWalkTo({ personId: "p2" });
      expect(usePlazaStore.getState().walkRequest?.nonce).toBe(firstNonce);
    });
    expect(openCard).toHaveBeenCalledTimes(2);
    expect(openCard).toHaveBeenLastCalledWith("p2", "pointer", true);
    view.rerender(<StrictMode><PlazaFloorStage {...stageProps()} /></StrictMode>);
    expect(openCard).toHaveBeenCalledTimes(2);
  });

  it("방 진입·복도 이탈·다른 방 이동을 onZoneChange로 즉시 알린다", () => {
    const onZoneChange = vi.fn();
    snapshot = { ...snapshot, layout: "landscape", zoneId: "bg3d-rigging" };
    const view = render(<PlazaFloorStage {...stageProps()} onZoneChange={onZoneChange} />);
    expect(onZoneChange).toHaveBeenCalledExactlyOnceWith("bg3d-rigging");

    // 같은 방에서 목록만 바뀌어도 중복 호출하지 않는다
    view.rerender(<PlazaFloorStage {...stageProps()} people={[fakePerson({ name: "새 작가" })]} onZoneChange={onZoneChange} />);
    expect(onZoneChange).toHaveBeenCalledTimes(1);

    // 복도 이탈(null)과 다른 방 재진입을 모두 전달한다
    snapshot = { ...snapshot, zoneId: null };
    view.rerender(<PlazaFloorStage {...stageProps()} onZoneChange={onZoneChange} />);
    expect(onZoneChange).toHaveBeenLastCalledWith(null);

    snapshot = { ...snapshot, zoneId: "story-directing" };
    view.rerender(<PlazaFloorStage {...stageProps()} onZoneChange={onZoneChange} />);
    expect(onZoneChange).toHaveBeenLastCalledWith("story-directing");
    expect(onZoneChange).toHaveBeenCalledTimes(3);
  });

  it("쪽지가 없는 마감·넘침(+N) 모집으로 걷기 요청이 오면 해당 분야 방으로 걸어간다", () => {
    const walkToZone = vi.spyOn(engine, "walkToZone");
    const walkToWorld = vi.spyOn(engine, "walkToWorld");
    snapshot = { ...snapshot, layout: "landscape", scale: 1 };
    const filledBgPost = fakePost({
      postId: "post-filled-bg3d",
      slots: [{ slotId: "s-bg", roleCode: "001.008", requiredCount: 1, filledIds: ["u-1"], budgetPerCutKrw: 20000, urgent: false }],
    });
    const overflowPosts = [1, 2, 3, 4].map((index) =>
      fakePost({
        postId: `post-story-${index}`,
        slots: [{ slotId: `s-${index}`, roleCode: "001.001", requiredCount: 1, filledIds: [], budgetPerCutKrw: 15000, urgent: false }],
      }),
    );

    render(<PlazaFloorStage {...stageProps()} posts={[filledBgPost, ...overflowPosts]} />);

    act(() => usePlazaStore.getState().requestWalkTo({ postId: "post-filled-bg3d" }));
    expect(walkToWorld).not.toHaveBeenCalled();
    expect(walkToZone).toHaveBeenLastCalledWith("bg3d-rigging");

    // 4번째 글·콘티 모집은 +N 넘침 처리되어 개별 쪽지가 없으므로 분야 방으로 폴백한다
    act(() => usePlazaStore.getState().requestWalkTo({ postId: "post-story-4" }));
    expect(walkToZone).toHaveBeenLastCalledWith("story-directing");
  });

  it("같은 사람의 갱신은 중복 낭독하지 않고 멀어졌다 다시 가까워지면 알린다", () => {
    snapshot = { ...snapshot, nearestId: "p1" };
    const view = render(<StrictMode><PlazaFloorStage {...stageProps()} /></StrictMode>);
    expect(announce).toHaveBeenCalledTimes(1);

    view.rerender(<StrictMode><PlazaFloorStage {...stageProps()} people={[fakePerson({ name: "하린 작가" })]} /></StrictMode>);
    expect(announce).toHaveBeenCalledTimes(1);

    snapshot = { ...snapshot, nearestId: null };
    view.rerender(<StrictMode><PlazaFloorStage {...stageProps()} /></StrictMode>);
    snapshot = { ...snapshot, nearestId: "p1" };
    view.rerender(<StrictMode><PlazaFloorStage {...stageProps()} /></StrictMode>);
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it("native 키보드 진입점은 도움말·이동·대화·정지를 유지하고 목록으로 나갈 수 있다", () => {
    const props = stageProps();
    const setKey = vi.spyOn(engine, "setKey");
    const stop = vi.spyOn(engine, "stop");
    const clearKeys = vi.spyOn(engine, "clearKeys");
    vi.spyOn(engine, "talkableId").mockReturnValue("p1");
    render(<PlazaFloorStage {...props} />);

    const floor = screen.getByRole("application", { name: plazaText("ko", "stage.aria") });
    const keyboard = screen.getByRole("button", { name: plazaText("ko", "stage.aria") });
    const skip = screen.getByRole("button", { name: plazaText("ko", "stage.skip") });
    expect(floor.hasAttribute("tabindex")).toBe(false);
    expect(keyboard.tabIndex).toBe(0);
    expect(document.getElementById(keyboard.getAttribute("aria-describedby") ?? "")?.textContent).toBe(plazaText("ko", "stage.help"));
    expect(skip.closest('[role="application"]')).toBeNull();
    expect(floor.querySelector("button button")).toBeNull();

    fireEvent.click(keyboard);
    expect(document.activeElement).toBe(keyboard);
    expect(props.onTalk).toHaveBeenCalledExactlyOnceWith("p1");
    vi.mocked(props.onTalk).mockClear();
    fireEvent.keyDown(keyboard, { key: "ArrowRight", code: "ArrowRight" });
    expect(setKey).toHaveBeenCalledWith("right", true);
    fireEvent.keyUp(keyboard, { key: "ArrowRight", code: "ArrowRight" });
    expect(setKey).toHaveBeenCalledWith("right", false);
    fireEvent.keyDown(keyboard, { key: "Enter" });
    expect(props.onTalk).toHaveBeenCalledExactlyOnceWith("p1");
    fireEvent.keyDown(keyboard, { key: "Escape" });
    expect(stop).toHaveBeenCalled();

    fireEvent.blur(keyboard);
    expect(clearKeys).toHaveBeenCalled();
    setKey.mockClear();
    fireEvent.keyDown(skip, { key: "ArrowRight" });
    expect(setKey).not.toHaveBeenCalled();
    fireEvent.click(skip);
    expect(usePlazaStore.getState().paneTab).toBe("people");
  });

  it("바닥 포인터 이동은 원래 좌표를 사용하고 키보드 조작에도 초점을 이어 준다", () => {
    const walk = vi.spyOn(engine, "walkToStagePoint");
    render(<PlazaFloorStage {...stageProps()} />);
    const floor = screen.getByTestId("plaza-spatial-floor-canvas");
    const keyboard = screen.getByRole("button", { name: plazaText("ko", "stage.aria") });
    const down = firePrimaryPointer(floor, "pointerdown", "mouse");
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(keyboard);
    firePrimaryPointer(floor, "pointerup", "mouse");
    expect(walk).toHaveBeenCalledExactlyOnceWith(30, 40);
    expect(document.activeElement).toBe(keyboard);
  });

  it("터치 세로 스크롤의 기본 동작을 취소하거나 이동 명령으로 바꾸지 않는다", () => {
    const walk = vi.spyOn(engine, "walkToStagePoint");
    render(<PlazaFloorStage {...stageProps()} />);
    const floor = screen.getByTestId("plaza-spatial-floor-canvas");
    expect(floor.classList.contains("[touch-action:pan-y]")).toBe(true);
    expect(firePrimaryPointer(floor, "pointerdown", "touch").defaultPrevented).toBe(false);
    expect(firePrimaryPointer(floor, "pointermove", "touch", 160).defaultPrevented).toBe(false);
    expect(firePrimaryPointer(floor, "pointerup", "touch", 160).defaultPrevented).toBe(false);
    expect(walk).not.toHaveBeenCalled();
  });

  it("바닥 안의 실제 보기 전환 버튼은 기본 초점과 클릭을 유지한다", () => {
    snapshot = { ...snapshot, layout: "portrait", mode: "fit", stageW: 375, stageH: 400, scale: 1 };
    const setMode = vi.spyOn(engine, "setMode");
    const walk = vi.spyOn(engine, "walkToStagePoint");
    render(<PlazaFloorStage {...stageProps()} />);
    const toggle = screen.getByRole("button", { name: plazaText("ko", "stage.follow") });
    toggle.focus();
    expect(firePrimaryPointer(toggle, "pointerdown", "mouse").defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(toggle);
    firePrimaryPointer(toggle, "pointerup", "mouse");
    expect(walk).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(setMode).toHaveBeenCalledExactlyOnceWith("follow");
  });

  it("근접 카드 배치는 하단 미니맵·HUD 회피 영역과 무대 하단 경계를 넘지 않는다", () => {
    const stage = { w: 800, h: 520 };
    const card = { w: 252, h: 264 };
    const minimapBox = { x: stage.w - 164 - 8, y: stage.h - 116 - 8, w: 164, h: 116 };
    const hudBox = { x: 8, y: stage.h - 56 - 8, w: 210, h: 56 };
    const placed = placeCard({
      anchor: { x: 710, y: 430, r: 24 },
      card,
      stage,
      me: null,
      avoidBoxes: [minimapBox, hudBox],
    });
    expect(placed.x).toBeGreaterThanOrEqual(8);
    expect(placed.y).toBeGreaterThanOrEqual(8);
    expect(placed.x + card.w).toBeLessThanOrEqual(stage.w - 8);
    expect(placed.y + card.h).toBeLessThanOrEqual(stage.h - 8);
    const overlapsMinimap =
      placed.x < minimapBox.x + minimapBox.w &&
      minimapBox.x < placed.x + card.w &&
      placed.y < minimapBox.y + minimapBox.h &&
      minimapBox.y < placed.y + card.h;
    expect(overlapsMinimap).toBe(false);
  });

  it("근접 카드는 닫기 단추·초상(studio)·모바일 콤팩트 띠·원고 도면 무사진 모드를 지원한다", () => {
    const onClose = vi.fn();
    const { container, rerender } = render(
      <PlazaPersonCard
        variant="float"
        x={20}
        y={20}
        animate={false}
        person={fakePerson()}
        fit={undefined}
        axes={[]}
        gate={{ ok: true }}
        confirmOpen={false}
        primaryId={null}
        visualMode="studio"
        onTalk={vi.fn()}
        onAssignIntent={vi.fn()}
        onConfirm={() => Promise.resolve()}
        onCancelConfirm={vi.fn()}
        onClose={onClose}
      />,
    );
    expect(container.querySelector("[data-plaza-cast-portrait]")).not.toBeNull();
    const closeBtn = screen.getByTestId("plaza-proximity-card-close");
    expect(closeBtn.className).toContain("min-h-11");
    expect(closeBtn.className).toContain("min-w-11");
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <PlazaZoneCard
        variant="band"
        x={0}
        y={0}
        animate={false}
        zone="character-art"
        peopleCount={2}
        visualMode="studio"
        onCompose={vi.fn()}
        onPresence={vi.fn()}
        onSeePeople={vi.fn()}
        onClose={onClose}
      />,
    );
    expect(container.querySelector("[data-plaza-zone-band='compact']")).not.toBeNull();
    expect(container.querySelector("img")?.getAttribute("width")).toBe("80");

    rerender(
      <PlazaZoneCard
        variant="float"
        x={20}
        y={20}
        animate={false}
        zone="character-art"
        peopleCount={2}
        visualMode="blueprint"
        onCompose={vi.fn()}
        onPresence={vi.fn()}
        onSeePeople={vi.fn()}
        onClose={onClose}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-plaza-zone-blueprint='character-art']")).not.toBeNull();

    rerender(
      <PlazaInteractiveMinimap
        portrait={false}
        activeZone="character-art"
        visualMode="blueprint"
        people={[]}
        posts={[]}
        onWalkToZone={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-plaza-minimap-art='character-art']")).toBeNull();
    expect(container.querySelector("[data-plaza-minimap-blueprint='character-art']")).not.toBeNull();
  });

  it("빈 광장 안내 카드는 모바일·낮은 무대에서 하단 콤팩트 가로 카드로, 데스크톱에서는 상단 10px 이상으로 고정된다", () => {
    const onExampleOn = vi.fn();
    const { container, rerender } = render(
      <PlazaFloorEmpty x={187} y={118} portrait stageH={300} onExampleOn={onExampleOn} />,
    );
    const mobileCard = container.querySelector<HTMLElement>("[data-plaza-floor-empty='true']");
    expect(mobileCard).not.toBeNull();
    expect(mobileCard?.getAttribute("data-plaza-floor-empty-layout")).toBe("compact");
    expect(mobileCard?.className).toContain("inset-x-2");
    expect(mobileCard?.className).toContain("bottom-2");
    expect(mobileCard?.style.transform).toBe("");
    const mobileBanner = screen.getByTestId("plaza-floor-empty-banner");
    expect(mobileBanner.className).toContain("size-11");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("h1, h2, h3")).toBeNull();
    expect(container.querySelector("[data-plaza-primary='true']")).toBeNull();
    expect(mobileCard?.textContent).not.toContain(plazaText("ko", "stage.stepWalk"));
    const cta = screen.getByRole("button", { name: plazaText("ko", "ex.on") });
    expect(cta.className).toContain("min-h-11");
    fireEvent.click(cta);
    expect(onExampleOn).toHaveBeenCalledTimes(1);

    // 가로형이어도 높이가 440px 미만이면 미니맵 토글(우하단)을 피하는 콤팩트 하단 카드를 쓴다.
    rerender(<PlazaFloorEmpty x={400} y={168} portrait={false} stageH={400} onExampleOn={onExampleOn} />);
    const wideCompact = container.querySelector<HTMLElement>("[data-plaza-floor-empty-layout='compact']");
    expect(wideCompact).not.toBeNull();
    expect(wideCompact?.className).toContain("left-2");
    expect(wideCompact?.className).toContain("right-16");

    // 데스크톱 가로형: y - cardH(204)가 10px 미만이어도 top >= 10px로 고정한다.
    rerender(<PlazaFloorEmpty x={500} y={188} portrait={false} stageH={440} onExampleOn={onExampleOn} />);
    const desktopCard = container.querySelector<HTMLElement>("[data-plaza-floor-empty='true']");
    expect(desktopCard?.getAttribute("data-plaza-floor-empty-layout")).toBe("float");
    expect(desktopCard?.style.transform).toMatch(/^translate3d\(500px, 10px, 0(?:px)?\) translateX\(-50%\)$/);
    expect(screen.getByTestId("plaza-floor-empty-banner").className).toContain("h-12");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("h1, h2, h3")).toBeNull();
    expect(container.querySelector("[data-plaza-primary='true']")).toBeNull();

    // 넉넉한 데스크톱 높이에서는 y - 204 그대로 배치한다.
    rerender(<PlazaFloorEmpty x={500} y={268} portrait={false} stageH={600} onExampleOn={onExampleOn} />);
    expect(desktopCard?.style.transform).toMatch(/^translate3d\(500px, 64px, 0(?:px)?\) translateX\(-50%\)$/);
  });

  it("건축 산책로는 가로형(3×2)과 세로형(2×3) 모두 방 내부를 가로지르지 않고 실제 통로 홈만 따른다", () => {
    for (const layout of ["landscape", "portrait"] as const) {
      const world = floorWorld(layout);
      const { container, unmount } = render(
        <PlazaZoneArchitectureSvg world={world} scale={0.5} activeZone="character-art" visualMode="studio" lightingId="daylight" />,
      );
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("[data-plaza-central-medallion='true']")).not.toBeNull();

      const hCorridors = [...container.querySelectorAll<SVGRectElement>("[data-plaza-corridor='horizontal']")];
      const vCorridors = [...container.querySelectorAll<SVGRectElement>("[data-plaza-corridor='vertical']")];
      expect(hCorridors).toHaveLength(layout === "landscape" ? 1 : 2);
      expect(vCorridors).toHaveLength(layout === "landscape" ? 2 : 1);

      for (const rectEl of [...hCorridors, ...vCorridors]) {
        const cx = Number(rectEl.getAttribute("x"));
        const cy = Number(rectEl.getAttribute("y"));
        const cw = Number(rectEl.getAttribute("width"));
        const ch = Number(rectEl.getAttribute("height"));
        for (const zone of world.zones) {
          const overlapsInterior =
            cx < zone.rect.x + zone.rect.w &&
            zone.rect.x < cx + cw &&
            cy < zone.rect.y + zone.rect.h &&
            zone.rect.y < cy + ch;
          expect(overlapsInterior).toBe(false);
        }
      }
      unmount();
    }
  });

  it("사람 카드 모바일 하단 띠(band)는 콤팩트 행·스크롤 경계·모드별 초상/도장·적합 미터를 유지한다", () => {
    const fit: PlazaFit = {
      role: "fits",
      genre: "fits",
      tools: "partly",
      budget: "fits",
      invitable: true,
      reasons: [],
      rank: 10,
    };
    const { container, rerender } = render(
      <PlazaPersonCard
        variant="band"
        x={0}
        y={0}
        animate={false}
        person={fakePerson({ provenance: "example", cutRateKrw: 18000 })}
        fit={fit}
        axes={["role", "genre", "tools", "budget"]}
        gate={{ ok: true }}
        confirmOpen={false}
        primaryId={null}
        visualMode="studio"
        bubbleText="지금 선화 가능해요"
        onTalk={vi.fn()}
        onAssignIntent={vi.fn()}
        onConfirm={() => Promise.resolve()}
        onCancelConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const frame = container.querySelector<HTMLElement>("[data-plaza-card='band']");
    expect(frame?.className).toContain("max-h-[calc(100%-16px)]");
    expect(frame?.className).toContain("overflow-y-auto");
    expect(frame?.className).toContain("overscroll-contain");
    expect(container.querySelector("[data-plaza-person-band='compact']")).not.toBeNull();
    const portraitEl = container.querySelector<HTMLElement>("[data-plaza-cast-portrait]");
    expect(portraitEl?.style.width).toBe("32px");
    expect(portraitEl?.style.height).toBe("32px");
    expect(frame?.textContent).toContain("컷당 18,000원");
    expect(frame?.textContent).toContain("지금 선화 가능해요");
    expect(frame?.textContent).toContain(plazaText("ko", "card.exampleNote"));
    expect(container.querySelector("[data-plaza-fit-meter]")).not.toBeNull();
    expect(container.querySelector("h1, h2, h3")).toBeNull();

    const onClose = vi.fn();
    rerender(
      <PlazaPersonCard
        variant="float"
        x={20}
        y={20}
        animate={false}
        person={fakePerson()}
        fit={undefined}
        axes={[]}
        gate={{ ok: false, reason: "no-slot" }}
        confirmOpen={false}
        primaryId={null}
        visualMode="blueprint"
        onTalk={vi.fn()}
        onAssignIntent={vi.fn()}
        onConfirm={() => Promise.resolve()}
        onCancelConfirm={vi.fn()}
        onClose={onClose}
      />,
    );
    rerender(
      <PlazaPersonCard
        variant="band"
        x={0}
        y={0}
        animate={false}
        person={fakePerson()}
        fit={undefined}
        axes={[]}
        gate={{ ok: false, reason: "no-slot" }}
        confirmOpen={false}
        primaryId={null}
        visualMode="blueprint"
        onTalk={vi.fn()}
        onAssignIntent={vi.fn()}
        onConfirm={() => Promise.resolve()}
        onCancelConfirm={vi.fn()}
        onClose={onClose}
      />,
    );
    expect(container.querySelector("[data-plaza-cast-portrait]")).toBeNull();
    expect(container.querySelector("[data-plaza-glyph]")).not.toBeNull();
    const blocked = container.querySelector<HTMLElement>("[data-plaza-assign-blocked='no-slot']");
    expect(blocked).not.toBeNull();
    expect(blocked?.className).not.toContain("truncate");
    const bandFrame = container.querySelector<HTMLElement>("[data-plaza-card='band']");
    fireEvent.keyDown(bandFrame!, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("열린 미니맵의 버튼 바깥 영역(제목·테두리)을 눌러도 바닥 보행으로 새어 나가지 않는다", () => {
    snapshot = { ...snapshot, layout: "landscape", mode: "fit", stageW: 800, stageH: 520, scale: 0.65 };
    const walk = vi.spyOn(engine, "walkToStagePoint");
    const steer = vi.spyOn(engine, "steerTo");
    render(<PlazaFloorStage {...stageProps()} />);

    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    const minimap = screen.getByTestId("plaza-interactive-minimap");
    const title = within(minimap).getByText(plazaText("ko", "minimap.title"));
    const panel = within(minimap).getByRole("group", { name: plazaText("ko", "minimap.title") });

    const downOnTitle = firePrimaryPointer(title, "pointerdown", "mouse");
    firePrimaryPointer(title, "pointerup", "mouse");
    expect(downOnTitle.defaultPrevented).toBe(false);

    const downOnPanel = firePrimaryPointer(panel, "pointerdown", "mouse");
    firePrimaryPointer(panel, "pointerup", "mouse");
    expect(downOnPanel.defaultPrevented).toBe(false);

    expect(walk).not.toHaveBeenCalled();
    expect(steer).not.toHaveBeenCalled();
  });

  it("미니맵은 세로 2열·가로 3열 격자, 모든 빈 자리 합산, 숫자 표시, Escape·바깥 클릭 닫기와 초점 복귀를 지킨다", () => {
    const multiSlotPost = fakePost({
      postId: "post-multi",
      slots: [
        { slotId: "s-full", roleCode: "001.003", requiredCount: 1, filledIds: ["u-filled"], budgetPerCutKrw: 18000, urgent: false },
        { slotId: "s-color", roleCode: "001.005", requiredCount: 2, filledIds: [], budgetPerCutKrw: 18000, urgent: false },
        { slotId: "s-bg3d", roleCode: "001.008", requiredCount: 3, filledIds: ["u-one"], budgetPerCutKrw: 20000, urgent: true },
      ],
    });
    const people = [
      fakePerson({ id: "p-color-1", zone: "coloring-vfx", roleCode: "001.005" }),
      fakePerson({ id: "p-color-2", zone: "coloring-vfx", roleCode: "001.005" }),
    ];

    const { container, rerender } = render(
      <PlazaInteractiveMinimap
        portrait={false}
        activeZone="coloring-vfx"
        visualMode="studio"
        people={people}
        posts={[multiSlotPost]}
        onWalkToZone={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("h1, h2, h3, [data-plaza-primary='true']")).toBeNull();
    expect(container.querySelector("[data-plaza-minimap-grid='3x2']")?.className).toContain("grid-cols-3");

    // 꽉 찬 1번 슬롯(character-art)은 빼고, 2·3번 빈자리(coloring-vfx=2, bg3d-rigging=2)를 모두 합산한다.
    const charBtn = screen.getByTestId("plaza-minimap-zone-character-art");
    expect(charBtn.querySelector("[data-plaza-minimap-openings-count]")).toBeNull();

    const colorBtn = screen.getByTestId("plaza-minimap-zone-coloring-vfx");
    expect(colorBtn.getAttribute("aria-description")).toBe("참여자 2명 · 모집 2명");
    expect(colorBtn.querySelector("[data-plaza-minimap-counts='coloring-vfx']")?.className).toContain("tabular-nums");
    expect(colorBtn.querySelector("[data-plaza-minimap-people-count='2']")?.textContent).toBe("2");
    expect(colorBtn.querySelector("[data-plaza-minimap-openings-count='2']")?.textContent).toBe("2");

    const bgBtn = screen.getByTestId("plaza-minimap-zone-bg3d-rigging");
    expect(bgBtn.querySelector("[data-plaza-minimap-openings-count='2']")?.textContent).toBe("2");

    // Escape로 닫으면 minimap toggle 버튼으로 초점이 돌아간다.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByTestId("plaza-interactive-minimap").getAttribute("data-plaza-minimap-open")).toBe("false");
    expect(document.activeElement).toBe(screen.getByTestId("plaza-minimap-toggle"));

    // 다시 열고 바깥 pointerdown으로 닫으면 초점이 토글로 돌아간다.
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(screen.getByTestId("plaza-interactive-minimap").getAttribute("data-plaza-minimap-open")).toBe("true");
    fireEvent.pointerDown(document.body);
    expect(screen.getByTestId("plaza-interactive-minimap").getAttribute("data-plaza-minimap-open")).toBe("false");
    expect(document.activeElement).toBe(screen.getByTestId("plaza-minimap-toggle"));

    // 세로형(portrait)에서는 2열(grid-cols-2) 격자로 그린다.
    rerender(
      <PlazaInteractiveMinimap
        portrait={true}
        activeZone="coloring-vfx"
        visualMode="studio"
        people={people}
        posts={[multiSlotPost]}
        onWalkToZone={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(container.querySelector("[data-plaza-minimap-grid='2x3']")?.className).toContain("grid-cols-2");
  });

  it("열린 미니맵(324×236)과 5·6번 구역 떠 있는 카드가 절대 겹치지 않는다", () => {
    snapshot = {
      ...snapshot,
      layout: "landscape",
      mode: "fit",
      stageW: 840,
      stageH: 520,
      scale: 0.65,
      offsetX: 0,
      offsetY: 0,
      cardFor: { kind: "zone", id: "production-ip" },
      cardOpenedBy: "pointer",
    };
    const { container } = render(<PlazaFloorStage {...stageProps()} />);

    // 미니맵을 열면 PlazaFloorStage가 minimapOpen 상태를 카드 배치기에 넘긴다.
    fireEvent.click(screen.getByTestId("plaza-minimap-toggle"));
    expect(screen.getByTestId("plaza-interactive-minimap").getAttribute("data-plaza-minimap-open")).toBe("true");

    const cardFrame = container.querySelector<HTMLElement>("[data-plaza-card='float']")?.parentElement;
    expect(cardFrame).not.toBeNull();
    const match = cardFrame?.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
    expect(match).not.toBeNull();
    const cardX = Number(match?.[1] ?? 0);
    const cardY = Number(match?.[2] ?? 0);
    const cardBox = { x: cardX, y: cardY, w: 252, h: 264 };
    const openMinimapBox = { x: 840 - 324 - 8, y: 520 - 236 - 8, w: 324, h: 236 };
    const overlapsOpenMinimap =
      cardBox.x < openMinimapBox.x + openMinimapBox.w &&
      openMinimapBox.x < cardBox.x + cardBox.w &&
      cardBox.y < openMinimapBox.y + openMinimapBox.h &&
      openMinimapBox.y < cardBox.y + cardBox.h;
    expect(overlapsOpenMinimap).toBe(false);
  });

  it("근접 카드를 × 또는 Escape로 닫으면 바닥 키보드 버튼으로 초점이 돌아온다", () => {
    const closeCard = vi.spyOn(engine, "closeCard");
    snapshot = {
      ...snapshot,
      layout: "landscape",
      mode: "fit",
      stageW: 840,
      stageH: 520,
      scale: 0.65,
      cardFor: { kind: "person", id: "p1" },
      cardOpenedBy: "pointer",
    };
    render(<PlazaFloorStage {...stageProps()} />);
    const keyboard = screen.getByRole("button", { name: plazaText("ko", "stage.aria") });

    const closeBtn = screen.getByTestId("plaza-proximity-card-close");
    closeBtn.focus();
    fireEvent.click(closeBtn);
    expect(closeCard).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(keyboard);

    closeBtn.focus();
    fireEvent.keyDown(closeBtn, { key: "Escape" });
    expect(closeCard).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(keyboard);
  });
});
