import type { El } from "../studio-element-model";

/** Pause fallback for input methods that do not emit a pointer release. */
const PAUSE_MS = 1_000;
type Drag = { key: string; scope: string; movedAt: number };
const drags = new WeakMap<HTMLInputElement, Drag>();
const observed = new WeakSet<HTMLInputElement>();
let sequence = 0;

/** A control can survive changing the selected item. Never coalesce different page/item edits. */
export function studioSliderEditKey(pageId: string, previous: readonly El[], next: readonly El[], event: Event | undefined = globalThis.event): string | null {
  if (!event || !(event.target instanceof HTMLInputElement) || (event.type !== "input" && event.type !== "change")) return null;
  const { target } = event;
  if ((target.type !== "range" && target.type !== "color") || previous.length !== next.length) return null;
  const changed = next.filter((item, index) => item !== previous[index]);
  if (changed.length === 0 || next.some((item, index) => item.id !== previous[index]?.id)) return null;
  const scope = JSON.stringify([pageId, ...changed.map(({ id }) => id).sort()]);
  if (!observed.has(target)) {
    observed.add(target);
    const finish = () => drags.delete(target);
    for (const type of ["pointerdown", "pointerup", "pointercancel", "keyup", "blur"]) target.addEventListener(type, finish);
  }
  const now = performance.now();
  const last = drags.get(target);
  const key = last && last.scope === scope && now - last.movedAt <= PAUSE_MS ? last.key : `slider:${++sequence}`;
  drags.set(target, { key, scope, movedAt: now });
  return key;
}
