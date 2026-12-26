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
  captureOwner?(): (() => boolean) | null;
  preview(view: StudioBg3dCameraSettings): boolean | void;
  commitPan?(before: StudioBg3dCameraSettings, after: StudioBg3dCameraSettings): boolean;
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
  private pan: {
    readonly before: StudioBg3dCameraSettings;
    readonly owns: () => boolean;
    latest: StudioBg3dCameraSettings;
  } | null = null;
  private pending: { index: number; view: StudioBg3dCameraSettings; since: number } | null = null;
  constructor(private readonly ports: StudioBg3dCameraNavigationPorts) {}
  readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  readonly getSnapshot = (): StudioBg3dCameraNavigationState => this.state;
  /** 탐색 이력에 확정된 구도만 다른 장면 명령의 기준으로 사용한다. 지도에 보이는 위치는 드래그 중일 수 있다. */
  isSettledView(view: StudioBg3dCameraSettings, activeShotId: string | null = null): boolean {
    if (!this.connection || !this.state.ready || this.state.activeShotId !== activeShotId || this.ports.blocked()
      || this.gesture || this.drainGesture || this.pan || this.pending || this.stableFrames < 3) return false;
    const saved = this.history.current, live = this.ports.readView();
    if (!saved || !live || !sameStudioBg3dNavigationView(saved, live)) return false;
    // 직교 카메라의 기본 높이는 탐색 포트가 실제 프러스텀에서 보완한다.
    const candidate = view.projection === "orthographic" && view.orthographicHeight === undefined && live.orthographicHeight !== undefined
      ? { ...view, orthographicHeight: live.orthographicHeight } : view;
    return sameStudioBg3dNavigationView(live, candidate, 1e-8);
  }
  private publish(patch: Partial<StudioBg3dCameraNavigationState> = {}): void {
    this.state = Object.freeze({ ...this.state, count: this.history.count, index: this.history.index,
      canBack: this.history.canBack, canForward: this.history.canForward, restoring: this.pending !== null, ...patch });
    for (const listener of this.listeners) listener();
  }
  reset(): void {
    this.history = new StudioBg3dCameraNavigationHistory(); this.shotHistories.clear(); this.shotHistories.set(null, this.history); this.shotIds = undefined;
    this.lastSample = null; this.stableFrames = 0;
    this.gesture = false; this.drainGesture = false; this.pan = null; this.pending = null;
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
    this.lastSample = null; this.stableFrames = 0; this.gesture = false; this.drainGesture = false; this.pan = null; this.pending = null;
    this.publish({ activeShotId: key, ready: false, view: null, mapHeight: null, map: null });
  }
  connect(token: object): () => void {
    if (this.connection !== token) {
      this.pan = null; this.gesture = false; this.drainGesture = false;
      if (this.state.ready) this.publish({ ready: false });
    }
    this.connection = token; this.lastSample = null; this.stableFrames = 0;
    return () => { if (this.connection === token) { this.connection = null; this.pan = null; this.gesture = false; this.drainGesture = false; this.publish({ ready: false }); } };
  }
  observe(token: object, view: StudioBg3dCameraSettings, now: number, settle?: () => StudioBg3dCameraSettings | null): boolean {
    if (this.connection !== token || !isFiniteStudioBg3dNavigationView(view)) return false;
    if (this.ports.blocked()) { this.stableFrames = 0; this.lastSample = null; return false; }
    this.syncShotScope();
    if (this.pan && (!this.pan.owns() || !sameStudioBg3dNavigationView(this.pan.latest, view))) this.dropPan();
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
      // 같은 구도로 돌아와 이력이 늘지 않아도 편집 패널에는 안정화 완료를 알린다.
      if (this.history.record(finalView) || !this.state.ready || this.stableFrames === 3) {
        this.publish({ ready: true, view: copyStudioBg3dNavigationView(finalView) });
      }
      return false;
    }
    // 누른 채 멈춘 구도는 다시 그릴 필요가 없다. 이동과 놓기 이벤트가 관측을 재개한다.
    return this.stableFrames < 3;
  }
  beginGesture(): boolean {
    if (this.pan || this.ports.blocked()) return false;
    this.syncShotScope();
    if (this.pending || !this.connection || !this.state.ready) return false;
    const view = this.ports.readView(); if (!view || !isFiniteStudioBg3dNavigationView(view)) return false;
    if (this.history.record(view)) this.publish({ ready: true, view: copyStudioBg3dNavigationView(view) });
    this.gesture = true; this.drainGesture = true; this.stableFrames = 0; return true;
  }
  endGesture(): void { if (!this.pan) { this.gesture = false; this.stableFrames = 0; } }
  private captureOwner(): (() => boolean) | null {
    const connection = this.connection, history = this.history;
    const active = this.ports.readShotScope?.().activeShotId ?? null;
    const current = this.ports.captureOwner ? this.ports.captureOwner() : () => true;
    if (!connection || !current) return null;
    return () => connection === this.connection && history === this.history
      && active === (this.ports.readShotScope?.().activeShotId ?? null) && current();
  }
  private dropPan(): void {
    this.pan = null;
    this.drainGesture = false;
    this.endGesture();
  }
  private ownsPan(): boolean {
    const pan = this.pan;
    if (!pan || !pan.owns()) return false;
    const current = this.ports.readView();
    return !!current && pan.owns() && sameStudioBg3dNavigationView(current, pan.latest);
  }
  readonly isPanning = (): boolean => this.pan !== null;
  beginPan(): boolean {
    if (this.gesture || this.pan || this.ports.blocked() || !this.state.ready) return false;
    this.syncShotScope();
    if (!this.state.ready || this.pending) return false;
    const owns = this.captureOwner(), view = this.ports.readView();
    if (!owns || !view || !isFiniteStudioBg3dNavigationView(view) || !owns() || this.ports.blocked()) return false;
    const before = copyStudioBg3dNavigationView(view);
    this.pan = { before, latest: before, owns };
    this.gesture = true; this.stableFrames = 0; this.drainGesture = false;
    return true;
  }
  previewPan(view: StudioBg3dCameraSettings): boolean {
    const pan = this.pan;
    if (!pan) return false;
    if (this.ports.blocked() || !this.ownsPan()) { this.dropPan(); return false; }
    if (!isFiniteStudioBg3dNavigationView(view) || this.ports.preview(view) === false) return false;
    pan.latest = copyStudioBg3dNavigationView(view);
    if (!this.ownsPan()) { this.dropPan(); return false; }
    return true;
  }
  endPan(cancel = false): void {
    const pan = this.pan;
    if (!pan) return;
    const current = this.ownsPan();
    this.dropPan();
    if (!current || !pan.owns()) return;
    if (cancel || this.ports.blocked()) {
      this.ports.preview(pan.before);
      return;
    }
    if (sameStudioBg3dNavigationView(pan.before, pan.latest)) return;
    if (this.ports.commitPan && !this.ports.commitPan(pan.before, pan.latest)) {
      const live = this.ports.readView();
      if (live && pan.owns() && sameStudioBg3dNavigationView(live, pan.latest)) this.ports.preview(pan.before);
      this.ports.reportError("지도에서 이동한 구도를 저장하지 못했어요.");
      return;
    }
    this.history.record(pan.before);
    this.drainGesture = true;
  }
  step(direction: -1 | 1, now = performance.now()): boolean {
    if (this.ports.blocked()) return false;
    this.syncShotScope();
    if (!this.state.ready || this.gesture || this.pending || !this.connection) return false;
    const owns = this.captureOwner();
    if (!owns || !owns()) return false;
    this.ports.finishPreview();
    if (!owns() || this.ports.blocked()) return false;
    const current = this.ports.readView();
    if (!current || !owns() || this.ports.blocked()) return false;
    this.history.record(current);
    const index = this.history.index + direction, target = this.history.read(index);
    if (!target) { this.publish(); return false; }
    if (!owns() || this.ports.blocked() || !this.ports.apply(target)) return false;
    this.pending = { index, view: target, since: now }; this.stableFrames = 0; this.lastSample = null; this.publish(); return true;
  }
  setMapOpen(open: boolean): void {
    if (open === this.state.mapOpen) return;
    if (!open) this.endPan(true);
    this.publish({ mapOpen: open });
  }
  setMapHeight(height: number | null): void {
    if (height !== null && (!Number.isFinite(height) || Math.abs(height) > 10_000)) return;
    if (this.ports.blocked()) return;
    this.syncShotScope();
    if (!this.state.ready || this.pending || height === this.state.mapHeight) return;
    this.endPan(true);
    this.publish({ mapHeight: height });
  }
  expireRestore(now = performance.now()): void {
    if (!this.pending || now - this.pending.since <= 5_000) return;
    this.pending = null; this.publish(); this.ports.reportError("실제 카메라의 복원이 확인되지 않아 카메라 이력을 이동하지 않았어요.");
  }
  setMap(snapshot: StudioBg3dMinimapSnapshot): void {
    if (JSON.stringify(snapshot) === JSON.stringify(this.state.map)) return;
    this.endPan(true);
    this.publish({ map: snapshot });
  }
}
