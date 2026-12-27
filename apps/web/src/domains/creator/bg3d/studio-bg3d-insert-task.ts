export type StudioBg3dInsertProgress =
  | "preparing" | "capturing" | "processing" | "applying" | "cancelling"
  | { readonly completed: number; readonly total: number };

/** 같은 촬영의 중단 신호와 진행 상태를 함께 소유한다. 진행률은 헤더만 다시 그린다. */
export class StudioBg3dInsertTask extends AbortController {
  private progress: StudioBg3dInsertProgress = "preparing";
  private readonly listeners = new Set<() => void>();
  private manual = false;

  constructor() {
    super();
    this.signal.addEventListener("abort", () => {
      if (this.progress !== "applying") this.publish("cancelling");
    }, { once: true });
  }

  readonly read = () => this.progress;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get cancelledByUser() { return this.manual; }

  readonly cancel = () => {
    // 저장 요청을 넘긴 뒤에는 원고를 변경하지 않았다고 보장할 수 없다.
    if (this.signal.aborted || this.progress === "applying") return;
    this.manual = true;
    this.abort();
  };

  update(progress: Exclude<StudioBg3dInsertProgress, "cancelling">) {
    if (!this.signal.aborted && this.progress !== "applying") this.publish(progress);
  }

  private publish(progress: StudioBg3dInsertProgress) {
    this.progress = progress;
    for (const listener of this.listeners) listener();
  }
}
