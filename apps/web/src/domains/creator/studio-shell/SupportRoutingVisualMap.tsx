import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type SupportVisualCategoryId =
  | "story"
  | "production"
  | "staffing"
  | "rights"
  | "localization"
  | "environment";

export interface SupportRoutingVisualMapProps {
  readonly activeCategory: SupportVisualCategoryId;
  readonly onSelectCategory: (category: SupportVisualCategoryId) => void;
  readonly onSpeakOverview: () => void;
}

function playSupportNodeChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [440.0, 554.37, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.06 + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 460);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function SupportRoutingVisualMap({
  activeCategory,
  onSelectCategory,
  onSpeakOverview,
}: SupportRoutingVisualMapProps) {
  const bt = useBilingual("SupportRoutingVisualMap");
  const [speaking, setSpeaking] = useState(false);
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

  const nodes: readonly {
    readonly id: SupportVisualCategoryId;
    readonly label: string;
  }[] = [
    { id: "story", label: bt("1 · 기획", "1 · Story") },
    { id: "production", label: bt("2 · 제작", "2 · Prod") },
    { id: "staffing", label: bt("3 · 인력", "3 · Crew") },
    { id: "rights", label: bt("4 · 판권", "4 · Rights") },
    { id: "localization", label: bt("5 · 현지화", "5 · Global") },
    { id: "environment", label: bt("6 · 환경", "6 · Setup") },
  ];

  const handleToggleGuide = () => {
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
    playSupportNodeChime();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);
    onSpeakOverview();
    timerRef.current = window.setTimeout(() => {
      setSpeaking(false);
      timerRef.current = null;
    }, 4500);
  };

  return (
    <div
      data-testid="support-routing-visual-map"
      className="mt-4 rounded-2xl border border-line bg-panel/65 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg">
          {bt("6단계 창작 지원 라우팅 맵 (클릭 시 브리프 자동 연결)", "6-stage creator support routing map")}
        </span>
        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            bpm={108}
            bars={6}
            mode="speech"
            size="compact"
          />
          <button
            type="button"
            data-testid="support-visual-voice-btn"
            aria-pressed={speaking}
            onClick={handleToggleGuide}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking
              ? bt("안내 정지", "Stop guide")
              : bt("지원 경로 음성 브리핑", "Support audio guide")}
          </button>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
        {nodes.map((node) => {
          const isCurrent = node.id === activeCategory;
          return (
            <button
              key={node.id}
              type="button"
              aria-pressed={isCurrent}
              onClick={() => {
                playSupportNodeChime();
                setPulseKey((prev) => prev + 1);
                onSelectCategory(node.id);
              }}
              className={
                isCurrent
                  ? "flex min-h-11 items-center justify-center rounded-xl border border-accent bg-accent-soft px-2.5 py-1.5 text-xs font-bold text-fg transition-colors motion-reduce:transition-none"
                  : "flex min-h-11 items-center justify-center rounded-xl border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-fg motion-reduce:transition-none"
              }
            >
              {node.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
