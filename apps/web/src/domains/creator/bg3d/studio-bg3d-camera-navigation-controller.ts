import { StudioBg3dCameraNavigationHistory, copyStudioBg3dNavigationView, isFiniteStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StudioBg3dMinimapSnapshot } from "./studio-bg3d-minimap-geometry";

export interface StudioBg3dCameraNavigationShotScope {
  readonly activeShotId?: string | null;
  readonly shots?: readonly { readonly id: string }[];
}
export interface StudioBg3dCameraNavigationPorts {
  readView(): StudioBg3dCameraSettings | null;
  readShotScope?(): StudioBg3dCameraNavigationShotScope;
  blocked(): boolean;
  apply(view: StudioBg3dCameraSettings): boolean;
  preview(view: StudioBg3dCameraSettings): void;
  finishPreview(): void;
  reportError(message: string): void;
}
export interface StudioBg3dCameraNavigationState {
  readonly ready: boolean;
  readonly view: StudioBg3dCameraSettings | null;
  readonly count: number;
  readonly index: number;
  readonly canBack: boolean;
  readonly canForward: boolean;
  readonly restoring: boolean;
  readonly mapOpen: boolean;
  readonly map: StudioBg3dMinimapSnapshot | null;
  readonly mapHeight: number | null;
  readonly activeShotId: string | null;
}
const EMPTY: StudioBg3dCameraNavigationState = Object.freeze({ ready: false, view: null, count: 0, index: -1, canBack: false, canForward: false, restoring: false, mapOpen: false, map: null, mapHeight: null, activeShotId: null });

/** 갱신 뒤 세 프레임이 안정되면 감속이 끝난 실제 위치를 저장한다. */
export class StudioBg3dCameraNavigationController {
  private history = new StudioBg3dCameraNavigationHistory();
  private readonly shotHistories = new Map<string | null, StudioBg3dCameraNavigationHistory>([[null, this.history]]);
  private shotIds: readonly { readonly id: string }[] | undefined;
  private readonly listeners = new Set<() => void>();
  private state = EMPTY;
  private connection: object | null = null;
  private lastSample: StudioBg3dCameraSettings | null = null;
  private stableFrames = 0;
  private lastPublish = 0;
  private gesture = false;
  private drainGesture = false;
  private manualStart: StudioBg3dCameraSettings | null = null;
  private pending: { index: number; view: StudioBg3dCameraSettings; since: number } | null = null;
  constructor(private readonly ports: StudioBg3dCameraNavigationPorts) {}
  readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  readonly getSnapshot = (): StudioBg3dCameraNavigationState => this.state;
  private publish(patch: Partial<StudioBg3dCameraNavigationState> = {}): void {
    this.state = Object.freeze({ ...this.state, count: this.history.count, index: this.history.index,
      canBack: this.history.canBack, canForward: this.history.canForward, restoring: this.pending !== null, ...patch });
    for (const listener of this.listeners) listener();
  }
  reset(): void {
    this.history = new StudioBg3dCameraNavigationHistory(); this.shotHistories.clear(); this.shotHistories.set(null, this.history); this.shotIds = undefined;
    this.lastSample = null; this.stableFrames = 0;
    this.gesture = false; this.drainGesture = false; this.manualStart = null; this.pending = null;
    this.state = EMPTY; this.publish();
  }
  /** 촬영의 임시 컷 전환은 blocked 상태에서 이 함수에 도달하지 않는다. */
  private syncShotScope(): void {
    const scope = this.ports.readShotScope?.(); if (!scope) return;
    const activeShotId = scope.activeShotId ?? null;
    if (scope.shots !== this.shotIds) {
      const valid = new Set(scope.shots?.map(shot => shot.id));
      for (const key of this.shotHistories.keys()) if (key !== null && !valid.has(key)) this.shotHistories.delete(key);
      this.shotIds = scope.shots;
    }
    const key = activeShotId !== null && scope.shots?.some(shot => shot.id === activeShotId) ? activeShotId : null;
    if (key === this.state.activeShotId && this.shotHistories.get(key) === this.history) return;
    this.history = this.shotHistories.get(key) ?? new StudioBg3dCameraNavigationHistory(); this.shotHistories.set(key, this.history);
    this.lastSample = null; this.stableFrames = 0; this.gesture = false; this.drainGesture = false; this.manualStart = null; this.pending = null;
    this.publish({ activeShotId: key, ready: false, view: null });
  }
  connect(token: object): () => void {
    this.connection = token; this.lastSample = null; this.stableFrames = 0;
    return () => { if (this.connection === token) { this.connection = null; this.gesture = false; this.publish({ ready: false }); } };
  }
  observe(token: object, view: StudioBg3dCameraSettings, now: number, settle?: () => StudioBg3dCameraSettings | null): boolean {
    if (this.connection !== token || !isFiniteStudioBg3dNavigationView(view)) return false;
    if (this.ports.blocked()) { this.stableFrames = 0; this.lastSample = null; return false; }
    this.syncShotScope();
    if (!this.lastSample || !sameStudioBg3dNavigationView(this.lastSample, view)) {
      this.lastSample = copyStudioBg3dNavigationView(view); this.stableFrames = 0;
    } else this.stableFrames += 1;
    if (this.state.view === null || (this.state.mapOpen && now - this.lastPublish >= 100 && !sameStudioBg3dNavigationView(this.state.view, view))) {
      this.lastPublish = now; this.publish({ view: copyStudioBg3dNavigationView(view) });
    }
    if (this.pending) {
      if (now - this.pending.since > 5_000) {
        this.pending = null; this.publish();
        this.ports.reportError("카메라 교체 뒤 이전 구도를 확인하지 못했어요. 이력을 이동하지 않았어요.");
        return false;
      }
      if (this.stableFrames >= 3 && this.history.acknowledge(this.pending.index, view)) {
        this.pending = null; this.publish({ ready: true, view: copyStudioBg3dNavigationView(view) }); return false;
      }
      return true;
    }
    if (!this.gesture && this.stableFrames >= 3) {
      const finalView = this.drainGesture ? settle?.() ?? view : view;
      this.drainGesture = false;
      if (this.history.record(finalView) || !this.state.ready) this.publish({ ready: true, view: copyStudioBg3dNavigationView(finalView) });
      return false;
    }
    return true;
  }
  beginGesture(): boolean {
    if (this.ports.blocked()) return false;
    this.syncShotScope();
    if (this.pending || !this.connection || !this.state.ready) return false;
    const view = this.ports.readView(); if (!view || !isFiniteStudioBg3dNavigationView(view)) return false;
    if (this.history.record(view)) this.publish({ ready: true, view: copyStudioBg3dNavigationView(view) });
    this.gesture = true; this.drainGesture = true; this.stableFrames = 0; return true;
  }
  endGesture(): void { this.gesture = false; this.stableFrames = 0; }
  beginPan(): boolean {
    if (!this.state.ready || !this.beginGesture()) return false;
    this.manualStart = this.ports.readView(); if (!this.manualStart) this.endGesture(); return this.manualStart !== null;
  }
  previewPan(view: StudioBg3dCameraSettings): boolean {
    if (!this.manualStart || this.ports.blocked() || !isFiniteStudioBg3dNavigationView(view)) return false;
    this.ports.preview(view); return true;
  }
  endPan(cancel = false): void {
    const before = this.manualStart; this.manualStart = null;
    if (before && !this.ports.blocked()) { if (cancel) this.ports.preview(before); this.ports.finishPreview(); }
    this.endGesture();
  }
  step(direction: -1 | 1, now = performance.now()): boolean {
    if (this.ports.blocked()) return false;
    this.syncShotScope();
    if (!this.state.ready || this.gesture || this.pending || !this.connection) return false;
    this.ports.finishPreview(); const current = this.ports.readView(); if (!current) return false;
    this.history.record(current);
    const index = this.history.index + direction, target = this.history.read(index);
    if (!target) { this.publish(); return false; }
    if (!this.ports.apply(target)) return false;
    this.pending = { index, view: target, since: now }; this.stableFrames = 0; this.lastSample = null; this.publish(); return true;
  }
  setMapOpen(open: boolean): void { if (open !== this.state.mapOpen) this.publish({ mapOpen: open }); }
  setMapHeight(height: number | null): void {
    if (height !== null && (!Number.isFinite(height) || Math.abs(height) > 10_000)) return;
    if (height !== this.state.mapHeight) this.publish({ mapHeight: height });
  }
  expireRestore(now = performance.now()): void {
    if (!this.pending || now - this.pending.since <= 5_000) return;
    this.pending = null; this.publish(); this.ports.reportError("실제 카메라의 복원이 확인되지 않아 카메라 이력을 이동하지 않았어요.");
  }
  setMap(snapshot: StudioBg3dMinimapSnapshot): void {
    if (JSON.stringify(snapshot) !== JSON.stringify(this.state.map)) this.publish({ map: snapshot });
  }
}
