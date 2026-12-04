/**
 * 무대 위 근접 카드 배치기: 엔진 스냅숏의 `cardFor`(사람 또는 칸)를 가로형 떠 있는 카드 또는 세로형 하단 띠로 그린다.
 */

import { normalizeSpeakerKey } from "../avatar/plaza-avatar-catalog";
import type { PlazaLiveStageState } from "../avatar/use-plaza-live-stage";
import { usePlazaStore } from "../plaza-store";
import type { FitAxis, InviteGate, PlazaFit, PlazaPerson, PlazaPrimaryId, PlazaZoneId } from "../plaza-types";

import type { FloorSnapshot, PlazaFloorEngine } from "./PlazaFloorEngine";
import { CARD_WIDTH_PX, PlazaPersonCard, PlazaZoneCard } from "./PlazaProximityCard";
import { placeCard } from "./plaza-floor-card-place";
import type { SeatLayout } from "./plaza-floor-seats";
import { FLOOR_SIGN_BAND, floorWorld } from "./plaza-floor-world";

const EST_PERSON_CARD_H = 160;
const EST_ZONE_CARD_H = 104;
const TOKEN_RADIUS_PX = 24;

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
  readonly liveStage?: PlazaLiveStageState;
  readonly fitFor: (personId: string) => PlazaFit | undefined;
  readonly inviteGate: (personId: string) => InviteGate;
  readonly onTalk: (personId: string) => void;
  readonly onAssign: (personId: string) => Promise<void>;
  readonly onComposeInZone: (zone: PlazaZoneId) => void;
  readonly onPresenceInZone: (zone: PlazaZoneId) => void;
  readonly onFilterPeopleByZone: (zone: PlazaZoneId) => void;
}

export function PlazaFloorStageCard(props: PlazaFloorStageCardProps) {
  const { engine, snapshot, people, seats, axes, reducedMotion, primaryId, selectedPostId, selectedSlotId, liveStage } = props;
  const assignConfirmFor = usePlazaStore((s) => s.assignConfirmFor);

  const target = snapshot.cardFor;
  if (!target || !snapshot.layout) return null;

  const variant = snapshot.layout === "portrait" ? "band" : "float";
  const animate = !reducedMotion && snapshot.cardOpenedBy !== null;
  const stage = { w: snapshot.stageW, h: snapshot.stageH };

  const closeAll = () => {
    usePlazaStore.getState().closeAssignConfirm();
    engine.closeCard();
  };

  if (target.kind === "person") {
    const person = people.find((entry) => entry.id === target.id);
    if (!person) return null;
    const seat = seats?.seated.find((entry) => entry.person.id === person.id);
    const anchor = seat
      ? { x: snapshot.offsetX + seat.x * snapshot.scale, y: snapshot.offsetY + seat.y * snapshot.scale, r: TOKEN_RADIUS_PX }
      : { x: stage.w / 2, y: stage.h / 2, r: TOKEN_RADIUS_PX };
    const pos = variant === "float"
      ? placeCard({ anchor, card: { w: CARD_WIDTH_PX, h: EST_PERSON_CARD_H }, stage, me: snapshot.cardMe })
      : { x: 0, y: 0 };
    const confirmOpen = Boolean(
      assignConfirmFor &&
        assignConfirmFor.personId === person.id &&
        assignConfirmFor.postId === selectedPostId &&
        assignConfirmFor.slotId === selectedSlotId,
    );
    const speakerKey = normalizeSpeakerKey(person.name);
    const bubbleText = liveStage?.speechBySpeaker.get(person.id)?.text ?? liveStage?.speechBySpeaker.get(speakerKey)?.text ?? null;
    const emoteId = liveStage?.emotesBySpeaker.get(person.id)?.emoteId ?? liveStage?.emotesBySpeaker.get(speakerKey)?.emoteId ?? null;

    return (
      <PlazaPersonCard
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
        visualMode={liveStage?.visualMode ?? "blueprint"}
        bubbleText={bubbleText}
        emoteId={emoteId}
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
    ? placeCard({ anchor, card: { w: CARD_WIDTH_PX, h: EST_ZONE_CARD_H }, stage, me: snapshot.cardMe })
    : { x: 0, y: 0 };
  const peopleCount = people.filter((person) => person.zone === target.id).length;

  return (
    <PlazaZoneCard
      variant={variant}
      x={pos.x}
      y={pos.y}
      animate={animate}
      zone={target.id}
      peopleCount={peopleCount}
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
