/**
 * 무대 입력 바인딩. 키보드는 무대 조작 버튼에 초점이 있을 때만(방향키 preventDefault도 그때만),
 * 포인터는 바닥을 눌렀을 때만(토큰·간판·카드 단추는 자기 클릭을 쓴다).
 * 키 반복은 무시하고 눌린 키 집합만 엔진에 넘긴다.
 * - 숫자 1~6: 분야 구역으로 걷기
 * - Shift + 숫자 1~6: 6종 감정 표현 즉석 발동
 */

import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

import { PLAZA_EMOTE_SPECS } from "../avatar/plaza-avatar-catalog";
import { PLAZA_ZONE_ORDER } from "../plaza-guild-icons";
import type { PlazaEmoteId } from "../plaza-types";

import type { FloorKey, PlazaFloorEngine } from "./PlazaFloorEngine";
import { classifyDrag } from "./plaza-floor-motion";
import type { DragIntent } from "./plaza-floor-motion";

export interface FloorInputActions {
  /** Enter/Space: 대화 반경 안 사람에게 말 걸기(초안만). */
  readonly talkTo: (personId: string) => void;
  /** I: 카드의 넣기 확인 줄을 여는 것까지만. */
  readonly assignIntent: () => void;
  /** 키보드로 카드를 열었다(걷지 않음). */
  readonly cardOpened: () => void;
  /** Shift + 1~6: 걷는 도중 감정 표현 즉석 발동. */
  readonly triggerEmote?: (emoteId: PlazaEmoteId) => void;
}

const MOVE_KEYS: Readonly<Record<string, FloorKey>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
};

const DIGIT_CODES: Readonly<Record<string, number>> = {
  Digit1: 1,
  Digit2: 2,
  Digit3: 3,
  Digit4: 4,
  Digit5: 5,
  Digit6: 6,
};

function moveKeyOf(e: KeyboardEvent<HTMLElement>): FloorKey | null {
  return MOVE_KEYS[e.key] ?? MOVE_KEYS[e.code] ?? null;
}

interface Gesture {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly startedOnMe: boolean;
  readonly startX: number;
  readonly startY: number;
  readonly left: number;
  readonly top: number;
  intent: DragIntent;
}

export function usePlazaFloorInput(engine: PlazaFloorEngine, actions: FloorInputActions) {
  const gesture = useRef<Gesture | null>(null);

  const activateNearest = () => {
    const id = engine.talkableId();
    if (id) {
      actions.talkTo(id);
      return;
    }
    const nearest = engine.nearestId();
    if (nearest) engine.openPersonCard(nearest, "keyboard", true);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const move = moveKeyOf(e);
    if (move) {
      e.preventDefault();
      engine.setKey("fast", e.shiftKey);
      if (!e.repeat) engine.setKey(move, true);
      return;
    }
    if (e.key === "Shift") {
      engine.setKey("fast", true);
      return;
    }
    if (e.key === "Escape") {
      engine.stop();
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!e.repeat) activateNearest();
      return;
    }
    if (e.code === "KeyI" || e.key === "i" || e.key === "I") {
      if (!e.repeat) actions.assignIntent();
      return;
    }
    if (e.key === "[" || e.key === "]") {
      const order = engine.alertOrder();
      if (order.length === 0) return;
      const current = engine.getSnapshot().cardFor;
      const index = current?.kind === "person" ? order.indexOf(current.id) : -1;
      const step = e.key === "]" ? 1 : -1;
      const next = index < 0 ? (step > 0 ? 0 : order.length - 1) : (index + step + order.length) % order.length;
      engine.openPersonCard(order[next], "keyboard", false);
      actions.cardOpened();
      return;
    }
    const codeDigit = DIGIT_CODES[e.code];
    if (e.shiftKey && codeDigit !== undefined && actions.triggerEmote && !e.repeat) {
      const emote = PLAZA_EMOTE_SPECS[codeDigit - 1];
      if (emote) {
        e.preventDefault();
        actions.triggerEmote(emote.id);
      }
      return;
    }
    const digit = Number.parseInt(e.key, 10);
    if (digit >= 1 && digit <= PLAZA_ZONE_ORDER.length) engine.walkToZone(PLAZA_ZONE_ORDER[digit - 1]);
  };

  const onKeyUp = (e: KeyboardEvent<HTMLElement>) => {
    const move = moveKeyOf(e);
    if (move) engine.setKey(move, false);
    if (e.key === "Shift") engine.setKey("fast", false);
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const target = e.target instanceof Element ? e.target : null;
    const startedOnMe = Boolean(target?.closest("[data-plaza-me]"));
    if (!startedOnMe && target?.closest("button, a, input, [data-plaza-card], [data-testid='plaza-interactive-minimap']")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    gesture.current = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startedOnMe,
      startX: e.clientX,
      startY: e.clientY,
      left: rect.left,
      top: rect.top,
      intent: "pending",
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    if (g.intent === "pending") {
      g.intent = classifyDrag({ pointerType: g.pointerType, startedOnMe: g.startedOnMe, dx: e.clientX - g.startX, dy: e.clientY - g.startY });
      if (g.intent === "scroll") {
        gesture.current = null;
        return;
      }
      if (g.intent === "steer" && typeof e.currentTarget.setPointerCapture === "function") e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (g.intent === "steer") engine.steerTo(e.clientX - g.left, e.clientY - g.top);
  };

  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.intent === "steer") engine.endSteer();
    else engine.walkToStagePoint(e.clientX - g.left, e.clientY - g.top);
  };

  const onPointerCancel = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.intent === "steer") engine.endSteer();
  };

  const onBlur = () => engine.clearKeys();

  return { activateNearest, onKeyDown, onKeyUp, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onBlur };
}
