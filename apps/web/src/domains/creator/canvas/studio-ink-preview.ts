interface InkPresenter {
  updateInkTrailStartPoint(event: PointerEvent, style: { color: string; diameter: number }): void;
}
interface InkNavigator {
  ink?: { requestPresenter(options: { presentationArea: Element }): Promise<InkPresenter> };
}
export interface InkStyle {
  readonly color: string;
  readonly diameterCss: number;
  readonly previewAllowed: boolean;
}
type ScreenPoint = Pick<PointerEvent, "clientX" | "clientY">;

/** 입력을 구독하지 않는다. 기존 입력 권위가 승인한 실제 끝점에만 짧은 표시용 꼬리를 붙인다. */
export function mountInkPreview(area: HTMLElement, canvas: HTMLCanvasElement) {
  let presenter: InkPresenter | undefined;
  let active: { stroke: string; pointer: number; delegated?: InkPresenter } | undefined;
  let dirty: [number, number, number, number] | undefined;
  let expiry: number | undefined;
  let rect = area.getBoundingClientRect();
  let ctx: CanvasRenderingContext2D | null = null;
  const lifetime = new AbortController();
  const { signal } = lifetime;

  async function prepare() {
    if (!window.isSecureContext) return;
    try {
      const result = await (navigator as InkNavigator).ink?.requestPresenter({ presentationArea: area });
      if (!signal.aborted) presenter = result;
    } catch {
      presenter = undefined;
    }
  }

  function clear() {
    if (expiry !== undefined) window.clearTimeout(expiry);
    expiry = undefined;
    if (dirty) ctx?.clearRect(...dirty);
    dirty = undefined;
  }
  function reset() {
    clear();
    active = undefined;
  }
  function resize() {
    reset();
    rect = area.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round(rect.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx?.setTransform(width / rect.width, 0, 0, height / rect.height, 0, 0);
  }
  function begin(stroke: string, event: PointerEvent, style: InkStyle, synchronousTip: boolean) {
    if (signal.aborted || active || !event.isTrusted || !event.isPrimary || event.pointerType !== "pen"
      || !style.previewAllowed) return;
    const delegated = synchronousTip ? presenter : undefined;
    if (!delegated && !ctx) {
      try {
        ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
      } catch {
        return;
      }
    }
    resize();
    if (rect.width > 0 && rect.height > 0) active = { stroke, pointer: event.pointerId, delegated };
  }
  // null은 표시 영수증이 없음을, 빈 배열은 현재 끝점까지 이미 표시했음을 뜻한다.
  function move(stroke: string, event: PointerEvent, style: InkStyle, tail: readonly ScreenPoint[] | null) {
    if (active?.stroke !== stroke || active.pointer !== event.pointerId) return;
    clear();
    const diameter = style.diameterCss;
    if (!event.isTrusted || !(event.buttons & 1) || !style.previewAllowed || !Number.isFinite(diameter)
      || diameter <= 0 || diameter > 128) return reset();
    if (!tail || tail.length > 32) return;
    if (active.delegated) {
      if (tail.length) return;
      try {
        active.delegated.updateInkTrailStartPoint(event, { color: style.color, diameter });
      } catch {
        presenter = undefined;
        reset();
      }
      return;
    }
    const context = ctx;
    if (!context || !event.getPredictedEvents) return;
    let predictions: readonly PointerEvent[];
    try {
      predictions = event.getPredictedEvents();
    } catch {
      return;
    }
    const first = tail[0] ?? event;
    let left = first.clientX - rect.left;
    let right = left;
    let top = first.clientY - rect.top;
    let bottom = top;
    const line = (point: ScreenPoint) => {
      const x = point.clientX - rect.left;
      const y = point.clientY - rect.top;
      context.lineTo(x, y);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    };
    context.beginPath();
    context.moveTo(left, top);
    for (let index = 1; index < tail.length; index += 1) {
      const point = tail[index];
      if (point) line(point);
    }
    if (tail.length) line(event);
    let time = event.timeStamp;
    let count = 0;
    for (const point of predictions) {
      if (point.pointerId !== event.pointerId || !Number.isFinite(point.clientX) || !Number.isFinite(point.clientY)
        || !(point.timeStamp > time && point.timeStamp <= event.timeStamp + 16)) continue;
      line(point);
      time = point.timeStamp;
      if (++count === 6) break;
    }
    if (!count) return;
    context.lineCap = context.lineJoin = "round";
    context.strokeStyle = style.color;
    context.lineWidth = diameter;
    context.stroke();
    const pad = diameter / 2 + 2;
    dirty = [left - pad, top - pad, right - left + pad * 2, bottom - top + pad * 2];
    expiry = window.setTimeout(clear, 24);
  }
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  observer?.observe(area);
  window.addEventListener("resize", resize, { signal });
  window.addEventListener("blur", reset, { signal });
  window.addEventListener("pagehide", reset, { signal });
  window.addEventListener("scroll", reset, { signal, capture: true, passive: true });
  document.addEventListener("visibilitychange", reset, { signal });
  void prepare();
  return {
    begin, move, reset,
    end(stroke: string, pointer: number) {
      if (active?.stroke === stroke && active.pointer === pointer) reset();
    },
    dispose() {
      lifetime.abort();
      observer?.disconnect();
      reset();
      presenter = undefined;
      canvas.width = canvas.height = 1;
    },
  };
}
export type InkPreview = ReturnType<typeof mountInkPreview>;
