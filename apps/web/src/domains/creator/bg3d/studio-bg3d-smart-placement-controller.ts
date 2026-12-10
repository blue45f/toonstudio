import { createStudioBg3dSmartPlacementGeometry, resolveStudioBg3dSmartPlacementTransform, type StudioBg3dSmartPlacementGeometry } from "./studio-bg3d-smart-placement-geometry";
import { createStudioBg3dPlacementSession, transitionStudioBg3dPlacementSession, type StudioBg3dPlacementPointerTarget, type StudioBg3dPlacementPreviewState, type StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import type { StudioBg3dSmartPlacementRequest, StudioBg3dSmartPlacementTransform } from "./studio-bg3d-smart-placement-types";

interface StudioBg3dSmartPlacementControllerPorts {
  blocked(): boolean;
  beforeBegin?(): void;
  readSession(): StudioBg3dPlacementSessionState;
  publishSession(session: StudioBg3dPlacementSessionState): void;
  reportError(message: string): void;
}
interface OwnedPreview {
  readonly request: StudioBg3dSmartPlacementRequest;
  readonly geometry: StudioBg3dSmartPlacementGeometry;
  readonly excluded: ReadonlySet<string>;
  readonly abort: AbortController;
  token: string;
}
const NO_EXCLUDED_NODES: ReadonlySet<string> = new Set();

/** 표시 소유자와 정본 변경 소유자를 분리해 모델·선택 객체·붙여넣기 그룹에 같은 입력을 제공한다. */
export class StudioBg3dSmartPlacementController {
  private owned: OwnedPreview | null = null;
  private sequence = 0;
  private committingOwner: OwnedPreview | null = null;
  constructor(private readonly ports: StudioBg3dSmartPlacementControllerPorts) {}
  get active(): boolean { return this.owned !== null; }
  get committing(): boolean { return this.committingOwner !== null; }
  get repeatable(): boolean { return this.owned?.request.repeatable !== false; }
  get label(): string | null { return this.owned?.request.label ?? null; }
  get excludedNodeIds(): ReadonlySet<string> { return this.owned?.excluded ?? NO_EXCLUDED_NODES; }
  /** 가변 컨트롤러의 현재 값을 React 표시용 불변 스냅샷으로 분리한다. */
  readControls() { return Object.freeze({ active: this.active, label: this.label, repeatable: this.repeatable, committing: this.committing }); }
  private nextToken(): string { return `smart-${++this.sequence}-${Date.now()}`; }
  begin(request: StudioBg3dSmartPlacementRequest): boolean {
    if (this.ports.blocked() || this.active || this.ports.readSession().phase === "preview" || !request.isCurrent()) return false;
    const geometry = createStudioBg3dSmartPlacementGeometry(request); if (!geometry) {
      this.ports.reportError("객체의 크기와 원본 변환을 확인할 수 없어 스마트 배치를 시작하지 않았어요."); return false;
    }
    const token = this.nextToken(), begun = transitionStudioBg3dPlacementSession(createStudioBg3dPlacementSession(), {
      type: "begin", assetId: request.placementId, storageId: request.placementId, placementToken: token,
      sourceKind: request.sourceKind ?? "clipboard", surfaceHit: geometry.initialHit,
    });
    if (!begun.ok || begun.state.phase !== "preview") return false;
    this.ports.beforeBegin?.();
    this.owned = { request, geometry, token, excluded: new Set(request.excludedNodeIds), abort: new AbortController() };
    const published = this.publishPreview(begun.state); if (!published) this.cancel(); return published;
  }
  private current(): StudioBg3dPlacementPreviewState | null {
    const state = this.ports.readSession(), owned = this.owned;
    if (!owned || this.committing || this.ports.blocked()) return null;
    if (!owned.request.isCurrent() || state.phase !== "preview" || state.identity.placementToken !== owned.token) {
      this.cancel(); this.ports.reportError("배치 중 장면이 바뀌어 임시 배치를 취소했어요."); return null;
    }
    return state;
  }
  private publishPreview(state: StudioBg3dPlacementPreviewState): boolean {
    const owned = this.owned; if (!owned || !owned.request.isCurrent()) { this.cancel(); return false; }
    const transform = resolveStudioBg3dSmartPlacementTransform(owned.geometry, state.placement);
    if (!transform) { this.ports.reportError("위치나 크기가 장면의 안전 범위를 벗어나 이전 배치 상태를 유지했어요."); return false; }
    try {
      if (owned.request.preview(transform) === false) return false;
      if (this.owned !== owned || !owned.request.isCurrent()) { if (this.owned === owned) this.cancel(); return false; }
      owned.token = state.identity.placementToken; this.ports.publishSession(state); return true;
    } catch (error) {
      this.cancel(); this.ports.reportError(error instanceof Error ? error.message : "배치 미리보기를 안전하게 갱신하지 못했어요."); return false;
    }
  }
  move(target: StudioBg3dPlacementPointerTarget, shiftKey: boolean): boolean {
    const state = this.current(); if (!state) return false;
    const next = transitionStudioBg3dPlacementSession(state, { type: "pointer-move", placementToken: state.identity.placementToken, shiftKey, ...target });
    return next.ok && next.state.phase === "preview" && this.publishPreview(next.state);
  }
  rotate(direction: "clockwise" | "counter-clockwise"): void {
    const state = this.current(); if (!state) return;
    const next = transitionStudioBg3dPlacementSession(state, { type: "rotate", placementToken: state.identity.placementToken, direction });
    if (next.ok && next.state.phase === "preview") this.publishPreview(next.state);
  }
  scale(factor: number): void {
    const state = this.current(); if (!state) return;
    const next = transitionStudioBg3dPlacementSession(state, { type: "scale", placementToken: state.identity.placementToken, factor });
    if (next.ok && next.state.phase === "preview") this.publishPreview(next.state);
  }
  offset(distance: number): void {
    const state = this.current(); if (!state || !Number.isFinite(distance)) return;
    const { worldPosition: p, worldNormal: n } = state.placement;
    this.move({ surfaceHit: { point: [p[0] + n[0] * distance, p[1] + n[1] * distance, p[2] + n[2] * distance], normal: n } }, true);
  }
  async commit(target?: StudioBg3dPlacementPointerTarget, shiftKey = false, repeat = false): Promise<boolean> {
    if (target && !this.move(target, shiftKey)) return false;
    const state = this.current(), owned = this.owned; if (!state || !owned) return false;
    const transform = resolveStudioBg3dSmartPlacementTransform(owned.geometry, state.placement);
    const committed = transitionStudioBg3dPlacementSession(state, { type: "click-commit", placementToken: state.identity.placementToken });
    if (!transform || !committed.ok) return false;
    const keepPlacing = repeat && owned.request.repeatable !== false;
    const token = owned.token; this.committingOwner = owned; this.ports.publishSession(Object.freeze({ ...state }));
    try {
      if (!await owned.request.commit(transform, { repeat: keepPlacing, signal: owned.abort.signal })) {
        if (this.owned === owned && !owned.request.isCurrent()) this.cancel();
        return false;
      }
      if (this.owned !== owned || owned.token !== token || owned.abort.signal.aborted) return true;
      if (!owned.request.isCurrent()) { this.cancel(); return true; }
      if (keepPlacing && owned.request.isCurrent()) {
        const next: StudioBg3dPlacementPreviewState = Object.freeze({ ...state, identity: Object.freeze({ ...state.identity, placementToken: this.nextToken() }) });
        this.publishPreview(next);
      } else { this.owned = null; this.ports.publishSession(committed.state); }
      return true;
    } catch (error) {
      if (this.owned === owned && !owned.abort.signal.aborted) this.ports.reportError(error instanceof Error ? error.message : "배치를 정본에 반영하지 못했어요."); return false;
    } finally {
      if (this.committingOwner === owned) {
        this.committingOwner = null;
        const current = this.ports.readSession();
        if (this.owned === owned && current.phase === "preview") this.ports.publishSession(Object.freeze({ ...current }));
      }
    }
  }
  cancel(): void {
    const owned = this.owned; if (!owned) return;
    this.owned = null; if (this.committingOwner === owned) this.committingOwner = null; owned.abort.abort();
    try { owned.request.cancel(); }
    catch (error) { this.ports.reportError(error instanceof Error ? error.message : "임시 배치 표시를 해제하지 못했어요."); }
    finally {
      const state = this.ports.readSession();
      if (state.phase === "preview" && state.identity.placementToken === owned.token) {
        const next = transitionStudioBg3dPlacementSession(state, { type: "escape", placementToken: owned.token });
        if (next.ok) this.ports.publishSession(next.state);
      }
    }
  }
  readTransform(): StudioBg3dSmartPlacementTransform | null {
    const state = this.ports.readSession(), owned = this.owned;
    return owned && state.phase === "preview" && state.identity.placementToken === owned.token
      ? resolveStudioBg3dSmartPlacementTransform(owned.geometry, state.placement) : null;
  }
  reconcile(): void { if (this.owned && !this.owned.request.isCurrent()) this.cancel(); }
}
