/**
 * 무대 위 근접 카드 배치기: 엔진 스냅숏의 `cardFor`(사람 또는 칸)를 가로형 떠 있는 카드 또는 세로형 하단 띠로 그린다.
 * 실제 카드 높이(`offsetHeight`, 초기 폴백 264px)와 우하단 미니맵(닫힘/열림) 회피 영역을 반영해 잘림·겹침을 막는다.
 */

import { useLayoutEffect, useState } from "react";

import { normalizeSpeakerKey } from "../avatar/plaza-avatar-catalog";
import type { PlazaLiveStageState } from "../avatar/use-plaza-live-stage";
import { usePlazaStore } from "../plaza-store";
import type { FitAxis, InviteGate, PlazaFit, PlazaPerson, PlazaPrimaryId, PlazaZoneId } from "../plaza-types";

import type { FloorSnapshot, PlazaFloorEngine } from "./PlazaFloorEngine";
import { CARD_WIDTH_PX, PlazaPersonCard, PlazaZoneCard } from "./PlazaProximityCard";
import { CARD_INSET_PX, placeCard } from "./plaza-floor-card-place";
import type { CardBox } from "./plaza-floor-card-place";
import type { SeatLayout } from "./plaza-floor-seats";
import { FLOOR_SIGN_BAND, floorWorld } from "./plaza-floor-world";

const FALLBACK_CARD_H = 264;
const TOKEN_RADIUS_PX = 24;
const MINIMAP_CLOSED_AVOID_W = 54;
const MINIMAP_CLOSED_AVOID_H = 54;
const MINIMAP_OPEN_AVOID_W = 324;
const MINIMAP_OPEN_AVOID_H = 236;

export interface PlazaFloorStageCardProps {
  readonly engine: PlazaFloorEngine;
  readonly snapshot: FloorSnapshot;
  readonly people: readonly PlazaPerson[];
  readonly seats: SeatLayout | null;
  readonly axes: readonly FitAxis[];
  readonly reducedMotion: boolean;
  readonly primaryId: PlazaPrimaryId | null;
  readonly selectedPostId: string | null;
  readonly selectedSlotId: string | null;
  readonly minimapOpen?: boolean;
  readonly liveStage?: PlazaLiveStageState;
  readonly fitFor: (personId: string) => PlazaFit | undefined;
  readonly inviteGate: (personId: string) => InviteGate;
  readonly onTalk: (personId: string) => void;
  readonly onAssign: (personId: string) => Promise<void>;
  readonly onComposeInZone: (zone: PlazaZoneId) => void;
  readonly onPresenceInZone: (zone: PlazaZoneId) => void;
  readonly onFilterPeopleByZone: (zone: PlazaZoneId) => void;
  readonly onCloseFocusFloor?: () => void;
}

export function PlazaFloorStageCard(props: PlazaFloorStageCardProps) {
  const { engine, snapshot, people, seats, axes, reducedMotion, primaryId, selectedPostId, selectedSlotId, liveStage } = props;
  const assignConfirmFor = usePlazaStore((s) => s.assignConfirmFor);
  const [cardEl, setCardEl] = useState<HTMLDivElement | null>(null);
  const [measuredH, setMeasuredH] = useState<number>(FALLBACK_CARD_H);

  const target = snapshot.cardFor;
  const visualMode = liveStage?.visualMode ?? "studio";
  const variant = snapshot.layout === "portrait" ? "band" : "float";
  const targetKey = target && snapshot.layout
    ? `${target.kind}:${target.id}:${variant}:${visualMode}:${Boolean(assignConfirmFor)}`
    : null;

  useLayoutEffect(() => {
    if (!targetKey || !cardEl) {
      setMeasuredH(FALLBACK_CARD_H);
      return undefined;
    }
    const measure = () => {
      const h = cardEl.offsetHeight ?? 0;
      setMeasuredH(h > 0 ? h : FALLBACK_CARD_H);
    };
    measure();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(cardEl);
    return () => observer.disconnect();
  }, [targetKey, cardEl]);

  if (!target || !snapshot.layout) return null;

  const animate = !reducedMotion && snapshot.cardOpenedBy !== null;
  const stage = { w: snapshot.stageW, h: snapshot.stageH };
  const minimapW = props.minimapOpen ? MINIMAP_OPEN_AVOID_W : MINIMAP_CLOSED_AVOID_W;
  const minimapH = props.minimapOpen ? MINIMAP_OPEN_AVOID_H : MINIMAP_CLOSED_AVOID_H;
  const avoidBoxes: readonly CardBox[] = variant === "float"
    ? [
        {
          x: Math.max(CARD_INSET_PX, stage.w - minimapW - CARD_INSET_PX),
          y: Math.max(CARD_INSET_PX, stage.h - minimapH - CARD_INSET_PX),
          w: minimapW,
          h: minimapH,
        },
      ]
    : [];

  const closeAll = () => {
    usePlazaStore.getState().closeAssignConfirm();
    engine.closeCard();
    props.onCloseFocusFloor?.();
  };

  if (target.kind === "person") {
    const person = people.find((entry) => entry.id === target.id);
    if (!person) return null;
    const seat = seats?.seated.find((entry) => entry.person.id === person.id);
    const anchor = seat
      ? { x: snapshot.offsetX + seat.x * snapshot.scale, y: snapshot.offsetY + seat.y * snapshot.scale, r: TOKEN_RADIUS_PX }
      : { x: stage.w / 2, y: stage.h / 2, r: TOKEN_RADIUS_PX };
    const pos = variant === "float"
      ? placeCard({ anchor, card: { w: CARD_WIDTH_PX, h: measuredH }, stage, me: snapshot.cardMe, avoidBoxes })
      : { x: 0, y: 0 };
    const confirmOpen = Boolean(
      assignConfirmFor &&
        assignConfirmFor.personId === person.id &&
        assignConfirmFor.postId === selectedPostId &&
        assignConfirmFor.slotId === selectedSlotId,
    );
    const speakerKey = normalizeSpeakerKey(person.name);
    const bubbleText = liveStage?.speechBySpeaker.get(person.id)?.text ?? liveStage?.speechBySpeaker.get(speakerKey)?.text ?? null;

    return (
      <PlazaPersonCard
        cardRef={setCardEl}
        variant={variant}
        x={pos.x}
        y={pos.y}
        animate={animate}
        person={person}
        fit={props.fitFor(person.id)}
        axes={axes}
        gate={props.inviteGate(person.id)}
        confirmOpen={confirmOpen}
        primaryId={primaryId}
        visualMode={visualMode}
        bubbleText={bubbleText}
        onTalk={() => props.onTalk(person.id)}
        onAssignIntent={() => {
          if (selectedPostId && selectedSlotId) {
            usePlazaStore.getState().openAssignConfirm({ personId: person.id, postId: selectedPostId, slotId: selectedSlotId });
          }
        }}
        onConfirm={async () => {
          await props.onAssign(person.id);
          usePlazaStore.getState().closeAssignConfirm();
        }}
        onCancelConfirm={() => usePlazaStore.getState().closeAssignConfirm()}
        onClose={closeAll}
      />
    );
  }

  const world = floorWorld(snapshot.layout);
  const zoneRect = world.zones.find((entry) => entry.id === target.id)?.rect;
  const anchor = zoneRect
    ? {
        x: snapshot.offsetX + (zoneRect.x + zoneRect.w / 2) * snapshot.scale,
        y: snapshot.offsetY + (zoneRect.y + FLOOR_SIGN_BAND / 2) * snapshot.scale,
        r: TOKEN_RADIUS_PX,
      }
    : { x: stage.w / 2, y: stage.h / 2, r: TOKEN_RADIUS_PX };
  const pos = variant === "float"
    ? placeCard({ anchor, card: { w: CARD_WIDTH_PX, h: measuredH }, stage, me: snapshot.cardMe, avoidBoxes })
    : { x: 0, y: 0 };
  const peopleCount = people.filter((person) => person.zone === target.id).length;

  return (
    <PlazaZoneCard
      cardRef={setCardEl}
      variant={variant}
      x={pos.x}
      y={pos.y}
      animate={animate}
      zone={target.id}
      peopleCount={peopleCount}
      visualMode={visualMode}
      onCompose={() => {
        engine.closeCard();
        props.onComposeInZone(target.id);
      }}
      onPresence={() => {
        engine.closeCard();
        props.onPresenceInZone(target.id);
      }}
      onSeePeople={() => {
        engine.closeCard();
        props.onFilterPeopleByZone(target.id);
      }}
      onClose={closeAll}
    />
  );
}
