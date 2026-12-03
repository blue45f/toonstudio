/**
 * 살아 있다는 것을 실제 사건으로만 보인다(전부 160ms, 움직임 줄이기면 0ms·표지 없음).
 * - plaza.party_created(남의 모집 포함) → 그 모집 쪽지가 간판 띠에 내려앉는다(translateY −8→0 + opacity).
 * - plaza.slot_assigned → 그 자리 쪽지가 접혀 사라진다(scaleY 1→0).
 * - plaza.presence_updated로 새로 들어온 사람 → 자리에서 opacity 0→1 + 낭독 한 번.
 * 처음 불러온 사건·재조회 결과에는 움직임이 없다.
 */

import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { EcosystemStreamEvent } from "@/platform/use-studio-ecosystem-stream";

import type { PlazaPerson } from "../plaza-types";

import type { PlazaFloorEngine } from "./PlazaFloorEngine";
import type { FloorNoteItem } from "./plaza-floor-tokens";

const DURATION = 160;
const EASE = "cubic-bezier(0.2, 0, 0, 1)";

function play(el: HTMLElement, name: string, frames: Keyframe[], fill: FillMode, reduced: boolean): void {
  if (reduced) return;
  el.dataset.plazaMotion = name;
  if (typeof el.animate === "function") el.animate(frames, { duration: DURATION, easing: EASE, fill });
}

/** 속성 선택자 값 이스케이프(jsdom에는 CSS.escape가 없다). */
function attr(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

function payloadString(event: EcosystemStreamEvent, key: string): string | null {
  const value = event.payload[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function usePlazaFloorStreamMotion(input: {
  readonly rootRef: RefObject<HTMLElement | null>;
  readonly engine: PlazaFloorEngine;
  readonly events: readonly EcosystemStreamEvent[];
  readonly notes: readonly FloorNoteItem[];
  readonly people: readonly PlazaPerson[];
  readonly reduced: boolean;
  readonly announceJoined: (person: PlazaPerson) => void;
}): void {
  const { rootRef, engine, events, notes, people, reduced, announceJoined } = input;
  const seen = useRef<Set<string> | null>(null);
  const pendingLand = useRef(new Set<string>());
  const pendingJoin = useRef(new Set<string>());
  const present = useRef<Set<string>>(new Set(people.map((p) => p.id)));

  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(events.map((e) => e.id));
      return;
    }
    const known = seen.current;
    for (const event of [...events].reverse()) {
      if (known.has(event.id)) continue;
      known.add(event.id);
      const partyId = payloadString(event, "partyId");
      if (event.type === "plaza.party_created" && partyId) pendingLand.current.add(partyId);
      if (event.type === "plaza.presence_updated") {
        const userId = payloadString(event, "userId");
        // 이미 있던 사람의 상태 갱신(박동)은 '새로 들어옴'이 아니다.
        if (userId && !present.current.has(userId)) pendingJoin.current.add(userId);
      }
      if (event.type === "plaza.slot_assigned" && partyId) {
        const slotId = payloadString(event, "slotId");
        const el = slotId ? rootRef.current?.querySelector<HTMLElement>(`[data-plaza-note-key="note:${attr(partyId)}:${attr(slotId)}"]`) : null;
        if (el) play(el, "fold", [{ transform: el.style.transform + " scaleY(1)" }, { transform: el.style.transform + " scaleY(0)", opacity: 0 }], "forwards", reduced);
      }
    }

    // 쪽지가 이미 있으면 바로, 아직 없으면 재조회로 생길 때 내려앉는다.
    const root = rootRef.current;
    for (const note of notes) {
      if (note.kind !== "note" || !pendingLand.current.has(note.postId)) continue;
      const el = root?.querySelector<HTMLElement>(`[data-plaza-note-key="${attr(note.key)}"]`);
      if (!el) continue;
      const base = el.style.transform;
      play(el, "land", [{ transform: `${base} translateY(-8px)`, opacity: 0 }, { transform: base, opacity: 1 }], "none", reduced);
      pendingLand.current.delete(note.postId);
    }
    for (const person of people) {
      if (!pendingJoin.current.has(person.id)) continue;
      pendingJoin.current.delete(person.id);
      const el = engine.tokenElement(person.id);
      if (el) play(el, "join", [{ opacity: 0 }, { opacity: 1 }], "none", reduced);
      announceJoined(person);
    }
    present.current = new Set(people.map((p) => p.id));
  }, [events, notes, people, rootRef, engine, reduced, announceJoined]);
}
