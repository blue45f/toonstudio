import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type SupportVisualCategoryId =
  | "story"
  | "production"
  | "staffing"
  | "rights"
  | "localization"
  | "environment";

export interface SupportRoutingVisualMapProps {
  /** 고른 갈래의 판이 열려 있을 때만 넘긴다. */
  readonly activeCategory: SupportVisualCategoryId | null;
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
    readonly scene: SceneId;
  }[] = [
    { id: "story", label: bt("이야기", "Story"), scene: "story" },
    { id: "production", label: bt("제작", "Making"), scene: "desk" },
    { id: "staffing", label: bt("도와줄 사람", "Helpers"), scene: "assist" },
    { id: "rights", label: bt("판권", "Rights"), scene: "pact" },
    { id: "localization", label: bt("번역", "Translation"), scene: "letters" },
    { id: "environment", label: bt("기기", "Device"), scene: "devices" },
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
    <div data-testid="support-routing-visual-map" className="mt-5">
      <PageExtra>
        <div className="flex items-center gap-2">
          <AudioSpectrumMeter active={speaking} pulseKey={pulseKey} bpm={108} bars={6} mode="speech" size="compact" />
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
              : bt("음성으로 듣기", "Listen to the guide")}
          </button>
        </div>
      </PageExtra>
      <PictureGrid label={bt("무엇을 도와드릴까요", "What do you need help with")} min="9rem">
        {nodes.map((node) => (
          <PictureTile
            key={node.id}
            label={node.label}
            scene={node.scene}
            {...(node.id === activeCategory ? { selected: true } : {})}
            onSelect={() => {
              playSupportNodeChime();
              setPulseKey((prev) => prev + 1);
              onSelectCategory(node.id);
            }}
          />
        ))}
      </PictureGrid>
    </div>
  );
}
