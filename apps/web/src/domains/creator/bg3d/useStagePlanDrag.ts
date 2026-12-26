"use no memo";
// 평면도에서 드래그하는 동안 렌더러와 선택이 외부 조작으로 바뀔 수 있다.
import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";

import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { readStagePlanAxes, readStagePlanObjects } from "./studio-stage-overhead-objects";
import type { StageOverheadPlan as Plan } from "./studio-stage-overhead-plan";
import type { useStagePlanMovement } from "./useStagePlanMovement";

type Marker = Plan["markers"][number];
type Pointer = ReactPointerEvent<HTMLButtonElement>;
type Movement = ReturnType<typeof useStagePlanMovement>;
interface Preview {
  readonly id: string;
  readonly across: number;
  readonly depth: number;
  readonly warning?: string;
  readonly seatId?: string;
}
interface Drag {
  readonly id: string;
  readonly pointerId: number;
  readonly element: HTMLButtonElement;
  readonly rect: DOMRect;
  readonly startX: number;
  readonly startY: number;
  readonly scope: string;
  readonly controller: AbortController;
  readonly floor: NonNullable<ReturnType<Movement["begin"]>>;
  moved: boolean;
  across: number;
  depth: number;
}

/** 지도에 보인 선택이 모두 같은 문서·카메라·배치에 남아 있을 때만 놓을 수 있다. */
function dragScope(h: Host, plan: Plan) {
  const axes = readStagePlanAxes(h);
  if (!axes || axes.right.x !== plan.right.x || axes.right.z !== plan.right.z
    || axes.toward.x !== plan.toward.x || axes.toward.z !== plan.toward.z) return null;
  const selected = plan.markers.filter(m => m.item.active).map(m => m.item);
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  const linked = selected.find(item => item.linkedId !== undefined);
  const actor = linked && h.effectiveSelectedSharedCharacter;
  if (linked) {
    if (ids?.size || selected.length !== 1 || !actor || actor.locked
      || actor.elementId !== linked.linkedId || h.effectiveSelectedSharedCharacterElementId !== linked.linkedId) return null;
  } else if (!ids?.size || ids.size !== selected.length || selected.some(item => !ids.has(item.id))) return null;
  const current = readStagePlanObjects(h, selected);
  if (current.length !== selected.length || current.some((p, index) =>
    Math.hypot(p.x - selected[index].x, p.z - selected[index].z) > 0.01)) return null;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const scene = models?.filter(m => ids?.has(m.id)).map(m => [m.id, m.modelId, m.parentId, m.position, m.rotation, m.scale, m.handGrip?.side]);
  return JSON.stringify([h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, plan.width, plan.height, plan.scale,
    axes, plan.grid, selected.map(p => [p.id, p.linkedId, p.x, p.z]), scene, actor?.runtimeKey, actor?.placementHash]);
}

function release(drag: Drag) {
  drag.controller.abort();
  if (drag.element.hasPointerCapture?.(drag.pointerId)) drag.element.releasePointerCapture(drag.pointerId);
}

function stepCount(pixels: number, scale: number) {
  return Math.sign(pixels) * Math.round(Math.abs(pixels) * 10 / scale) || 0;
}

/** 번호는 겹침을 피하려고 발점에서 떨어질 수 있다. 포인터의 시작점부터 잰 변위만 적용한다. */
export function useStagePlanDrag(h: Host, plan: Plan, movement: ReturnType<typeof useStagePlanMovement> | null) {
  const active = useRef<Drag | null>(null);
  const suppressClick = useRef<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const enabled = Boolean(movement && !movement.disabled);
  const finish = useCallback((cancel = true) => {
    const drag = active.current;
    if (!drag) return;
    active.current = null;
    suppressClick.current = cancel || drag.moved ? drag.id : null;
    release(drag);
    setPreview(null);
  }, []);

  useLayoutEffect(() => () => {
    const drag = active.current;
    active.current = null;
    if (drag) release(drag);
  }, []);
  useLayoutEffect(() => {
    const drag = active.current;
    if (drag && (!enabled || dragScope(h, plan) !== drag.scope)) finish();
  }, [enabled, h, plan, finish]);

  const begin = (event: Pointer, marker: Marker) => {
    if (event.isPrimary === false || event.button !== 0 || active.current) return;
    suppressClick.current = null;
    const element = event.currentTarget;
    if (!enabled || !marker.item.active || !element.setPointerCapture || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    const rect = element.parentElement?.getBoundingClientRect();
    const scope = dragScope(h, plan);
    if (!rect || !(rect.width > 0 && rect.height > 0) || !scope) return;
    const floor = movement?.begin();
    if (!floor) return;
    try {
      element.setPointerCapture(event.pointerId);
    } catch (error) {
      if (error instanceof DOMException) return;
      throw error;
    }
    const controller = new window.AbortController();
    const pointerId = event.pointerId;
    const id = marker.item.id;
    active.current = { id, pointerId, element, rect, scope, floor, controller, moved: false, across: 0, depth: 0, startX: event.clientX, startY: event.clientY };
    setPreview({ id, across: 0, depth: 0 });
    element.focus({ preventScroll: true });
    const options = { signal: controller.signal, capture: true };
    const cancel = () => finish();
    window.addEventListener("blur", cancel, { signal: controller.signal });
    window.addEventListener("resize", cancel, options);
    window.addEventListener("scroll", cancel, options);
    document.addEventListener("visibilitychange", cancel, options);
    window.addEventListener("pointerdown", e => { if (e.pointerId !== pointerId) cancel(); }, options);
    window.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }, options);
  };

  const update = (event: Pointer, end: boolean) => {
    const drag = active.current;
    if (!drag || event.pointerId !== drag.pointerId || event.currentTarget !== drag.element) return;
    const { clientX: x, clientY: y } = event;
    const { rect } = drag;
    if (!enabled || !Number.isFinite(x) || !Number.isFinite(y) || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      finish();
      return;
    }
    const dx = x - drag.startX, dy = y - drag.startY;
    if (Math.hypot(dx, dy) >= 4) drag.moved = true;
    const across = stepCount(dx * plan.width / rect.width, plan.scale);
    const depth = stepCount(dy * plan.height / rect.height, plan.scale);
    const raw = { kind: "plan" as const, across, depth, right: plan.right, toward: plan.toward };
    if (!end) {
      if (!drag.moved || !movement || (drag.across === across && drag.depth === depth)) return;
      // 같은 프레임 안에 한 칸을 왕복해도 마지막 좌표와 경고가 남아야 한다.
      drag.across = across;
      drag.depth = depth;
      const destination = (across || depth) ? movement.evaluate(drag.floor, raw) : null;
      setPreview({
        id: drag.id, across, depth,
        ...(destination?.issue ? { warning: movement.describe(destination.issue) } : {}),
        ...(destination?.shift?.seatId ? { seatId: destination.shift.seatId } : {}),
      });
      return;
    }
    const bounds = drag.element.parentElement?.getBoundingClientRect();
    const valid = bounds && !document.hidden && bounds.left === rect.left && bounds.top === rect.top
      && bounds.width === rect.width && bounds.height === rect.height && dragScope(h, plan) === drag.scope;
    finish(!valid);
    if (valid && drag.moved && (across || depth)) {
      movement?.place(drag.floor, raw);
    }
  };
  const interrupt = (event: Pointer) => {
    if (active.current?.pointerId === event.pointerId) finish();
  };
  return {
    preview, enabled,
    bind(marker: Marker, choose: (marker: Marker) => void) {
      return {
        onPointerDown: (e: Pointer) => begin(e, marker),
        onPointerMove: (e: Pointer) => update(e, false),
        onPointerUp: (e: Pointer) => update(e, true),
        onPointerCancel: interrupt,
        onLostPointerCapture: interrupt,
        onClick: (e: MouseEvent<HTMLButtonElement>) => {
          if (e.detail && suppressClick.current === marker.item.id) {
            suppressClick.current = null;
            e.preventDefault();
            return;
          }
          choose(marker);
        },
      };
    },
  };
}
