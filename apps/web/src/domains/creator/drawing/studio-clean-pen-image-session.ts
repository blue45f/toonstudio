import type { El } from "../studio-element-model";
import {
  isStudioCleanPenImageBasisCurrent,
  planStudioCleanPenImageApply,
  type StudioCleanPenImageBasis,
  type StudioCleanPenImageContext,
  type StudioCleanPenImageRefusal,
} from "./studio-clean-pen-image-plan";
import {
  prepareStudioCleanPenImage,
  renderStudioCleanPenImage,
  StudioCleanPenImageRenderError,
} from "./studio-clean-pen-image-render";
import type { StudioCleanPenImageSource, StudioCleanPenImageStroke } from "./studio-clean-pen-image-strokes";

export type StudioCleanPenImageIssue = StudioCleanPenImageRefusal | "unavailable" | "size" | "commitRefused";
export interface StudioCleanPenImageEditState {
  readonly phase: "preparing" | "ready" | "rendering" | "error" | "stale";
  readonly source: StudioCleanPenImageSource | null;
  readonly preview: string | null;
  readonly strokes: readonly StudioCleanPenImageStroke[];
  readonly issue: StudioCleanPenImageIssue | null;
}

interface Ports {
  readonly context: () => StudioCleanPenImageContext;
  readonly publish: (state: StudioCleanPenImageEditState) => void;
  readonly commit: (elements: El[]) => boolean;
  readonly applied: (id: string) => void;
  readonly prepare?: typeof prepareStudioCleanPenImage;
  readonly render?: typeof renderStudioCleanPenImage;
  readonly createId?: () => string;
}

/** 문서 밖에서만 미리보기를 보관한다. 취소된 작업이 늦게 끝나도 적용 가능한 상태로 돌아오지 않는다. */
export class StudioCleanPenImageSession {
  private controller: AbortController | null = null;
  private request = 0;
  private alive = true;
  private pendingStrokes: readonly StudioCleanPenImageStroke[] = [];
  private value: StudioCleanPenImageEditState = {
    phase: "preparing", source: null, preview: null, strokes: [], issue: null,
  };

  constructor(private readonly basis: StudioCleanPenImageBasis, private readonly ports: Ports) {}

  get state(): StudioCleanPenImageEditState { return this.value; }

  private publish(next: StudioCleanPenImageEditState): void {
    if (!this.alive) return;
    this.value = next;
    this.ports.publish(next);
  }

  close(): void {
    this.alive = false;
    this.request += 1;
    this.controller?.abort();
    this.controller = null;
  }

  revalidate(): boolean {
    if (!this.alive || this.value.phase === "stale") return false;
    const context = this.ports.context();
    if (isStudioCleanPenImageBasisCurrent(this.basis, context)) return true;
    this.request += 1;
    this.controller?.abort();
    this.controller = null;
    this.publish({ ...this.value, phase: "stale", issue: context.blocked ? "locked" : "stale" });
    return false;
  }

  private current(request: number, controller: AbortController): boolean {
    return this.alive && this.request === request && !controller.signal.aborted && this.revalidate();
  }

  private fail(error: unknown): void {
    const issue = error instanceof StudioCleanPenImageRenderError && error.reason === "native-size-limit"
      ? "size" : "unavailable";
    this.publish({ ...this.value, phase: "error", issue });
  }

  async start(): Promise<void> {
    if (!this.revalidate()) return;
    const controller = new AbortController(); const request = ++this.request;
    this.controller?.abort(); this.controller = controller;
    this.publish({ ...this.value, phase: "preparing", issue: null });
    try {
      const source = await (this.ports.prepare ?? prepareStudioCleanPenImage)(
        this.basis.source, this.basis.context.sourceWorkId, controller.signal,
      );
      if (!this.current(request, controller)) return;
      this.pendingStrokes = [];
      this.publish({ phase: "ready", source, preview: source.src, strokes: [], issue: null });
    } catch (error) {
      if (this.current(request, controller)) this.fail(error);
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }

  private async preview(strokes: readonly StudioCleanPenImageStroke[]): Promise<void> {
    if (!this.revalidate() || !this.value.source) return;
    const source = this.value.source;
    const controller = new AbortController(); const request = ++this.request;
    this.controller?.abort(); this.controller = controller;
    this.pendingStrokes = strokes;
    this.publish({ ...this.value, phase: "rendering", issue: null });
    try {
      const preview = strokes.length
        ? await (this.ports.render ?? renderStudioCleanPenImage)(source, strokes, controller.signal) : source.src;
      if (!this.current(request, controller)) return;
      this.publish({ phase: "ready", source, preview, strokes, issue: null });
    } catch (error) {
      if (this.current(request, controller)) this.fail(error);
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }

  async addStroke(stroke: StudioCleanPenImageStroke): Promise<void> {
    if (this.value.phase !== "ready") return;
    // 포인터의 다음 이벤트가 완료된 궤적을 바꾸지 못하게 요청별 사본을 만든다.
    await this.preview([...this.value.strokes, { ...stroke, points: [...stroke.points] }]);
  }

  async undoStroke(): Promise<void> {
    if ((this.value.phase === "ready" || this.value.phase === "error") && this.value.strokes.length) {
      await this.preview(this.value.strokes.slice(0, -1));
    }
  }

  async reset(): Promise<void> {
    if (this.value.phase === "ready" || this.value.phase === "error") await this.preview([]);
  }

  async retry(): Promise<void> {
    if (this.value.phase !== "error") return;
    if (this.value.source) await this.preview(this.pendingStrokes);
    else await this.start();
  }

  apply(reviewedPreview: string | null, name: string): boolean {
    if (this.value.phase !== "ready" || !this.value.strokes.length || !this.value.preview
      || reviewedPreview !== this.value.preview || !this.revalidate()) return false;
    const id = (this.ports.createId ?? (() => crypto.randomUUID()))();
    const next = planStudioCleanPenImageApply({
      basis: this.basis, context: this.ports.context(), src: this.value.preview, id, name,
    });
    if (!next) { this.revalidate(); return false; }
    if (!this.ports.commit(next)) {
      this.publish({ ...this.value, issue: "commitRefused" });
      return false;
    }
    this.close();
    this.ports.applied(id);
    return true;
  }
}
