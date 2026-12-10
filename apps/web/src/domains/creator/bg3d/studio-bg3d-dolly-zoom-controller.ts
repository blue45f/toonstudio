import { composeStudioBg3dDollyZoom, studioBg3dDollyDragFov, type StudioBg3dDollyPoint } from "./studio-bg3d-dolly-zoom";
import { copyStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dCameraSettings, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { BgViewportApi } from "./studio-bg3d-camera-application";

export type StudioBg3dDollyZoomNotice = "choose" | "miss" | "range" | "changed" | "unavailable" | "saveFailed" | null;
export interface StudioBg3dDollyZoomState {
  readonly phase: "idle" | "picking" | "dragging";
  readonly input: "pointer" | "keyboard" | null;
  readonly fovDegrees: number | null;
  readonly notice: StudioBg3dDollyZoomNotice;
}
export interface StudioBg3dDollyZoomSource {
  readonly revision: number;
  readonly session: unknown;
  readonly document: StudioBg3dSceneDocument;
  readonly primitives: readonly unknown[];
  readonly customModels: readonly unknown[];
  readonly viewport: BgViewportApi;
  readonly camera: object;
}
interface Ports {
  available(): boolean;
  prepare(): void;
  readSource(): StudioBg3dDollyZoomSource | null;
  readCanonical(): StudioBg3dSceneDocument | null;
  commit(before: StudioBg3dCameraSettings, next: StudioBg3dSceneDocument): boolean;
}
interface Session {
  readonly source: StudioBg3dDollyZoomSource;
  readonly document: StudioBg3dSceneDocument;
  readonly before: StudioBg3dCameraSettings;
  latest: StudioBg3dCameraSettings;
  anchor: StudioBg3dDollyPoint | null;
  y: number;
  height: number;
}
const EMPTY: StudioBg3dDollyZoomState = Object.freeze({ phase: "idle", input: null, fovDegrees: null, notice: null });
function sameSource(a: StudioBg3dDollyZoomSource, b: StudioBg3dDollyZoomSource): boolean {
  return a.revision === b.revision && a.session === b.session && a.document === b.document && a.primitives === b.primitives && a.customModels === b.customModels
    && a.viewport === b.viewport && a.camera === b.camera;
}

/** 미리보기는 뷰포트만 소유한다. 정본과 명령 이력은 확정 시 한 번만 변경한다. */
export class StudioBg3dDollyZoomController {
  private state = EMPTY;
  private session: Session | null = null;
  private picker: { owner: object; pick: () => StudioBg3dDollyPoint | null } | null = null;
  private readonly listeners = new Set<() => void>();
  constructor(private readonly ports: Ports) {}
  readonly getSnapshot = (): StudioBg3dDollyZoomState => this.state;
  readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  readonly isActive = (): boolean => this.session !== null;
  private publish(patch: Partial<StudioBg3dDollyZoomState>): void {
    this.state = Object.freeze({ ...this.state, ...patch }); for (const listener of this.listeners) listener();
  }
  private ownsPreview(session: Session): boolean {
    const source = this.ports.readSource();
    return source !== null && sameSource(source, session.source)
      && sameStudioBg3dNavigationView(source.viewport.readView(), session.latest);
  }
  private current(session: Session): boolean { return this.ports.available() && this.ownsPreview(session); }
  readonly arm = (): boolean => {
    if (this.session) { this.cancel(); return false; }
    if (!this.ports.available()) { this.publish({ notice: "unavailable" }); return false; }
    this.ports.prepare();
    const source = this.ports.readSource(), document = this.ports.readCanonical();
    if (!source || !document || !this.ports.available()) { this.publish({ notice: "unavailable" }); return false; }
    const before = copyStudioBg3dNavigationView(source.viewport.readView());
    if (before.projection === "orthographic" || !source.viewport.applyView(before)) { this.publish({ notice: "unavailable" }); return false; }
    this.session = { source, document, before, latest: before, anchor: null, y: 0, height: 1 };
    this.publish({ phase: "picking", input: null, fovDegrees: before.fovDegrees, notice: "choose" }); return true;
  };
  connectPicker(owner: object, pick: () => StudioBg3dDollyPoint | null): () => void {
    this.picker = { owner, pick };
    return () => { if (this.picker?.owner === owner) { this.cancel(); this.picker = null; } };
  }
  begin(anchor: StudioBg3dDollyPoint | null, y: number, height: number, input: "pointer" | "keyboard" = "pointer"): boolean {
    const session = this.session;
    if (!session || this.state.phase !== "picking") return false;
    if (!this.current(session)) { this.cancel("changed"); return false; }
    if (!anchor) { this.publish({ notice: "miss" }); return false; }
    if (!Number.isFinite(y) || !Number.isFinite(height) || height <= 0 || !composeStudioBg3dDollyZoom(session.before, anchor, session.before.fovDegrees)) {
      this.publish({ notice: "range" }); return false;
    }
    session.anchor = [...anchor]; session.y = y; session.height = height;
    this.publish({ phase: "dragging", input, notice: null }); return true;
  }
  readonly beginCenter = (): boolean => this.begin(this.picker?.pick() ?? null, 0, 1, "keyboard");
  private applyFov(fov: number | null): boolean {
    const session = this.session;
    if (!session?.anchor || this.state.phase !== "dragging") return false;
    if (!this.current(session)) { this.cancel("changed"); return false; }
    const next = fov === null ? null : composeStudioBg3dDollyZoom(session.before, session.anchor, fov);
    if (!next) { this.publish({ notice: "range" }); return false; }
    if (!session.source.viewport.applyView(next)) { this.cancel("unavailable"); return false; }
    session.latest = copyStudioBg3dNavigationView(next); this.publish({ fovDegrees: next.fovDegrees, notice: null }); return true;
  }
  move(y: number): boolean {
    const session = this.session;
    return session ? this.applyFov(studioBg3dDollyDragFov(session.before.fovDegrees, y - session.y, session.height)) : false;
  }
  nudge(direction: -1 | 1, fine = false): boolean {
    const session = this.session;
    return session ? this.applyFov(Math.max(10, Math.min(120, session.latest.fovDegrees + direction * (fine ? 0.25 : 2)))) : false;
  }
  readonly finish = (): boolean => {
    const session = this.session;
    if (!session || this.state.phase !== "dragging") return false;
    if (!this.current(session)) { this.cancel("changed"); return false; }
    if (sameStudioBg3dNavigationView(session.before, session.latest)) { this.cancel(); return true; }
    const bytes = serializeStudioBg3dSceneDocument({ ...session.document, camera: session.latest });
    const next = bytes === null ? null : parseStudioBg3dSceneDocument(bytes);
    if (!next) { this.cancel("saveFailed"); return false; }
    try {
      if (!this.ports.commit(session.before, next)) { this.cancel("saveFailed"); return false; }
    } catch { this.cancel("saveFailed"); return false; }
    this.session = null; this.publish({ phase: "idle", input: null, fovDegrees: next.camera.fovDegrees, notice: null }); return true;
  };
  readonly cancel = (notice: StudioBg3dDollyZoomNotice = null): void => {
    const session = this.session; this.session = null;
    if (!session) { if (notice) this.publish({ notice }); return; }
    if (this.ownsPreview(session)) session.source.viewport.applyView(session.before);
    this.publish({ phase: "idle", input: null, fovDegrees: null, notice });
  };
  reconcile(): void { if (this.session && !this.current(this.session)) this.cancel("changed"); }
}
