import { Download, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useI18n } from "@/shared/lib/i18n";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const TOOLCHAIN_CRAFT_IDS = new Set([
  "craft-cmyk-print-bleed",
  "craft-local-ai-workbench",
  "craft-mcp-automation-loom",
]);

const TOOLCHAIN_CRAFT_ARTWORKS = GEMINI_ULTRA_STUDIO_CRAFT_8.filter((art) =>
  TOOLCHAIN_CRAFT_IDS.has(art.id),
);

const TOOLCHAIN_AUDIO_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-mcp-print-guide",
);

/**
 * `/studio/toolchain` 상단 시각 우선 히어로와 클릭 마운트 오디오 브리핑 스트립.
 * 초기 렌더에서는 `<audio>`를 마운트하지 않고 사용자 버튼 클릭 후에만 연다.
 */
export function ToolchainVisualHeroStrip() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const presetTitle = TOOLCHAIN_AUDIO_PRESET
    ? ko
      ? TOOLCHAIN_AUDIO_PRESET.audioLabelKo
      : TOOLCHAIN_AUDIO_PRESET.audioLabelEn
    : t("MCP·단행본 PDF 오디오 브리핑", "MCP & Print PDF Audio Briefing");

  return (
    <AtelierPageVisualHero
      testId="toolchain-visual-hero-strip"
      imageSrc="/brand/atelier-page-heroes/hero-studio-toolchain.webp"
      imageAlt={t(
        "로컬 격리 실행기와 단행본 인쇄 검수대를 연결한 스튜디오 제작 툴체인 원화",
        "Studio production toolchain illustration connecting an isolated local runner and print proofing desk",
      )}
      eyebrow={t("제작 툴체인 · 로컬 격리", "Production Toolchain · Isolated Runner")}
      title={t(
        "원본 원고는 지킨 채 외부 제작 엔진을 한 흐름으로",
        "Run external engines while keeping manuscripts read-only",
      )}
      subtitle={t(
        "3D 렌더 큐, 시드 재현 영수증, 단행본 인쇄 검수까지 로컬 실행기로 안전하게 이어 줘요.",
        "Connect 3D render queues, deterministic seed receipts, and print preflight through an isolated local runner.",
      )}
      chips={[
        { label: t("원본 보호", "Originals"), value: t("읽기 전용", "Read-only") },
        { label: t("재현 영수증", "Receipts"), value: "SHA-256 · BOM" },
        { label: t("인쇄 기준", "Print Spec"), value: "300 DPI · K100" },
      ]}
      actions={
        TOOLCHAIN_AUDIO_PRESET ? (
          <div className="flex w-full flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="toolchain-audio-briefing-toggle"
              aria-pressed={audioOpen}
              onClick={() => setAudioOpen((prev) => !prev)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING} ${
                audioOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line-strong bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
              }`}
            >
              {audioOpen ? (
                <X size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <Play size={14} aria-hidden="true" className="shrink-0" />
              )}
              <span>
                {audioOpen
                  ? t("오디오 브리핑 닫기", "Close audio briefing")
                  : t("제작·인쇄 오디오 브리핑 듣기 (2:00)", "Listen to production & print briefing (2:00)")}
              </span>
            </button>

            <a
              href={TOOLCHAIN_AUDIO_PRESET.audioSrc}
              download="guide-mcp-print-preflight.mp3"
              aria-label={`${presetTitle} ${t("MP3 다운로드", "Download MP3")}`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-accent hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
            >
              <Download size={14} aria-hidden="true" className="shrink-0" />
              <span>MP3</span>
            </a>

            {audioOpen ? (
              <div
                data-testid="toolchain-audio-briefing-player"
                className="basis-full rounded-xl border border-accent bg-panel p-2.5"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                    <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                    <span className="truncate">{presetTitle}</span>
                  </span>
                  <span className="shrink-0 font-mono text-fg-3 tabular-nums">
                    {TOOLCHAIN_AUDIO_PRESET.loudnessLufs} LUFS
                  </span>
                </div>
                <audio
                  controls
                  preload="none"
                  src={TOOLCHAIN_AUDIO_PRESET.audioSrc}
                  aria-label={presetTitle}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={
                      TOOLCHAIN_AUDIO_PRESET.captionsSrc ??
                      "/audio/notebooklm-guides/guide-mcp-print-preflight.vtt"
                    }
                    srcLang="ko"
                    label={t("한국어 자막", "Korean captions")}
                    default
                  />
                </audio>
              </div>
            ) : null}
          </div>
        ) : null
      }
      disclosureLabel={t(
        "제작 툴체인 시각 레퍼런스 보기 (MCP · 인쇄 · 로컬 AI)",
        "View toolchain visual references (MCP, print & local AI)",
      )}
      disclosureCount={TOOLCHAIN_CRAFT_ARTWORKS.length}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {TOOLCHAIN_CRAFT_ARTWORKS.map((art) => {
          const title = ko ? art.titleKo : art.titleEn;
          const tag = ko ? art.tagKo : art.tagEn;
          const caption = ko ? art.captionKo : art.captionEn;
          return (
            <figure
              key={art.id}
              className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card"
            >
              <img
                src={art.src}
                alt={title}
                width={art.width}
                height={art.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
              <figcaption className="flex flex-1 flex-col gap-1 p-2.5 [word-break:keep-all]">
                <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {tag}
                </span>
                <strong className="text-xs font-semibold text-fg">{title}</strong>
                <span className="text-xs leading-relaxed text-fg-2">{caption}</span>
              </figcaption>
            </figure>
          );
        })}
      </div>
    </AtelierPageVisualHero>
  );
}
