import { useContext, useEffect, useRef, useState } from "react";

import { LabContext } from "../shell/lab-context";
import { useLabState } from "../state/lab-store";

function playLabDiagnosticTone(hasAlert: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasAlert ? [392.0, 329.63] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = hasAlert ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.07 + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 450);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function LabTelemetryAudioHud() {
  const ctx = useContext(LabContext);
  if (!ctx) return null;
  return <LabTelemetryAudioHudInner />;
}

function LabTelemetryAudioHudInner() {
  const ctx = useContext(LabContext)!;
  const capability = useLabState((s) => s.capability, ctx.store);
  const resultsCount = useLabState((s) => s.reports.length, ctx.store);
  const errorCount = useLabState((s) => s.errors.length, ctx.store);
  const [speaking, setSpeaking] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const totalLanes = ctx.registry.length;
  let supportedCount = 0;
  let fallbackCount = 0;
  for (const lane of ctx.registry) {
    const cap = capability[lane.id];
    if (cap?.status === "supported") supportedCount += 1;
    else if (cap) fallbackCount += 1;
  }
  const pendingCount = Math.max(0, totalLanes - supportedCount - fallbackCount);
  const segments = [
    { id: "supported", label: "활성 레인", count: supportedCount, fill: "var(--color-good, oklch(0.68 0.15 152))" },
    { id: "fallback", label: "미지원·예약", count: fallbackCount, fill: "var(--color-warn, oklch(0.75 0.15 76))" },
    { id: "pending", label: "대기", count: pendingCount, fill: "var(--color-fg-3, oklch(0.58 0.02 250))" },
    { id: "runs", label: "비교 리포트", count: resultsCount, fill: "var(--color-accent, oklch(0.64 0.16 245))" },
    { id: "errors", label: "오류", count: errorCount, fill: "var(--color-bad, oklch(0.63 0.2 26))" },
  ] as const;

  const totalSegs = segments.reduce((sum, s) => sum + s.count, 0);
  const denom = Math.max(1, totalSegs);

  const handleBrief = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (speaking) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setSpeaking(false);
      return;
    }

    playLabDiagnosticTone(errorCount > 0);
    setSpeaking(true);

    const script = `브러시 랩 레인 ${totalLanes}개 중 활성 ${supportedCount}개, 미지원 또는 예약 ${fallbackCount}개, 리포트 ${resultsCount}건, 오류 ${errorCount}건입니다.`;
    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = "ko-KR";
        utter.rate = 1.04;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4200);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1000);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="brush-lab-telemetry-hud"
      className="my-2.5 rounded-xl border border-[var(--lab-line,var(--color-line))] bg-[var(--lab-panel,var(--color-card))] px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold">
          레인 준비도 · 측정 스펙트럼 ({supportedCount}/{totalLanes} 활성)
        </span>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-flex h-4 items-end gap-0.5">
            {[5, 11, 14, 8, 12].map((h, idx) => (
              <span
                key={idx}
                style={{
                  width: "3px",
                  height: `${speaking ? h : Math.max(4, Math.round(h * 0.55))}px`,
                  borderRadius: "999px",
                  background: speaking
                    ? (errorCount > 0 ? "var(--color-warn, oklch(0.75 0.15 76))" : "var(--color-good, oklch(0.68 0.15 152))")
                    : "currentColor",
                  opacity: speaking ? 1 : 0.4,
                }}
              />
            ))}
          </span>
          <button
            type="button"
            data-testid="brush-lab-audio-brief-btn"
            aria-pressed={speaking}
            onClick={handleBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
          >
            {speaking ? "브리핑 정지" : "랩 상태 브리핑"}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 8"
        aria-hidden="true"
        className="mt-2 h-2 w-full overflow-hidden rounded-full"
      >
        {totalSegs === 0 ? (
          <rect x={0} y={0} width={360} height={8} fill="currentColor" fillOpacity={0.18} />
        ) : (
          segments.map((seg) => {
            if (seg.count <= 0) return null;
            const width = (seg.count / denom) * 360;
            const x = cursorX;
            cursorX += width;
            return <rect key={seg.id} x={x} y={0} width={Math.max(4, width)} height={8} fill={seg.fill} />;
          })
        )}
      </svg>

      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs opacity-85">
        {segments.map((seg) => (
          <span key={seg.id}>
            {seg.label} <strong>{seg.count}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
