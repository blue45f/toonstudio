import { Volume2, Workflow } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import { cancelSpeechSynthesis, claimTelemetrySpeech, releaseTelemetrySpeech, type TelemetrySpeechSession } from "@/shared/lib/telemetry-speech-session";

import type {
  IntegrationRecipeDraft,
  IntegrationRecipeValidation,
} from "./integration-platform-types";

export interface AutomationRecipeVisualHudProps {
  readonly recipes: readonly IntegrationRecipeDraft[];
  readonly validations: Readonly<Record<string, IntegrationRecipeValidation>>;
  readonly className?: string;
  readonly active?: boolean;
}

function playAutomationDiagnosticTone(hasErrors: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasErrors ? [392.0, 329.63] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = hasErrors ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.07 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function AutomationRecipeVisualHud({
  recipes,
  validations,
  className,
  active = true,
}: AutomationRecipeVisualHudProps) {
  const lang = useI18n((state) => state.lang);
  const ko = lang.toLowerCase().startsWith("ko");
  const [speaking, setSpeaking] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);
  const speechRef = useRef<TelemetrySpeechSession | null>(null);

  const stopBrief = useCallback((updateDisplay = true) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const session = speechRef.current;
    speechRef.current = null;
    if (releaseTelemetrySpeech(session)) cancelSpeechSynthesis();
    if (updateDisplay) setSpeaking(false);
  }, []);

  useEffect(() => () => stopBrief(false), [stopBrief]);

  useEffect(() => {
    if (!active) stopBrief();
  }, [active, stopBrief]);

  const counts = useMemo(() => {
    let executable = 0;
    let enabledPending = 0;
    let needsSetupOrOff = 0;
    let hasError = false;

    for (const recipe of recipes) {
      const v = validations[recipe.id];
      if (v && !v.valid) hasError = true;

      if (v?.executable) {
        executable += 1;
      } else if (recipe.enabled && (!v || v.valid)) {
        enabledPending += 1;
      } else {
        needsSetupOrOff += 1;
      }
    }

    return {
      total: Math.max(1, recipes.length),
      executable,
      enabledPending,
      needsSetupOrOff,
      hasError,
    };
  }, [recipes, validations]);

  const segments = [
    {
      id: "executable",
      label: ko ? "즉시 실행" : "Executable",
      count: counts.executable,
      fill: "var(--color-good)",
      dot: "bg-good",
    },
    {
      id: "enabled",
      label: ko ? "사용 중·대기" : "Enabled",
      count: counts.enabledPending,
      fill: "var(--color-accent)",
      dot: "bg-accent",
    },
    {
      id: "disabled",
      label: ko ? "꺼짐·점검 필요" : "Off / Setup",
      count: counts.needsSetupOrOff,
      fill: "var(--color-fg-3)",
      dot: "bg-fg-3",
    },
  ] as const;

  const handleAudioBrief = () => {
    if (!active) return;
    if (speaking) {
      stopBrief();
      return;
    }

    playAutomationDiagnosticTone(counts.hasError);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `자동화 레시피 총 ${recipes.length}개 중 즉시 실행 가능 ${counts.executable}개, 사용 중 ${counts.enabledPending}개, 꺼짐 또는 점검 필요 ${counts.needsSetupOrOff}개입니다.`
      : `${recipes.length} automation recipes: ${counts.executable} executable, ${counts.enabledPending} enabled, ${counts.needsSetupOrOff} off or needing setup.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = ko ? "ko-KR" : "en-US";
        utter.rate = 1.04;
        const session = claimTelemetrySpeech(() => stopBrief());
        speechRef.current = session;
        const finish = () => {
          // 이전 음성의 늦은 종료·오류 콜백은 새 브리핑 상태를 바꾸지 않는다.
          if (speechRef.current !== session) return;
          speechRef.current = null;
          releaseTelemetrySpeech(session);
          setSpeaking(false);
        };
        utter.onend = finish;
        utter.onerror = finish;
        window.speechSynthesis.speak(utter);
        // 실제 음성은 길이에 상관없이 종료 사건 또는 직접 중지할 때까지 유지한다.
        return;
      } catch {
        releaseTelemetrySpeech(speechRef.current);
        speechRef.current = null;
        // 음성을 사용할 수 없을 때만 아래 짧은 시각 피드백을 사용한다.
      }
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setSpeaking(false);
    }, 1200);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="automation-recipe-visual-hud"
      aria-label={ko ? "자동화 레시피 준비도 시각화" : "Automation recipe readiness visual"}
      className={cn("mb-5 rounded-2xl border border-line bg-card/85 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Workflow size={14} className="text-accent" aria-hidden="true" />
          {ko
            ? `레시피 파이프라인 ${recipes.length}개`
            : `${recipes.length} recipe pipelines`}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={6}
            bpm={116}
          />
          <button
            type="button"
            data-testid="automation-recipe-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "파이프라인 브리핑" : "Pipeline brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const width = (seg.count / counts.total) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={12}
              fill={seg.fill}
            />
          );
        })}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <li key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
