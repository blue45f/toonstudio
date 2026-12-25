// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { plazaText } from "../plaza-copy";
import { fakePerson, fakePlazaData } from "../plaza-shell.test-fixtures";
import { resetPlazaStore, usePlazaStore } from "../plaza-store";

import { PlazaFloorEngine } from "./PlazaFloorEngine";
import type { FloorSnapshot } from "./PlazaFloorEngine";
import { PlazaFloorStage } from "./PlazaFloorStage";
import type { PlazaFloorStageProps } from "./PlazaFloorStage";
import { PlazaInteractiveMinimap } from "./PlazaInteractiveMinimap";
import { PlazaPersonCard, PlazaZoneCard } from "./PlazaProximityCard";
import { placeCard } from "./plaza-floor-card-place";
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
});
