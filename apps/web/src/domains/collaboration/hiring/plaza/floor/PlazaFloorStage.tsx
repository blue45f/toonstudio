/**
 * 걸어 다니는 2D 광장 바닥. 캐릭터 보기(전신 캐릭터)와 원고 도면 보기(얼굴 없는 도장) 둘 다 같은 6칸 위에 그린다.
 * 전광판·"예시" 표지는 바닥 그림 위가 아니라 무대 아래 띠(PlazaStageFooter)에 둔다.
 * 위치는 엔진 안 숫자이고 화면에는 transform만 쓴다. React는 엔진의 이산 스냅숏(칸·카드·걷는 중)만 받는다.
 * 루트 test id는 무대 크기가 0이어도 늘 렌더한다(그때는 배치·rAF 없음).
 */

import { LocateFixed, Maximize2 } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";

import { PlazaFortuneModalCard } from "../avatar/PlazaFortuneModalCard";
import type { PlazaLiveStageState } from "../avatar/use-plaza-live-stage";
import { visibleAxes } from "../plaza-fit";
import { availabilityCopyKey, usePlazaCopy } from "../plaza-copy";
import { zoneOfRole } from "../plaza-guild-icons";
import { usePlazaStore } from "../plaza-store";
import type { PlazaWalkRequest } from "../plaza-store";
import type { InviteGate, PlazaData, PlazaFit, PlazaLiveness, PlazaPerson, PlazaPost, PlazaPrimaryId, PlazaSelf, PlazaZoneId } from "../plaza-types";

import { PlazaFloorEmpty } from "./PlazaFloorEmpty";
import { PlazaFloorLayer } from "./PlazaFloorLayer";
import { PlazaFloorStageCard } from "./PlazaFloorStageCard";
import { PlazaInteractiveMinimap } from "./PlazaInteractiveMinimap";
import { floorWorld } from "./plaza-floor-world";
import { usePlazaFloorEngine } from "./use-plaza-floor-engine";
import { usePlazaFloorInput } from "./use-plaza-floor-input";
import { usePlazaFloorStreamMotion } from "./use-plaza-floor-stream-motion";
import { layoutNotes } from "./plaza-floor-tokens";
import { layoutSeats } from "./plaza-floor-seats";

export interface PlazaFloorEngineOptions {
  readonly raf: (cb: FrameRequestCallback) => number;
  readonly cancelRaf: (id: number) => void;
  readonly now: () => number;
  readonly initialSize?: { readonly w: number; readonly h: number };
}

export interface PlazaFloorStageProps {
  readonly people: readonly PlazaPerson[];
  readonly posts: readonly PlazaPost[];
  readonly self: PlazaSelf;
  readonly liveness: PlazaLiveness;
  readonly selectedPostId: string | null;
  readonly selectedSlotId: string | null;
  readonly matchIds: ReadonlySet<string>;
  readonly primaryId: PlazaPrimaryId | null;
  readonly fitFor: (personId: string) => PlazaFit | undefined;
  readonly inviteGate: (personId: string) => InviteGate;
  readonly onTalk: (personId: string) => void;
  /** 확인 줄 [넣기] 뒤에만. 실패 시 PlazaWriteError를 담아 throw → 카드에 사유. */
  readonly onAssign: (personId: string) => Promise<void>;
  readonly onSelectPost: (postId: string) => void;
  readonly onFilterPeopleByZone: (zone: PlazaZoneId) => void;
  readonly onNearbyChange: (personId: string | null, invitable: boolean) => void;
  readonly onZoneChange?: (zoneId: PlazaZoneId | null) => void;
  readonly exampleMode: boolean;
  readonly startZone: PlazaZoneId | null;
  readonly onComposeInZone: (zone: PlazaZoneId) => void;
  readonly onPresenceInZone: (zone: PlazaZoneId) => void;
  readonly onExampleOn: () => void;
  readonly onFloorCardOpen?: () => void;
  readonly streamEvents: PlazaData["streamEvents"];
  readonly liveStage?: PlazaLiveStageState;
  /** 시험 전용. */
  readonly engineOptions?: PlazaFloorEngineOptions;
}

const KNOWN_LIVENESS: ReadonlySet<PlazaLiveness> = new Set(["live", "polling", "stale"]);

export function PlazaFloorStage(props: PlazaFloorStageProps) {
  const copy = usePlazaCopy();
  const { pc } = copy;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const keyboardRef = useRef<HTMLButtonElement | null>(null);
  const helpId = useId();
  const { engine, snapshot, reducedMotion } = usePlazaFloorEngine(rootRef, props.startZone, props.engineOptions);
  const walkRequest = usePlazaStore((s) => s.walkRequest);
  const { fitFor, inviteGate, onTalk, onNearbyChange, onFloorCardOpen, selectedSlotId, selectedPostId, liveStage } = props;
  const visualMode = liveStage?.visualMode ?? "studio";

  // 모바일 하단 띠 충돌 방지: 바닥 근접 카드와 작업 요청 팁 카드는 상호 배타적으로 열린다.
  const cardOpen = snapshot.cardFor !== null;
  const fortuneOpen = Boolean(liveStage?.fortuneOpen);
  const prevCardOpenRef = useRef(false);
  const prevFortuneOpenRef = useRef(false);
  const handleCloseFortune = useEffectEvent(() => {
    if (onFloorCardOpen) onFloorCardOpen();
    else liveStage?.closeFortune();
  });
  useEffect(() => {
    const justOpened = cardOpen && !prevCardOpenRef.current;
    prevCardOpenRef.current = cardOpen;
    if (justOpened && fortuneOpen) {
      handleCloseFortune();
    }
  }, [cardOpen, fortuneOpen]);
  useEffect(() => {
    const justOpened = fortuneOpen && !prevFortuneOpenRef.current;
    prevFortuneOpenRef.current = fortuneOpen;
    if (justOpened && engine.getSnapshot().cardFor !== null) {
      engine.closeCard();
    }
  }, [fortuneOpen, engine]);

  // 다중 탭 실시간 보행 좌표 브로드캐스트 리스너 연결
  useEffect(() => {
    engine.setMoveSampleListener(liveStage ? liveStage.broadcastSelfMove : null);
    return () => engine.setMoveSampleListener(null);
  }, [engine, liveStage]);

  // 서버가 응답하지 않는 동안에는 서버 토큰을 그리지 않는다(예시는 사용자가 켠 것이라 남긴다).
  const down = props.liveness === "down";
  const people = useMemo(() => (down ? props.people.filter((p) => p.provenance === "example") : props.people), [down, props.people]);
  const posts = useMemo(() => (down ? props.posts.filter((p) => p.provenance === "example") : props.posts), [down, props.posts]);
  const world = snapshot.layout ? floorWorld(snapshot.layout) : null;
  const s = snapshot.scale;

  const seats = useMemo(
    () => (world ? layoutSeats(world, people, s, selectedSlotId ? (p) => fitFor(p.id)?.rank : undefined) : null),
    [world, people, s, selectedSlotId, fitFor],
  );
  const notes = useMemo(() => (world ? layoutNotes(world, posts, s) : []), [world, posts, s]);
  const axes = useMemo(
    () => (selectedSlotId && seats ? visibleAxes(seats.seated.map((e) => fitFor(e.person.id)).filter((f): f is PlazaFit => f !== undefined)) : []),
    [selectedSlotId, seats, fitFor],
  );

  useEffect(() => {
    engine.setPeople(seats ? seats.seated.map((e) => ({ id: e.person.id, x: e.person && e.x, y: e.y })) : []);
  }, [engine, seats]);

  const announce = useCallback((text: string) => usePlazaStore.getState().announce(text), []);
  const statusOf = useCallback((p: PlazaPerson) => pc(availabilityCopyKey(p.availability)), [pc]);

  // 카드가 바뀌면 셸에 알린다(넣을 수 있는지 함께).
  const cardPersonId = snapshot.cardFor?.kind === "person" ? snapshot.cardFor.id : null;
  useEffect(() => {
    onNearbyChange(cardPersonId, cardPersonId ? inviteGate(cardPersonId).ok : false);
  }, [cardPersonId, inviteGate, onNearbyChange]);

  // 멈춰서 저절로 열린 근접 카드만 한 번 낭독한다.
  const announcedNearestId = useRef<string | null>(null);
  const announceNearby = useEffectEvent((personId: string) => {
    const person = people.find((p) => p.id === personId);
    if (person) {
      const role = copy.roleShort ? copy.roleShort(person.roleCode) : person.roleCode;
      announce(pc("sr.near", { name: person.name, role, status: statusOf(person) }));
    }
  });
  useEffect(() => {
    if (announcedNearestId.current === snapshot.nearestId) return;
    announcedNearestId.current = snapshot.nearestId;
    if (snapshot.nearestId) announceNearby(snapshot.nearestId);
  }, [snapshot.nearestId]);

  // 칸에 들어가 600ms 머물면 칸 이름을 낭독한다(처음 자리는 셸이 알린다).
  const firstZone = useRef(true);
  useEffect(() => {
    const zone = snapshot.zoneId;
    if (firstZone.current) {
      firstZone.current = zone === null;
      return undefined;
    }
    if (!zone) return undefined;
    const timer = window.setTimeout(() => announce(pc("sr.zone", { zone: pc(`zone.${zoneShortKey(zone)}`) })), 600);
    return () => window.clearTimeout(timer);
  }, [snapshot.zoneId, announce, pc]);

  // 현재 서 있는 방(snapshot.zoneId)을 셸에 즉시 전달한다(복도 이탈 null 포함).
  const reportZoneChange = useEffectEvent((zoneId: PlazaZoneId | null) => {
    props.onZoneChange?.(zoneId);
  });
  const reportedZoneRef = useRef<PlazaZoneId | null | undefined>(undefined);
  useEffect(() => {
    if (reportedZoneRef.current === undefined && snapshot.layout === null && snapshot.zoneId === null) return;
    if (reportedZoneRef.current === snapshot.zoneId) return;
    reportedZoneRef.current = snapshot.zoneId;
    reportZoneChange(snapshot.zoneId);
  }, [snapshot.layout, snapshot.zoneId]);

  // 사람 목록의 [바닥에서 보기]·쪽지 요청으로 걷는다.
  const handledWalk = useRef<{ request: PlazaWalkRequest; engine: typeof engine } | null>(null);
  const handleWalkRequest = useEffectEvent((request: PlazaWalkRequest, currentEngine: typeof engine) => {
    if (request.kind === "person") currentEngine.openPersonCard(request.id, "pointer", true);
    else if (request.kind === "zone") currentEngine.walkToZone(request.id as PlazaZoneId);
    else {
      const note = notes.find((n) => n.kind === "note" && n.postId === request.id);
      if (note) {
        currentEngine.walkToWorld({ x: note.x, y: note.y + 48 }, false);
        return;
      }
      const post = props.posts.find((entry) => entry.postId === request.id);
      if (post) {
        const primaryZone: PlazaZoneId = post.slots[0] ? zoneOfRole(post.slots[0].roleCode) : "production-ip";
        currentEngine.walkToZone(primaryZone);
      }
    }
  });
  useEffect(() => {
    if (!walkRequest || (handledWalk.current?.request === walkRequest && handledWalk.current.engine === engine)) return;
    handledWalk.current = { request: walkRequest, engine };
    handleWalkRequest(walkRequest, engine);
  }, [walkRequest, engine]);

  // 예시를 처음 켜면 예시 한 사람 쪽으로 걸어가 카드를 연 채로 시작한다.
  const introDone = useRef(false);
  useEffect(() => {
    if (!props.exampleMode || introDone.current || !seats) return;
    const first = [...seats.seated].filter((e) => e.person.provenance === "example").sort((a, b) => (a.person.id < b.person.id ? -1 : 1))[0];
    if (!first) return;
    introDone.current = true;
    engine.openPersonCard(first.person.id, "pointer", true);
  }, [props.exampleMode, seats, engine]);

  usePlazaFloorStreamMotion({
    rootRef,
    engine,
    events: props.streamEvents,
    notes,
    people,
    reduced: reducedMotion,
    announceJoined: useCallback((p: PlazaPerson) => announce(pc("sr.joined", { name: p.name })), [announce, pc]),
  });

  const assignIntent = () => {
    const card = engine.getSnapshot().cardFor;
    if (!card || card.kind !== "person") return;
    const gate = inviteGate(card.id);
    if (gate.ok && selectedPostId && selectedSlotId) {
      usePlazaStore.getState().openAssignConfirm({ personId: card.id, postId: selectedPostId, slotId: selectedSlotId });
      return;
    }
    const reason = gate.ok ? "no-slot" : gate.reason;
    announce(pc("sr.noAssign", { reason: pc(gateReasonKey(reason)) }));
  };
  const input = usePlazaFloorInput(engine, {
    talkTo: onTalk,
    assignIntent,
    cardOpened: () => undefined,
    triggerEmote: liveStage?.triggerEmote,
  });

  const serverEmpty = !props.people.some((p) => p.provenance === "server") && !props.posts.some((p) => p.provenance !== "example");
  const showEmpty = Boolean(world) && serverEmpty && !props.exampleMode && KNOWN_LIVENESS.has(props.liveness);
  const portrait = snapshot.layout === "portrait";
  const showLabels = !(portrait && snapshot.mode === "fit");
  const [minimapOpenDesktop, setMinimapOpenDesktop] = useState(false);
  const [minimapOpenMobile, setMinimapOpenMobile] = useState(false);
  const minimapOpen = portrait ? minimapOpenMobile : minimapOpenDesktop;
  const setMinimapOpen = portrait ? setMinimapOpenMobile : setMinimapOpenDesktop;
  const focusFloorKeyboard = useCallback(() => {
    keyboardRef.current?.focus({ preventScroll: true });
  }, []);

  const handleStageKeyDown = useEffectEvent((event: globalThis.KeyboardEvent) => {
    input.onStageKeyDown(event);
  });
  const handleStageKeyUp = useEffectEvent((event: globalThis.KeyboardEvent) => {
    input.onStageKeyUp(event);
  });
  const handleStageFocusOut = useEffectEvent((event: FocusEvent) => {
    const root = rootRef.current;
    const next = event.relatedTarget;
    if (!root || !(next instanceof Node) || !root.contains(next)) {
      input.onBlur();
      return;
    }
    if (
      next !== keyboardRef.current &&
      next instanceof HTMLElement &&
      next.closest(
        "[data-plaza-card], [data-testid='plaza-interactive-minimap'], [data-testid='plaza-fortune-card'], input, textarea, select, [contenteditable='true']",
      )
    ) {
      input.onBlur();
    }
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const onKeyDown = (event: globalThis.KeyboardEvent) => handleStageKeyDown(event);
    const onKeyUp = (event: globalThis.KeyboardEvent) => handleStageKeyUp(event);
    const onFocusOut = (event: FocusEvent) => handleStageFocusOut(event);
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("keyup", onKeyUp);
    root.addEventListener("focusout", onFocusOut);
    return () => {
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("keyup", onKeyUp);
      root.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return (
    <>
      <div
        ref={rootRef}
        data-testid="plaza-spatial-floor-canvas"
        data-plaza-layout={snapshot.layout ?? "none"}
        data-plaza-view={snapshot.mode}
        data-plaza-visual={visualMode}
        role="application"
        aria-roledescription={pc("stage.role")}
        aria-label={pc("stage.aria")}
        onPointerDown={(event) => {
          input.onPointerDown(event);
          const target = event.target instanceof Element ? event.target : null;
          if (event.button === 0 && event.isPrimary && !target?.closest("button, a, input, [data-plaza-card], [data-testid='plaza-fortune-card'], [data-testid='plaza-interactive-minimap']")) {
            // 뒤따르는 mousedown의 초점 이동만 막고 터치 스크롤은 유지한다.
            if (event.pointerType === "mouse") event.preventDefault();
            keyboardRef.current?.focus({ preventScroll: true });
          }
        }}
        onPointerMove={input.onPointerMove}
        onPointerUp={input.onPointerUp}
        onPointerCancel={input.onPointerCancel}
        className="relative h-full w-full select-none overflow-hidden bg-canvas [touch-action:pan-y]"
      >
        <button
          ref={keyboardRef}
          type="button"
          aria-label={pc("stage.aria")}
          aria-describedby={helpId}
          onClick={(event) => {
            event.currentTarget.focus();
            input.activateNearest();
          }}
          onKeyDown={input.onKeyDown}
          onKeyUp={input.onKeyUp}
          onBlur={input.onBlur}
          className="pointer-events-none absolute inset-0 z-[5] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
        />
        <p id={helpId} className="sr-only">
          {pc("stage.help")}
        </p>

        {world && seats ? (
          <PlazaFloorLayer
            engine={engine}
            world={world}
            scale={s}
            zoneId={snapshot.zoneId}
            moving={snapshot.moving}
            facing={snapshot.facing}
            seats={seats}
            notes={notes}
            people={people}
            posts={posts}
            self={props.self}
            showLabels={showLabels}
            selectedPostId={selectedPostId}
            selectedSlotId={selectedSlotId}
            matchIds={props.matchIds}
            liveStage={liveStage}
            onSelectPost={props.onSelectPost}
            onFilterPeopleByZone={props.onFilterPeopleByZone}
            onComposeInZone={props.onComposeInZone}
          />
        ) : null}
        {world ? (
          <PlazaFloorStageCard
            liveStage={liveStage}
            engine={engine}
            snapshot={snapshot}
            people={people}
            seats={seats}
            axes={axes}
            reducedMotion={reducedMotion}
            primaryId={props.primaryId}
            selectedPostId={selectedPostId}
            selectedSlotId={selectedSlotId}
            minimapOpen={minimapOpen}
            fitFor={fitFor}
            inviteGate={inviteGate}
            onTalk={onTalk}
            onAssign={props.onAssign}
            onComposeInZone={props.onComposeInZone}
            onPresenceInZone={props.onPresenceInZone}
            onFilterPeopleByZone={props.onFilterPeopleByZone}
            onCloseFocusFloor={focusFloorKeyboard}
          />
        ) : null}
        {liveStage ? (
          <PlazaFortuneModalCard
            open={liveStage.fortuneOpen}
            fortuneIndex={liveStage.fortuneIndex}
            onRedraw={liveStage.redrawFortune}
            onShareToChat={liveStage.shareFortuneToChat}
            onClose={liveStage.closeFortune}
          />
        ) : null}
        {showEmpty ? (
          <PlazaFloorEmpty
            x={snapshot.stageW / 2}
            y={snapshot.stageH / 2 - 32}
            portrait={portrait}
            stageH={snapshot.stageH}
            onExampleOn={props.onExampleOn}
          />
        ) : null}
        {world ? (
          <PlazaInteractiveMinimap
            portrait={portrait}
            activeZone={snapshot.zoneId}
            visualMode={visualMode}
            people={people}
            posts={posts}
            open={minimapOpen}
            onOpenChange={setMinimapOpen}
            onWalkToZone={(zone) => engine.walkToZone(zone)}
          />
        ) : null}
        {portrait ? (
          <button
            type="button"
            onClick={() => engine.setMode(snapshot.mode === "fit" ? "follow" : "fit")}
            aria-label={pc(snapshot.mode === "fit" ? "stage.follow" : "stage.fit")}
            title={pc(snapshot.mode === "fit" ? "stage.follow" : "stage.fit")}
            className="absolute right-2 top-2 z-[6] inline-flex size-11 items-center justify-center rounded-lg border border-line-strong bg-canvas text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {snapshot.mode === "fit" ? <LocateFixed aria-hidden="true" size={18} strokeWidth={1.5} /> : <Maximize2 aria-hidden="true" size={18} strokeWidth={1.5} />}
          </button>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => usePlazaStore.getState().setPaneTab("people")}
        className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:m-2 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:border focus:border-line-strong focus:bg-canvas focus:px-3 focus:text-[13px] focus:text-fg"
      >
        {pc("stage.skip")}
      </button>
    </>
  );
}

function zoneShortKey(zone: PlazaZoneId): "story" | "character" | "coloring" | "bg3d" | "lettering" | "production" {
  const map = {
    "story-directing": "story",
    "character-art": "character",
    "coloring-vfx": "coloring",
    "bg3d-rigging": "bg3d",
    "lettering-global": "lettering",
    "production-ip": "production",
  } as const;
  return map[zone];
}

function gateReasonKey(reason: Extract<InviteGate, { ok: false }>["reason"]) {
  const map = {
    example: "assign.exampleBlocked",
    "not-mine": "assign.notMine",
    deadline: "assign.deadline",
    full: "assign.full",
    "no-slot": "assign.noSlot",
    guest: "assign.guest",
    offline: "assign.offline",
  } as const;
  return map[reason];
}
