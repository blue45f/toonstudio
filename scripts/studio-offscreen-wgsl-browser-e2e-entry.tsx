/**
 * 실브라우저(Chromium WebGPU + OffscreenCanvas WebWorker + COOP/COEP SAB + OPFS) E2E 하네스 엔트리.
 * 실제 React 19 + Tailwind 스튜디오 스타일 환경에서 StudioExtremeInputPipelineSection을 마운트한다.
 */

import { useState } from "react";
import { createRoot } from "react-dom/client";

import StudioExtremeInputPipelineSection from "../apps/web/src/domains/creator/drawing/offscreen-input-pipeline/StudioInputPipelineSection";

import type {
  ExtremeDeviceLossDrillResult,
  ExtremeWorkerDiagnosticsPayload,
} from "../apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-canvas.worker";
import type { StudioExtremeOffscreenHostBridge } from "../apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-offscreen-host-bridge";

interface StrokeStepPoint {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
}

export interface StudioExtremeBrowserE2eHarnessApi {
  isBridgeReady(): boolean;
  setDensity(next: "compact" | "touch"): void;
  queryDiagnostics(sampleX: number, sampleY: number): Promise<ExtremeWorkerDiagnosticsPayload>;
  runDeviceLossDrill(sampleX: number, sampleY: number): Promise<ExtremeDeviceLossDrillResult>;
  dispatchCanvasStroke(points: readonly StrokeStepPoint[], cancelInsteadOfUp?: boolean): void;
  disposeBridge(): Promise<number | null>;
}

declare global {
  interface Window {
    __studioExtremeBrowserE2e?: StudioExtremeBrowserE2eHarnessApi;
  }
}

let activeBridge: StudioExtremeOffscreenHostBridge | null = null;
let updateDensityState: ((d: "compact" | "touch") => void) | null = null;

function createCanvasPointerEvent(
  type: string,
  canvas: HTMLCanvasElement,
  pt: StrokeStepPoint,
  timeStamp: number,
  coalescedPts?: readonly StrokeStepPoint[],
): PointerEvent {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width > 0 ? rect.width / canvas.width : 1;
  const scaleY = canvas.height > 0 ? rect.height / canvas.height : 1;
  const clientX = rect.left + pt.x * scaleX;
  const clientY = rect.top + pt.y * scaleY;
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    pointerType: "pen",
    isPrimary: true,
    button: 0,
    buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1,
    clientX,
    clientY,
    pressure: pt.pressure ?? 0.78,
    tiltX: pt.tiltX ?? 8,
    tiltY: pt.tiltY ?? -5,
  });
  Object.defineProperty(ev, "timeStamp", { value: timeStamp });
  if (type === "pointermove" && coalescedPts && coalescedPts.length > 0) {
    const coalescedEvents = coalescedPts.map((c, idx) =>
      createCanvasPointerEvent("pointermove", canvas, c, timeStamp - (coalescedPts.length - 1 - idx) * 2.0),
    );
    Object.defineProperty(ev, "getCoalescedEvents", { value: () => coalescedEvents });
    Object.defineProperty(ev, "getPredictedEvents", {
      value: () => [
        createCanvasPointerEvent(
          "pointermove",
          canvas,
          { x: Math.min(canvas.width - 2, pt.x + 1), y: pt.y, pressure: pt.pressure ?? 0.78 },
          timeStamp + 4.167,
        ),
      ],
    });
  }
  return ev;
}

window.__studioExtremeBrowserE2e = {
  isBridgeReady: () => activeBridge !== null,
  setDensity: (next) => {
    updateDensityState?.(next);
  },
  queryDiagnostics: async (sampleX: number, sampleY: number) => {
    if (!activeBridge) throw new Error("Offscreen host bridge is not ready");
    return activeBridge.queryDiagnostics(sampleX, sampleY);
  },
  runDeviceLossDrill: async (sampleX: number, sampleY: number) => {
    if (!activeBridge) throw new Error("Offscreen host bridge is not ready");
    return activeBridge.runDeviceLossDrill(sampleX, sampleY);
  },
  dispatchCanvasStroke: (points: readonly StrokeStepPoint[], cancelInsteadOfUp = false) => {
    const canvas = document.querySelector<HTMLCanvasElement>("[data-studio-extreme-offscreen-canvas='true']");
    if (!canvas || points.length === 0) throw new Error("Offscreen canvas element not mounted");
    let now = performance.now();
    const first = points[0]!;
    canvas.dispatchEvent(createCanvasPointerEvent("pointerdown", canvas, first, now));
    for (let i = 1; i < points.length; i += 1) {
      now += 4.167;
      const prev = points[i - 1]!;
      const cur = points[i]!;
      const mid: StrokeStepPoint = {
        x: 0.5 * (prev.x + cur.x),
        y: 0.5 * (prev.y + cur.y),
        pressure: cur.pressure ?? 0.78,
      };
      canvas.dispatchEvent(createCanvasPointerEvent("pointermove", canvas, cur, now, [mid, cur]));
    }
    now += 4.167;
    const last = points[points.length - 1]!;
    canvas.dispatchEvent(
      createCanvasPointerEvent(cancelInsteadOfUp ? "pointercancel" : "pointerup", canvas, last, now),
    );
  },
  disposeBridge: async () => {
    const bridge = activeBridge;
    activeBridge = null;
    if (!bridge) return null;
    return bridge.dispose();
  },
};

function HarnessApp() {
  const [density, setDensity] = useState<"compact" | "touch">("compact");
  updateDensityState = setDensity;
  return (
    <main className="min-h-screen bg-bg p-3 text-fg">
      <div className={density === "touch" ? "mx-auto w-full max-w-full" : "mx-auto w-full max-w-[440px]"}>
        <StudioExtremeInputPipelineSection
          density={density}
          onBridgeReady={(bridge) => {
            activeBridge = bridge;
          }}
        />
      </div>
    </main>
  );
}

const mountEl = document.getElementById("extreme-e2e-root");
if (!mountEl) throw new Error("Missing #extreme-e2e-root");
createRoot(mountEl).render(<HarnessApp />);
