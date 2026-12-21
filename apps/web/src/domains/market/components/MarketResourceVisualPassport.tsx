import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { MarketDeviceInstallSnapshot } from "../hooks/use-market-device-install";

export interface MarketResourceVisualPassportProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly installState: MarketDeviceInstallSnapshot["state"];
  readonly kindLabel: string;
  readonly licenseLabel: string;
}

function playKindAcousticSignature(kind: CreatorMarketplaceResourceRecord["kind"]): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const chord =
      kind === "brush"
        ? [392.0, 587.33]
        : kind.startsWith("3d")
          ? [293.66, 440.0, 587.33]
          : kind === "palette" || kind === "filter"
            ? [523.25, 659.25, 783.99]
            : [440.0, 554.37];
    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === "brush" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.19);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function MarketResourceVisualPassport({
  record,
  installState,
  kindLabel,
  licenseLabel,
}: MarketResourceVisualPassportProps) {
  const bt = useBilingual("MarketResourceVisualPassport");
  const lang = useI18n((s) => s.lang);
  const [auditioning, setAuditioning] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const commercialReady = !record.license.toLowerCase().includes("nc");
  const aiClean = !record.containsAi;
  const enginesLabel = record.compatibility.engines.join(" · ").toUpperCase() || "STUDIO";
  const installed = installState === "installed-current";
  const updateAvailable = installState === "update-available";

  const pillars: readonly {
    readonly id: string;
    readonly title: string;
    readonly value: string;
    readonly ok: boolean;
  }[] = [
    {
      id: "rights",
      title: bt("사용권", "License"),
      value: commercialReady ? bt("상업 연재 호환", "Commercial OK") : licenseLabel,
      ok: commercialReady,
    },
    {
      id: "ai",
      title: bt("창작 출처", "AI Status"),
      value: aiClean ? bt("AI 미포함", "No AI") : bt("AI 포함 표기", "Contains AI"),
      ok: aiClean,
    },
    {
      id: "engine",
      title: bt("실행 엔진", "Engine"),
      value: enginesLabel,
      ok: true,
    },
    {
      id: "device",
      title: bt("기기 상태", "On Device"),
      value: installed
        ? `v${record.resourceVersion}`
        : updateAvailable
          ? bt("판올림 가능", "Update ready")
          : bt(`${record.entries.length}개 항목`, `${record.entries.length} items`),
      ok: installed,
    },
  ];

  const handleAudition = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (auditioning) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setAuditioning(false);
      return;
    }

    playKindAcousticSignature(record.kind);
    setPulseKey((prev) => prev + 1);

    const speechText = lang.startsWith("en")
      ? `${record.name}. ${kindLabel}, version ${record.resourceVersion}. ${aiClean ? "No AI content." : "Contains AI."} Compatible with ${enginesLabel}.`
      : `${record.name}. ${kindLabel}, 버전 ${record.resourceVersion}. ${aiClean ? "AI 미포함." : "AI 포함 표기."} ${enginesLabel} 호환.`;

    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(speechText);
        utterance.lang = lang.startsWith("en") ? "en-US" : "ko-KR";
        utterance.rate = 1.05;
        utterance.onend = () => setAuditioning(false);
        utterance.onerror = () => setAuditioning(false);
        setAuditioning(true);
        window.speechSynthesis.speak(utterance);
        timerRef.current = window.setTimeout(() => setAuditioning(false), 6000);
        return;
      } catch {
        // 폴백
      }
    }

    setAuditioning(true);
    timerRef.current = window.setTimeout(() => setAuditioning(false), 550);
  };

  return (
    <section
      data-testid="market-resource-visual-passport"
      aria-label={bt("소재 핵심 스펙 시각 요약", "Visual resource passport")}
      className="mt-4 rounded-xl border border-line bg-panel/65 p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <span className="text-xs font-bold text-fg">
          {bt("4축 호환·권리 패스포트", "4-axis rights & engine passport")}
        </span>
        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={auditioning}
            pulseKey={pulseKey}
            bpm={116}
            bars={7}
            mode="sfx"
            size="compact"
          />
          <button
            type="button"
            data-testid="market-passport-audition-btn"
            aria-pressed={auditioning}
            onClick={handleAudition}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {auditioning ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {auditioning
              ? bt("요약 정지", "Stop brief")
              : bt("스펙 음성·음향 요약", "Audio spec brief")}
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {pillars.map((pillar) => (
          <div
            key={pillar.id}
            className="flex items-center gap-2.5 rounded-lg border border-line bg-card px-3 py-2"
          >
            <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r="9.5"
                fill={pillar.ok ? "var(--color-accent-soft)" : "var(--color-panel)"}
                stroke={pillar.ok ? "var(--color-good)" : "var(--color-warn)"}
                strokeWidth="2"
              />
              {pillar.ok ? (
                <path
                  d="M8 12.4 L10.8 15 L16.2 9.5"
                  fill="none"
                  stroke="var(--color-good)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <circle cx="12" cy="12" r="2.5" fill="var(--color-warn)" />
              )}
            </svg>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-fg-3">{pillar.title}</p>
              <p className={cn("truncate text-xs font-bold", pillar.ok ? "text-fg" : "text-fg-2")}>
                {pillar.value}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
