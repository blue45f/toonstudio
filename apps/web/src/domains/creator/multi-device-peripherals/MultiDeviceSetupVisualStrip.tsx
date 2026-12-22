import { Download, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useI18n } from "@/shared/lib/i18n";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const PEN_DISPLAY_ARTWORK = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (art) => art.id === "craft-multidevice-pen-display",
);

const INK_FOCUS_AUDIO_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-ink-lineart-focus",
);

function buildInstrumentalCaptionDataUri(label: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:05.000\n${label}\n`)}`;
}

/**
 * `/devices` 상단 멀티디바이스 셋업 시각 히어로 스트립.
 * 라우터 컨텍스트 없이도 안전하게 동작하며, 순수 메모리 상태와 OKLCH 시맨틱 토큰만 사용한다.
 */
export function MultiDeviceSetupVisualStrip() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const audioTitle = INK_FOCUS_AUDIO_PRESET
    ? ko
      ? INK_FOCUS_AUDIO_PRESET.audioLabelKo
      : INK_FOCUS_AUDIO_PRESET.audioLabelEn
    : t("선화 집중 로파이 라디오", "Ink Lineart Focus Lo-Fi Radio");

  return (
    <AtelierPageVisualHero
      testId="multi-device-setup-visual-strip"
      imageSrc="/brand/atelier-page-heroes/hero-multi-device.webp"
      imageAlt={t(
        "액정 태블릿, 보조 화면, 풋 페달과 다이얼을 한 책상에서 연결한 멀티디바이스 작업실 원화",
        "Multi-device desk illustration connecting a pen display, companion tablet, foot pedal, and dial",
      )}
      eyebrow={t("멀티디바이스 · 작업실 동기화", "Multi-Device · Atelier Sync")}
      title={t(
        "액정 태블릿부터 폰 팔레트·풋 페달까지 한 책상에서",
        "Coordinate pen displays, companion phones, and foot pedals",
      )}
      subtitle={t(
        "권한 팝업 없이 브라우저 호환성을 확인하고, 필압 곡선과 보조 입력을 작업 캔버스에 맞춰요.",
        "Check browser support without permission popups and align stylus pressure and companion inputs.",
      )}
      chips={[
        { label: t("연결 기기", "Companions"), value: t("5종", "5 types") },
        { label: t("입력 보정", "Calibration"), value: t("필압 · sRGB", "Pressure · sRGB") },
        { label: t("집중 음원", "Focus Audio"), value: "-14 LUFS" },
      ]}
      actions={
        INK_FOCUS_AUDIO_PRESET ? (
          <div className="flex w-full flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="multi-device-audio-toggle"
              aria-pressed={audioOpen}
              onClick={() => setAudioOpen((prev) => !prev)}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING} ${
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
                  ? t("집중 음원 닫기", "Close focus audio")
                  : t("선화 작업 집중 음원 듣기", "Listen to inking focus audio")}
              </span>
            </button>

            <a
              href={INK_FOCUS_AUDIO_PRESET.audioSrc}
              download="ink-lineart-lofi.mp3"
              aria-label={`${audioTitle} ${t("MP3 다운로드", "Download MP3")}`}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-[background-color,border-color,color] duration-150 hover:border-accent hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
            >
              <Download size={14} aria-hidden="true" className="shrink-0" />
              <span>MP3</span>
            </a>

            {audioOpen ? (
              <div
                data-testid="multi-device-audio-player"
                className="basis-full rounded-xl border border-accent bg-panel p-2.5"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                    <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                    <span className="truncate">{audioTitle}</span>
                  </span>
                  <span className="shrink-0 font-mono text-fg-3 tabular-nums">
                    {INK_FOCUS_AUDIO_PRESET.loudnessLufs} LUFS
                  </span>
                </div>
                <audio
                  controls
                  preload="none"
                  src={INK_FOCUS_AUDIO_PRESET.audioSrc}
                  aria-label={audioTitle}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={buildInstrumentalCaptionDataUri(
                      t("연주 전용 선화 집중 음원", "Instrumental inking focus audio"),
                    )}
                    srcLang={ko ? "ko" : "en"}
                    label={t("음원 안내 자막", "Audio description captions")}
                    default
                  />
                </audio>
              </div>
            ) : null}
          </div>
        ) : null
      }
      disclosureLabel={t(
        "액정 태블릿 · 보조 화면 셋업 원화 보기",
        "View pen display & companion tablet setup artwork",
      )}
      disclosureCount={PEN_DISPLAY_ARTWORK ? 1 : 0}
    >
      {PEN_DISPLAY_ARTWORK ? (
        <figure className="m-0 grid items-center gap-3 overflow-hidden rounded-xl border border-line bg-card p-2.5 sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <img
            src={PEN_DISPLAY_ARTWORK.src}
            alt={ko ? PEN_DISPLAY_ARTWORK.titleKo : PEN_DISPLAY_ARTWORK.titleEn}
            width={PEN_DISPLAY_ARTWORK.width}
            height={PEN_DISPLAY_ARTWORK.height}
            loading="lazy"
            decoding="async"
            className="aspect-video w-full rounded-lg object-cover"
          />
          <figcaption className="flex min-w-0 flex-col gap-1.5 [word-break:keep-all]">
            <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
              {ko ? PEN_DISPLAY_ARTWORK.tagKo : PEN_DISPLAY_ARTWORK.tagEn}
            </span>
            <strong className="text-sm font-semibold text-fg">
              {ko ? PEN_DISPLAY_ARTWORK.titleKo : PEN_DISPLAY_ARTWORK.titleEn}
            </strong>
            <span className="text-xs leading-relaxed text-fg-2">
              {ko ? PEN_DISPLAY_ARTWORK.captionKo : PEN_DISPLAY_ARTWORK.captionEn}
            </span>
          </figcaption>
        </figure>
      ) : null}
    </AtelierPageVisualHero>
  );
}
