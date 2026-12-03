/**
 * 광장 바닥 세계 레이어: 원고 칸 무늬(SVG) · 칸 간판 · 모집 쪽지 · 사람/무리 도장 · 클릭 목표 고리 · 걷는 '나'.
 * 바깥 상자(worldEl)의 카메라 이동과 '나'(meEl)·목표 고리(markerEl) 좌표는 엔진이 transform으로 직접 쓴다.
 */

import { useCallback } from "react";

import { availabilityCopyKey, usePlazaCopy } from "../plaza-copy";
import { PLAZA_GUILD_ICONS } from "../plaza-guild-icons";
import type { PlazaPerson, PlazaPost, PlazaSelf, PlazaZoneId } from "../plaza-types";

import type { PlazaFloorEngine } from "./PlazaFloorEngine";
import { PlazaFloorPatterns } from "./PlazaFloorPatterns";
import { CrowdToken, MeToken, NoteToken, PersonToken } from "./PlazaFloorToken";
import { NOTE_SIGN_RESERVE_PX } from "./plaza-floor-tokens";
import type { FloorNoteItem } from "./plaza-floor-tokens";
import type { SeatLayout } from "./plaza-floor-seats";
import { FLOOR_SIGN_BAND } from "./plaza-floor-world";
import type { FloorWorld } from "./plaza-floor-world";

export interface PlazaFloorLayerProps {
  readonly engine: PlazaFloorEngine;
  readonly world: FloorWorld;
  readonly scale: number;
  readonly zoneId: PlazaZoneId | null;
  readonly seats: SeatLayout;
  readonly notes: readonly FloorNoteItem[];
  readonly people: readonly PlazaPerson[];
  readonly posts: readonly PlazaPost[];
  readonly self: PlazaSelf;
  readonly showLabels: boolean;
  readonly selectedPostId: string | null;
  readonly selectedSlotId: string | null;
  readonly matchIds: ReadonlySet<string>;
  readonly onSelectPost: (postId: string) => void;
  readonly onFilterPeopleByZone: (zone: PlazaZoneId) => void;
  readonly onComposeInZone: (zone: PlazaZoneId) => void;
}

export function PlazaFloorLayer(props: PlazaFloorLayerProps) {
  const { engine, world, scale, zoneId, seats, notes, people, self, showLabels, selectedPostId, selectedSlotId, matchIds } = props;
  const { pc, roleShort, zoneLabel } = usePlazaCopy();

  const worldRef = useCallback((el: HTMLDivElement | null) => engine.attachWorld(el), [engine]);
  const markerRef = useCallback((el: HTMLSpanElement | null) => engine.attachMarker(el), [engine]);
  const meRef = useCallback((el: HTMLDivElement | null) => engine.attachMe(el), [engine]);
  const tokenRef = useCallback((id: string, el: HTMLElement | null) => engine.registerToken(id, el), [engine]);
  const onPickPerson = useCallback((id: string) => engine.openPersonCard(id, "pointer", true), [engine]);

  const exampleTag = pc("band.example");

  return (
    <div
      ref={worldRef}
      data-plaza-world="true"
      className="absolute left-0 top-0 origin-top-left will-change-transform"
      style={{ width: world.width * scale, height: world.height * scale }}
    >
      <PlazaFloorPatterns world={world} scale={scale} activeZone={zoneId} />

      {world.zones.map((zone) => {
        const Icon = PLAZA_GUILD_ICONS[zone.id];
        const name = zoneLabel(zone.id);
        const matchCount = selectedSlotId
          ? people.filter((person) => person.zone === zone.id && matchIds.has(person.id)).length
          : 0;
        return (
          <button
            key={zone.id}
            type="button"
            tabIndex={-1}
            data-plaza-zone-sign={zone.id}
            onClick={() => engine.openZoneCard(zone.id, "pointer", true)}
            className="absolute left-0 top-0 inline-flex min-h-11 items-center gap-1.5 px-2.5 text-left text-[12px] font-semibold text-fg hover:text-accent"
            style={{
              transform: `translate(${zone.rect.x * scale}px, ${zone.rect.y * scale}px)`,
              height: Math.max(44, FLOOR_SIGN_BAND * scale),
              maxWidth: Math.max(NOTE_SIGN_RESERVE_PX, zone.rect.w * scale * 0.55),
            }}
          >
            <Icon aria-hidden="true" size={14} strokeWidth={1.5} className="shrink-0 text-fg-2" />
            <span className="truncate">{name}</span>
            {matchCount > 0 ? (
              <span className="shrink-0 text-[11px] font-medium tabular-nums text-accent">
                · {pc("zone.matches", { k: matchCount })}
              </span>
            ) : null}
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
            ariaLabel={pc("zone.composeHere", { zone: zoneLabel(item.zone) })}
            onPick={() => props.onComposeInZone(item.zone)}
          />
        );
      })}

      {seats.seated.map((entry) => {
        const { person } = entry;
        const role = roleShort(person.roleCode);
        const status = pc(availabilityCopyKey(person.availability));
        const ariaLabel = pc(
          person.provenance === "example" ? "token.personExample" : "token.person",
          { name: person.name, role, status },
        );
        const match = selectedSlotId ? (matchIds.has(person.id) ? "match" : "dim") : null;
        return (
          <PersonToken
            key={person.id}
            person={person}
            x={entry.x * scale}
            y={entry.y * scale}
            label={person.name}
            ariaLabel={ariaLabel}
            exampleTag={exampleTag}
            showLabel={showLabels}
            match={match}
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
          ariaLabel={pc("token.crowd", { zone: zoneLabel(crowd.zone), n: crowd.count })}
          onPick={() => props.onFilterPeopleByZone(crowd.zone)}
        />
      ))}

      <span
        ref={markerRef}
        aria-hidden="true"
        data-plaza-walk-marker="true"
        data-visible="false"
        className="pointer-events-none absolute left-0 top-0 size-3.5 rounded-full border border-fg-3 opacity-0 data-[visible=true]:opacity-100"
      />

      <MeToken meRef={meRef} label={pc("token.me")} roleCode={self.roleCode} />
    </div>
  );
}
