/**
 * 광장 바닥 엔진. rAF를 직접 돌리고 걷는 위치·카메라는 엔진 안 숫자로만 둔다.
 * DOM에는 transform·data 속성만 쓰고(프레임당 2–3회, 레이아웃 읽기 0), React에는 이산 스냅숏만 알린다.
 * 입력·목표·카메라 수렴·근접 대기가 모두 없으면 루프를 세운다(유휴 rAF 0). 숨겨진 탭에서는 멈춘다.
 */

import type { PlazaFacing, PlazaZoneId } from "../plaza-types";

import { cameraSettled, centeredCamera, stepCamera } from "./plaza-floor-camera";
import { NO_KEYS, isIdle, restingMotion, stepMotion, stopMotion, walkTo } from "./plaza-floor-motion";
import type { MotionInput, MotionKeys, MotionOptions, MotionState } from "./plaza-floor-motion";
import { ALERT_PX, INITIAL_PROXIMITY, TALK_ENTER_PX, closeCard, peopleWithin, pinCard, proximityPending, sameCard, stepProximity } from "./plaza-floor-proximity";
import type { CardOpener, FloorCardTarget, ProximityPerson, ProximityState } from "./plaza-floor-proximity";
import { FLOOR_EDGE, floorScale, floorWorld, pickLayout, readSavedPosition, seatArea, startPoint, writeSavedPosition, zoneAt, zoneCenter, zoneRect } from "./plaza-floor-world";
import type { FloorLayout, FloorPoint, FloorViewMode, FloorWorld } from "./plaza-floor-world";

export interface FloorEngineOptions {
  readonly raf: (cb: FrameRequestCallback) => number;
  readonly cancelRaf: (id: number) => void;
  readonly now: () => number;
}

export interface FloorSnapshot {
  readonly layout: FloorLayout | null;
  readonly mode: FloorViewMode;
  readonly scale: number;
  readonly stageW: number;
  readonly stageH: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly zoneId: PlazaZoneId | null;
  /** 카드가 열린 사람(멈췄을 때만 정해진다). */
  readonly nearestId: string | null;
  readonly moving: boolean;
  readonly facing: PlazaFacing;
  readonly cardFor: FloorCardTarget | null;
  readonly cardOpenedBy: CardOpener | null;
  /** 카드를 연 순간 '나'의 화면 위치(카드 자리 계산용). */
  readonly cardMe: FloorPoint | null;
}

export type FloorKey = keyof MotionKeys;
export type FloorMoveSampleListener = (x: number, y: number, facing: PlazaFacing) => void;

const INITIAL_SNAPSHOT: FloorSnapshot = Object.freeze({
  layout: null,
  mode: "follow",
  scale: 0,
  stageW: 0,
  stageH: 0,
  offsetX: 0,
  offsetY: 0,
  zoneId: null,
  nearestId: null,
  moving: false,
  facing: "down",
  cardFor: null,
  cardOpenedBy: null,
  cardMe: null,
});

/** 토큰 앞에서 멈추는 거리(화면 px). */
export const TOKEN_FRONT_PX = 56;

function resolveFacingFromVelocity(vx: number, vy: number, fallback: PlazaFacing): PlazaFacing {
  if (vx === 0 && vy === 0) return fallback;
  if (Math.abs(vx) >= Math.abs(vy)) return vx < 0 ? "left" : "right";
  return vy < 0 ? "up" : "down";
}

export class PlazaFloorEngine {
  private readonly opts: FloorEngineOptions;
  private readonly listeners = new Set<() => void>();
  private snapshot: FloorSnapshot = INITIAL_SNAPSHOT;
  private world: FloorWorld | null = null;
  private mode: FloorViewMode = "follow";
  private stageW = 0;
  private stageH = 0;
  private scale = 0;
  private offX = 0;
  private offY = 0;
  private camY = 0;
  private motion: MotionState = restingMotion({ x: 0, y: 0 });
  private keys: MotionKeys = NO_KEYS;
  private steer: FloorPoint | null = null;
  private prox: ProximityState = INITIAL_PROXIMITY;
  private zoneId: PlazaZoneId | null = null;
  private people: readonly ProximityPerson[] = [];
  private reduced = false;
  private hidden = false;
  private startZone: PlazaZoneId | null = null;
  private placed = false;
  private rafId: number | null = null;
  private last = 0;
  private wasIdle = true;
  private cardMe: FloorPoint | null = null;
  private meEl: HTMLElement | null = null;
  private notchEl: HTMLElement | null = null;
  private worldEl: HTMLElement | null = null;
  private markerEl: HTMLElement | null = null;
  private readonly tokenEls = new Map<string, HTMLElement>();
  private alertIds = new Set<string>();
  private heading = 0;
  private facing: PlazaFacing = "down";
  private moveSampleListener: FloorMoveSampleListener | null = null;

  constructor(opts: FloorEngineOptions) {
    this.opts = opts;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): FloorSnapshot => this.snapshot;

  setMoveSampleListener(listener: FloorMoveSampleListener | null): void {
    this.moveSampleListener = listener;
  }

  /** 처음 자리를 잡기 전에만 쓴다(주소의 zone). */
  setStartZone(zone: PlazaZoneId | null): void {
    this.startZone = zone;
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (hidden) this.cancelLoop();
    else this.ensureLoop();
  }

  setPeople(people: readonly ProximityPerson[]): void {
    this.people = people;
    if (this.prox.card?.kind === "person" && !people.some((p) => p.id === this.prox.card?.id)) this.prox = closeCard(this.prox);
    this.applyAlerts();
    this.publish();
  }

  setSize(w: number, h: number): void {
    this.stageW = w;
    this.stageH = h;
    const layout = pickLayout(w, h);
    if (!layout) {
      this.world = null;
      this.cancelLoop();
      this.publish();
      return;
    }
    const prevLayout = this.world?.layout ?? null;
    this.world = floorWorld(layout);
    if (layout === "landscape") this.mode = "fit";
    else if (prevLayout !== "portrait") this.mode = "follow";
    if (!this.placed || prevLayout !== layout) {
      const start = startPoint(this.world, this.placed ? null : this.startZone, readSavedPosition(layout));
      this.motion = restingMotion(start);
      this.zoneId = zoneAt(this.world, start, null);
      this.placed = true;
    }
    this.applyScale();
    // 한눈 보기(가로형·세로형 [전체 보기])는 applyScale이 남는 높이를 위아래 반씩 나누고 카메라를 0에 둔다. 따라가기만 나를 가운데로.
    if (this.following()) this.camY = centeredCamera(this.motion.y, this.cameraFrame());
    this.writeDom();
    this.publish();
  }

  setMode(mode: FloorViewMode): void {
    if (!this.world || this.world.layout !== "portrait" || mode === this.mode) return;
    this.mode = mode;
    this.applyScale();
    if (this.following()) this.camY = centeredCamera(this.motion.y, this.cameraFrame());
    this.writeDom();
    this.publish();
  }

  attachMe(el: HTMLElement | null): void {
    this.meEl = el;
    this.notchEl = el ? el.querySelector<HTMLElement>("[data-plaza-me-notch]") : null;
    this.writeDom();
  }

  attachWorld(el: HTMLElement | null): void {
    this.worldEl = el;
    this.writeDom();
  }

  attachMarker(el: HTMLElement | null): void {
    this.markerEl = el;
  }

  registerToken(id: string, el: HTMLElement | null): void {
    if (el) this.tokenEls.set(id, el);
    else this.tokenEls.delete(id);
  }

  tokenElement(id: string): HTMLElement | undefined {
    return this.tokenEls.get(id);
  }

  /** 무대 안 화면 좌표 → 세계 좌표. */
  toWorld(sx: number, sy: number): FloorPoint {
    return { x: (sx - this.offX) / this.scale, y: (sy - this.offY) / this.scale + this.camY };
  }

  meWorld(): FloorPoint {
    return { x: this.motion.x, y: this.motion.y };
  }

  /** 바닥을 눌렀을 때. 세로형 한눈 보기였다면 따라가기로 돌아간다. */
  walkToStagePoint(sx: number, sy: number): void {
    if (!this.world) return;
    const p = this.toWorld(sx, sy);
    if (this.mode === "fit" && this.world.layout === "portrait") this.setMode("follow");
    this.walkToWorld(p, true);
  }

  walkToWorld(p: FloorPoint, showMarker: boolean): void {
    if (!this.world) return;
    this.prox = closeCard(this.prox);
    this.motion = walkTo(this.motion, p, this.motionOptions());
    this.placeMarker(showMarker && !this.reduced && this.motion.target ? this.motion.target : null);
    this.kick();
  }

  walkToZone(zone: PlazaZoneId): void {
    if (!this.world) return;
    this.walkToWorld(this.resolveZoneDestination(this.world, zone), false);
  }

  /** 토큰을 누르면 그 자리에서 바로 카드, 동시에 토큰 앞까지 걷기 시작. */
  openPersonCard(id: string, opener: CardOpener, walk: boolean): void {
    const person = this.people.find((p) => p.id === id);
    if (!this.world || !person) return;
    if (walk) {
      const dx = person.x - this.motion.x;
      const dy = person.y - this.motion.y;
      const d = Math.hypot(dx, dy);
      const front = TOKEN_FRONT_PX / this.scale;
      if (d > front) this.motion = walkTo(this.motion, { x: person.x - (dx / d) * front, y: person.y - (dy / d) * front }, this.motionOptions());
    }
    this.pin({ kind: "person", id }, opener);
  }

  openZoneCard(zone: PlazaZoneId, opener: CardOpener, walk: boolean): void {
    if (!this.world) return;
    if (walk) this.motion = walkTo(this.motion, zoneCenter(this.world, zone), this.motionOptions());
    this.pin({ kind: "zone", id: zone }, opener);
  }

  closeCard(): void {
    this.prox = closeCard(this.prox);
    this.publish();
  }

  /** Esc: 걷기 멈춤 + 카드 닫기. */
  stop(): void {
    this.keys = NO_KEYS;
    this.steer = null;
    this.motion = stopMotion(this.motion);
    this.prox = closeCard(this.prox);
    this.placeMarker(null);
    this.kick();
  }

  setKey(key: FloorKey, down: boolean): void {
    if (this.keys[key] === down) return;
    this.keys = { ...this.keys, [key]: down };
    if (down && key !== "fast") {
      this.prox = closeCard(this.prox);
      this.placeMarker(null);
    }
    this.kick();
  }

  clearKeys(): void {
    if (this.keys === NO_KEYS) return;
    this.keys = NO_KEYS;
    this.kick();
  }

  steerTo(sx: number, sy: number): void {
    if (!this.world) return;
    if (this.mode === "fit" && this.world.layout === "portrait") this.setMode("follow");
    if (this.steer === null) this.prox = closeCard(this.prox);
    this.steer = this.toWorld(sx, sy);
    this.placeMarker(null);
    this.kick();
  }

  endSteer(): void {
    if (this.steer === null) return;
    this.steer = null;
    this.motion = { ...this.motion, target: null };
    this.kick();
  }

  /** Enter: 대화 반경 안 가장 가까운 사람. */
  talkableId(): string | null {
    return peopleWithin(this.meWorld(), this.people, TALK_ENTER_PX, this.scale || 1)[0]?.id ?? null;
  }

  nearestId(): string | null {
    const me = this.meWorld();
    let best: ProximityPerson | null = null;
    let bestD = Infinity;
    for (const p of this.people) {
      const d = Math.hypot(p.x - me.x, p.y - me.y);
      if (d < bestD || (d === bestD && best !== null && p.id < best.id)) {
        best = p;
        bestD = d;
      }
    }
    return best?.id ?? null;
  }

  /** `[` `]`: 알림 반경 안 사람을 가까운 순으로. */
  alertOrder(): readonly string[] {
    return peopleWithin(this.meWorld(), this.people, ALERT_PX, this.scale || 1).map((p) => p.id);
  }

  destroy(): void {
    this.cancelLoop();
    if (this.world && this.placed) writeSavedPosition(this.world.layout, this.meWorld());
    this.listeners.clear();
  }

  // ── 내부 ──────────────────────────────────────────────

  private pin(card: FloorCardTarget, opener: CardOpener): void {
    this.prox = pinCard(this.prox, card, opener);
    this.placeMarker(null);
    this.kick();
  }

  private motionOptions(): MotionOptions {
    const w = this.world;
    return {
      scale: this.scale || 1,
      reducedMotion: this.reduced,
      bounds: { minX: FLOOR_EDGE, minY: FLOOR_EDGE, maxX: (w?.width ?? 0) - FLOOR_EDGE, maxY: (w?.height ?? 0) - FLOOR_EDGE },
    };
  }

  private input(): MotionInput {
    return { keys: this.keys, steer: this.steer };
  }

  private cameraFrame() {
    return { viewH: this.scale > 0 ? this.stageH / this.scale : 0, worldH: this.world?.height ?? 0 };
  }

  private following(): boolean {
    return this.world?.layout === "portrait" && this.mode === "follow";
  }

  private applyScale(): void {
    if (!this.world) return;
    this.scale = floorScale(this.world, this.stageW, this.stageH, this.mode);
    this.offX = (this.stageW - this.world.width * this.scale) / 2;
    this.offY = this.following() ? 0 : (this.stageH - this.world.height * this.scale) / 2;
    if (!this.following()) this.camY = 0;
  }

  /** 입력이 생겼다: 같은 틱에 스냅숏을 알리고 루프를 깨운다. */
  private kick(): void {
    this.publish();
    this.ensureLoop();
  }

  private ensureLoop(): void {
    if (this.rafId !== null || this.hidden || !this.world) return;
    this.last = this.opts.now();
    this.rafId = this.opts.raf(this.tick);
  }

  private cancelLoop(): void {
    if (this.rafId !== null) this.opts.cancelRaf(this.rafId);
    this.rafId = null;
  }

  private readonly tick = (): void => {
    this.rafId = null;
    const now = this.opts.now();
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.frame(dt, now);
    if (!this.idleAt(now)) this.rafId = this.opts.raf(this.tick);
  };

  private idleAt(now: number): boolean {
    const settled = !this.following() || cameraSettled(this.camY, this.motion.y, this.cameraFrame());
    return isIdle(this.motion, this.input()) && settled && !proximityPending(this.prox, now);
  }

  private frame(dt: number, now: number): void {
    const world = this.world;
    if (!world) return;
    this.motion = stepMotion(this.motion, this.input(), dt, this.motionOptions());
    const moving = !isIdle(this.motion, this.input());
    if (moving) {
      this.facing = resolveFacingFromVelocity(this.motion.vx, this.motion.vy, this.facing);
    }
    this.zoneId = zoneAt(world, this.motion, this.zoneId);
    if (this.following()) this.camY = stepCamera(this.camY, this.motion.y, dt, this.cameraFrame(), this.reduced);
    this.prox = stepProximity(this.prox, { me: this.motion, moving, nowMs: now, people: this.people, zoneId: this.zoneId, scale: this.scale });
    if (!moving && this.motion.target === null) this.placeMarker(null);
    this.applyAlerts();
    this.writeDom();
    if (moving && this.moveSampleListener) {
      this.moveSampleListener(this.motion.x, this.motion.y, this.facing);
    }
    if (!moving && !this.wasIdle) {
      writeSavedPosition(world.layout, this.meWorld());
      if (this.moveSampleListener) {
        this.moveSampleListener(this.motion.x, this.motion.y, this.facing);
      }
    }
    this.wasIdle = !moving;
    this.publish();
  }

  private applyAlerts(): void {
    const next = new Set(this.scale > 0 ? peopleWithin(this.meWorld(), this.people, ALERT_PX, this.scale).map((p) => p.id) : []);
    for (const id of this.alertIds) if (!next.has(id)) this.tokenEls.get(id)?.removeAttribute("data-alert");
    for (const id of next) if (!this.alertIds.has(id)) this.tokenEls.get(id)?.setAttribute("data-alert", "true");
    this.alertIds = next;
  }

  private resolveZoneDestination(world: FloorWorld, zone: PlazaZoneId): FloorPoint {
    const center = zoneCenter(world, zone);
    const scale = this.scale > 0 ? this.scale : 1;
    const clearance = TOKEN_FRONT_PX / scale;
    const minDistanceToPeople = (pt: FloorPoint): number => {
      let minDist = Infinity;
      for (const person of this.people) {
        const d = Math.hypot(person.x - pt.x, person.y - pt.y);
        if (d < minDist) minDist = d;
      }
      return minDist;
    };
    if (minDistanceToPeople(center) >= clearance) return center;

    const area = seatArea(zoneRect(world, zone));
    const minX = Math.max(FLOOR_EDGE, area.x);
    const maxX = Math.min(world.width - FLOOR_EDGE, area.x + area.w);
    const minY = Math.max(FLOOR_EDGE, area.y);
    const maxY = Math.min(world.height - FLOOR_EDGE, area.y + area.h);
    const clampInZone = (x: number, y: number): FloorPoint => ({
      x: Math.min(maxX, Math.max(minX, x)),
      y: Math.min(maxY, Math.max(minY, y)),
    });

    const directions: readonly (readonly [number, number])[] = [
      [0, 1],
      [1, 0],
      [-1, 0],
      [0.85, 0.75],
      [-0.85, 0.75],
      [0, -1],
      [0.85, -0.75],
      [-0.85, -0.75],
    ];
    let bestPoint = center;
    let bestDist = minDistanceToPeople(center);

    for (const mult of [1.15, 1.55]) {
      const step = clearance * mult;
      for (const [dx, dy] of directions) {
        const candidate = clampInZone(center.x + dx * step, center.y + dy * step);
        const d = minDistanceToPeople(candidate);
        if (d >= clearance) return candidate;
        if (d > bestDist) {
          bestDist = d;
          bestPoint = candidate;
        }
      }
    }
    return bestPoint;
  }

  private placeMarker(p: FloorPoint | null): void {
    const el = this.markerEl;
    if (!el) return;
    if (p) el.style.transform = `translate3d(${p.x * this.scale - 9}px, ${p.y * this.scale - 9}px, 0)`;
    el.dataset.visible = p ? "true" : "false";
  }

  private writeDom(): void {
    if (!this.world || !(this.scale > 0)) return;
    const s = this.scale;
    if (this.worldEl) this.worldEl.style.transform = `translate3d(${this.offX}px, ${this.offY - this.camY * s}px, 0)`;
    const me = this.meEl;
    if (!me) return;
    me.style.transform = `translate3d(${this.motion.x * s - 20}px, ${this.motion.y * s - 20}px, 0)`;
    const moving = !isIdle(this.motion, this.input());
    const flag = moving ? "true" : "false";
    if (me.dataset.moving !== flag) me.dataset.moving = flag;
    if (me.dataset.facing !== this.facing) me.dataset.facing = this.facing;
    if (moving) {
      const notch = this.notchEl?.isConnected ? this.notchEl : (this.notchEl = me.querySelector<HTMLElement>("[data-plaza-me-notch]"));
      if (notch) {
        const angle = Math.round((Math.atan2(this.motion.vy, this.motion.vx) * 180) / Math.PI);
        if (angle !== this.heading && (this.motion.vx !== 0 || this.motion.vy !== 0)) {
          this.heading = angle;
          notch.style.transform = `rotate(${angle}deg)`;
        }
      }
    }
  }

  private meScreen(): FloorPoint {
    return { x: this.motion.x * this.scale + this.offX, y: (this.motion.y - this.camY) * this.scale + this.offY };
  }

  private publish(): void {
    const prev = this.snapshot;
    const card = this.prox.card;
    const cardChanged = !sameCard(card, prev.cardFor);
    if (cardChanged) this.cardMe = card ? this.meScreen() : null;
    const next: FloorSnapshot = {
      layout: this.world?.layout ?? null,
      mode: this.mode,
      scale: this.world ? this.scale : 0,
      stageW: this.stageW,
      stageH: this.stageH,
      offsetX: this.offX,
      offsetY: this.offY,
      zoneId: this.world ? this.zoneId : null,
      nearestId: card?.kind === "person" && !this.prox.pinned ? card.id : null,
      moving: this.world ? !isIdle(this.motion, this.input()) : false,
      facing: this.facing,
      cardFor: cardChanged ? card : prev.cardFor,
      cardOpenedBy: this.prox.openedBy,
      cardMe: this.cardMe,
    };
    const same = (Object.keys(next) as (keyof FloorSnapshot)[]).every((k) => next[k] === prev[k]);
    if (same) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}
