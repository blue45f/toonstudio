/**
 * 광장 바닥 세계 레이어: 가상 스튜디오 일러스트 배경·명소·동시 보행 피어(스튜디오 모드) · 원고 칸 무늬(SVG) · 칸 간판 · 모집 쪽지 · 사람/무리 아바타 · 클릭 목표 고리 · 걷는 '나'.
 * 바깥 상자(worldEl)의 카메라 이동과 '나'(meEl)·목표 고리(markerEl) 좌표는 엔진이 transform으로 직접 쓴다.
 */

import { useCallback, useMemo } from "react";

import "../plaza-stage-motion.css";

import { PlazaVirtualWorldLayer } from "../avatar/PlazaVirtualWorldLayer";
import { normalizeSpeakerKey } from "../avatar/plaza-avatar-catalog";
import { SELF_SPEAKER_KEY } from "../avatar/use-plaza-live-stage";
import type { PlazaLiveStageState } from "../avatar/use-plaza-live-stage";
import { availabilityCopyKey, usePlazaCopy } from "../plaza-copy";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_PIGMENT } from "../plaza-guild-icons";
import type { PlazaFacing, PlazaPerson, PlazaPost, PlazaSelf, PlazaZoneId } from "../plaza-types";

import type { PlazaFloorEngine } from "./PlazaFloorEngine";
import { CrowdToken, MeToken, NoteToken, PersonToken } from "./PlazaFloorToken";
import { NOTE_SIGN_RESERVE_PX } from "./plaza-floor-tokens";
import type { FloorNoteItem } from "./plaza-floor-tokens";
import type { SeatLayout } from "./plaza-floor-seats";
import { FLOOR_GUTTER, FLOOR_OUTER, FLOOR_SIGN_BAND, defaultStart } from "./plaza-floor-world";
import type { FloorWorld } from "./plaza-floor-world";

export interface PlazaFloorLayerProps {
  readonly engine: PlazaFloorEngine;
  readonly world: FloorWorld;
  readonly scale: number;
  readonly zoneId: PlazaZoneId | null;
  readonly moving?: boolean;
  readonly facing?: PlazaFacing;
  readonly seats: SeatLayout;
  readonly notes: readonly FloorNoteItem[];
  readonly people: readonly PlazaPerson[];
  readonly posts: readonly PlazaPost[];
  readonly self: PlazaSelf;
  readonly showLabels: boolean;
  readonly selectedPostId: string | null;
  readonly selectedSlotId: string | null;
  readonly matchIds: ReadonlySet<string>;
  readonly liveStage?: PlazaLiveStageState;
  readonly onSelectPost: (postId: string) => void;
  readonly onFilterPeopleByZone: (zone: PlazaZoneId) => void;
  readonly onComposeInZone: (zone: PlazaZoneId) => void;
}

const EMPTY_SPEECH = new Map<string, { readonly text: string; readonly expiresAtMs: number }>();

export function PlazaFloorLayer(props: PlazaFloorLayerProps) {
  const {
    engine,
    world,
    scale,
    zoneId,
    moving = false,
    facing = "down",
    seats,
    notes,
    people,
    posts,
    self,
    showLabels,
    selectedPostId,
    selectedSlotId,
    matchIds,
    liveStage,
  } = props;
  const copy = usePlazaCopy();
  const { pc, zoneLabel } = copy;

  const worldRef = useCallback((el: HTMLDivElement | null) => engine.attachWorld(el), [engine]);
  const markerRef = useCallback((el: HTMLSpanElement | null) => engine.attachMarker(el), [engine]);
  const meRef = useCallback((el: HTMLDivElement | null) => engine.attachMe(el), [engine]);
  const tokenRef = useCallback((id: string, el: HTMLElement | null) => engine.registerToken(id, el), [engine]);
  const onPickPerson = useCallback((id: string) => engine.openPersonCard(id, "pointer", true), [engine]);
  const noopLandmark = useCallback(() => undefined, []);

  const linkedPostIds = useMemo(
    () => new Set(posts.filter((p) => Boolean(p.collaborationPostId)).map((p) => p.postId)),
    [posts],
  );

  const visualMode = liveStage?.visualMode ?? "studio";
  const themeId = liveStage?.themeId ?? "creator-plaza";
  const lightingId = liveStage?.lightingId ?? "daylight";
  const isStudio = visualMode === "studio";
  const speechBySpeaker = liveStage?.speechBySpeaker ?? EMPTY_SPEECH;
  const emotesBySpeaker = liveStage?.emotesBySpeaker;
  const selfBubble = speechBySpeaker.get(SELF_SPEAKER_KEY)?.text ?? null;
  const selfEmote = emotesBySpeaker?.get(SELF_SPEAKER_KEY)?.emoteId ?? null;
  const archSeats = useMemo(
    () => seats.seated.map((entry) => ({ id: entry.person.id, x: entry.x, y: entry.y, zone: entry.person.zone })),
    [seats.seated],
  );

  return (
    <div
      ref={worldRef}
      data-plaza-world="true"
      className="absolute left-0 top-0 origin-top-left will-change-transform"
      style={{ width: world.width * scale, height: world.height * scale }}
    >
      <PlazaVirtualWorldLayer
        world={world}
        scale={scale}
        activeZone={zoneId}
        visualMode={visualMode}
        themeId={themeId}
        lightingId={lightingId}
        seats={archSeats}
        peers={liveStage?.peers ?? []}
        speechBySpeaker={speechBySpeaker}
        onInteractLandmark={liveStage ? liveStage.interactLandmark : noopLandmark}
      />

      {world.zones.map((zone) => {
        const Icon = PLAZA_GUILD_ICONS[zone.id];
        const signCap = signCapPx(world, zone.rect, scale);
        const name = zoneLabel(zone.id);
        const pigment = PLAZA_ZONE_PIGMENT[zone.id];
        const active = zone.id === zoneId;
        const matchCount = selectedSlotId
          ? people.filter((person) => person.zone === zone.id && matchIds.has(person.id)).length
          : 0;
        const zonePeopleCount = people.filter((person) => person.zone === zone.id).length;
        const zoneHasTopNote = notes.some((item) => item.zone === zone.id);
        const roomy = startCap(world, zone.rect, scale) >= 92;
        const zoneMaxW = zoneHasTopNote
          ? Math.max(NOTE_SIGN_RESERVE_PX, zone.rect.w * scale * 0.58)
          : zone.rect.w * scale * 0.76;
        return (
          <button
            key={zone.id}
            type="button"
            tabIndex={-1}
            data-plaza-zone-sign={zone.id}
            onClick={() => engine.openZoneCard(zone.id, "pointer", true)}
            className="absolute left-0 top-0 inline-flex min-h-11 items-center gap-1.5 pl-2 pr-1 text-left text-[12px] font-semibold text-fg hover:text-accent"
            style={{
              transform: `translate(${zone.rect.x * scale}px, ${zone.rect.y * scale}px)`,
              height: Math.max(44, FLOOR_SIGN_BAND * scale),
              maxWidth: Math.min(signCap, zoneMaxW),
            }}
          >
            {isStudio ? (
              <span
                className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors duration-150 motion-reduce:transition-none ${
                  active ? "border-accent bg-raised text-fg" : "border-line-strong bg-card text-fg"
                }`}
              >
                <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full" style={{ backgroundColor: pigment }} />
                {roomy ? <Icon aria-hidden="true" size={14} strokeWidth={1.6} className="shrink-0 text-fg-2" /> : null}
                <span className="truncate">{name}</span>
                {matchCount > 0 ? (
                  <span className="shrink-0 text-xs font-medium tabular-nums text-accent">
                    · {pc("zone.matches", { k: matchCount })}
                  </span>
                ) : zonePeopleCount > 0 ? (
                  <span className="shrink-0 rounded-full bg-panel px-1.5 text-[11px] font-semibold tabular-nums text-fg-2">
                    {zonePeopleCount}
                  </span>
                ) : null}
              </span>
            ) : (
              <>
                {roomy ? <Icon aria-hidden="true" size={14} strokeWidth={1.5} className="shrink-0 text-fg-2" /> : null}
                <span className="truncate">{name}</span>
                {matchCount > 0 ? (
                  <span className="shrink-0 text-xs font-medium tabular-nums text-accent">
                    · {pc("zone.matches", { k: matchCount })}
                  </span>
                ) : null}
              </>
            )}
          </button>
        );
      })}

      {notes.map((item) => {
        const x = item.x * scale;
        const y = item.y * scale;
        if (item.kind === "note") {
          const selected = selectedPostId === item.postId && (selectedSlotId === null || selectedSlotId === item.slotId);
          return (
            <NoteToken
              key={item.key}
              noteKey={item.key}
              kind="note"
              x={x}
              y={y}
              figure={String(item.open)}
              urgent={item.urgent}
              sync={item.sync}
              provenance={item.provenance}
              selected={selected}
              linkedFormal={linkedPostIds.has(item.postId)}
              visualMode={visualMode}
              ariaLabel={pc("token.post", { title: item.title, open: item.open, total: item.total })}
              onPick={() => props.onSelectPost(item.postId)}
            />
          );
        }
        if (item.kind === "more") {
          return (
            <NoteToken
              key={item.key}
              noteKey={item.key}
              kind="more"
              x={x}
              y={y}
              figure={`+${item.count}`}
              urgent={false}
              sync="synced"
              provenance="server"
              selected={false}
              visualMode={visualMode}
              ariaLabel={pc("token.crowd", { zone: zoneLabel(item.zone), n: item.count })}
              onPick={() => props.onSelectPost(item.postId)}
            />
          );
        }
        return (
          <NoteToken
            key={item.key}
            noteKey={item.key}
            kind="placeholder"
            x={x}
            y={y}
            figure=""
            urgent={false}
            sync="synced"
            provenance="server"
            selected={false}
            visualMode={visualMode}
            ariaLabel={pc("zone.composeHere", { zone: zoneLabel(item.zone) })}
            onPick={() => props.onComposeInZone(item.zone)}
          />
        );
      })}

      {seats.seated.map((entry) => {
        const { person } = entry;
        const role = copy.roleShort ? copy.roleShort(person.roleCode) : person.roleCode;
        const status = pc(availabilityCopyKey(person.availability));
        const ariaLabel = pc(
          person.provenance === "example" ? "token.personExample" : "token.person",
          { name: person.name, role, status },
        );
        const match = selectedSlotId ? (matchIds.has(person.id) ? "match" : "dim") : null;
        const speakerKey = normalizeSpeakerKey(person.name);
        const personBubble = speechBySpeaker.get(person.id)?.text ?? speechBySpeaker.get(speakerKey)?.text ?? null;
        const personEmote = emotesBySpeaker?.get(person.id)?.emoteId ?? emotesBySpeaker?.get(speakerKey)?.emoteId ?? null;

        return (
          <PersonToken
            key={person.id}
            person={person}
            x={entry.x * scale}
            y={entry.y * scale}
            label={person.name}
            ariaLabel={ariaLabel}
            showLabel={showLabels}
            match={match}
            visualMode={visualMode}
            bubbleText={personBubble}
            emoteId={personEmote}
            onPick={onPickPerson}
            tokenRef={tokenRef}
          />
        );
      })}

      {seats.crowds.map((crowd) => (
        <CrowdToken
          key={`crowd:${crowd.zone}`}
          x={crowd.x * scale}
          y={crowd.y * scale}
          count={crowd.count}
          visualMode={visualMode}
          zone={crowd.zone}
          ariaLabel={pc("token.crowd", { zone: zoneLabel(crowd.zone), n: crowd.count })}
          onPick={() => props.onFilterPeopleByZone(crowd.zone)}
        />
      ))}

      <span
        ref={markerRef}
        aria-hidden="true"
        data-plaza-walk-marker="true"
        data-visible="false"
        className="pointer-events-none absolute left-0 top-0 flex size-[18px] items-center justify-center rounded-full border-2 border-accent bg-accent/15 opacity-0 transition-opacity duration-150 data-[visible=true]:opacity-100 motion-reduce:transition-none"
      >
        <span className="size-2 rounded-full border border-accent bg-card/80" />
      </span>

      <MeToken
        meRef={meRef}
        label={pc("token.me")}
        roleCode={self.roleCode}
        visualMode={visualMode}
        archetypeId={liveStage?.archetypeId}
        facing={facing}
        moving={moving}
        headline={liveStage?.headline ?? ""}
        bubbleText={selfBubble}
        emoteId={selfEmote}
      />
    </div>
  );
}

/** 칸 간판의 최대 폭(px). 고정된 것(출발점 '나', 세로형 [전체 보기] 단추)과 닿지 않게 줄인다. 긴 영어 이름만 말줄임(접근 이름은 그대로). */
function signCapPx(world: FloorWorld, rect: FloorWorld["zones"][number]["rect"], scale: number): number {
  // 세로형 오른쪽 열: 무대 오른쪽 위의 [전체 보기] 단추(44px + 여백)와 닿지 않게.
  const fitCap = world.layout === "portrait" && rect.x + rect.w >= world.width - FLOOR_OUTER - 1 ? world.width * scale - 56 - rect.x * scale : Number.POSITIVE_INFINITY;
  return Math.min(fitCap, startCap(world, rect, scale));
}

/** 출발점 바로 아래 칸의 간판은 '나'(캐릭터 폭 절반 + 여유)에 닿지 않게. 자리가 좁으면 부르는 쪽이 간판 아이콘을 빼서 이름을 남긴다. */
function startCap(world: FloorWorld, rect: FloorWorld["zones"][number]["rect"], scale: number): number {
  const start = defaultStart(world);
  const below = rect.y > start.y && rect.y - start.y <= FLOOR_GUTTER;
  if (!below || start.x <= rect.x || start.x >= rect.x + rect.w) return Number.POSITIVE_INFINITY;
  return Math.max(56, (start.x - rect.x) * scale - 10);
}
