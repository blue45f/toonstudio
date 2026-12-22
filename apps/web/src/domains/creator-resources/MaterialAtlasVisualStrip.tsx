import { ChevronDown, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { useI18n } from "@/shared/lib/i18n";

export interface MaterialAtlasVisualStripProps {
  readonly assetCount?: number;
  readonly selectedCount?: number;
}

type AtlasAudioId = "market-fit-collab" | "background-3d-ambient";

const ATLAS_SWATCH_ART =
  GEMINI_ULTRA_STUDIO_CRAFT_8.find((item) => item.id === "craft-market-fit-atelier") ??
  GEMINI_ULTRA_STUDIO_CRAFT_8[0]!;

const ATLAS_MAQUETTE_ART =
  GEMINI_ULTRA_STUDIO_CRAFT_8.find((item) => item.id === "craft-lift3d-maquette") ??
  GEMINI_ULTRA_STUDIO_CRAFT_8[1]!;

const MARKET_COLLAB_PRESET =
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find((item) => item.id === "preset-market-collab-brief") ??
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6[0]!;

const AMBIENT_3D_PRESET =
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find((item) => item.id === "preset-spatial-parallax") ??
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6[1]!;

function buildAmbientCaptionDataUrl(title: string, badge: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:45.000\n${title} — ${badge}\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

const AUDIO_BTN_BASE =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

/**
 * 소재 도감 전용 Calm Atelier 시각 스트립.
 * MaterialAtlasPage의 외부 썸네일 옵트인 계약(초기 렌더 role="img" 0건, checkbox 1개 유지)을
 * 지키기 위해 장식 원화 이미지에는 alt="" aria-hidden="true"를 적용한다.
 */
export function MaterialAtlasVisualStrip({
  assetCount,
  selectedCount = 0,
}: MaterialAtlasVisualStripProps) {
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const pick = (k: string, e: string): string => (ko ? k : e);
  const [activeAudioId, setActiveAudioId] = useState<AtlasAudioId | null>(null);

  const audioOptions = [
    {
      id: "market-fit-collab" as const,
      src: MARKET_COLLAB_PRESET.audioSrc,
      captionsSrc: MARKET_COLLAB_PRESET.captionsSrc,
      buttonKo: "소재 핏·출처 오디오 브리핑",
      buttonEn: "Material fit & rights briefing",
      titleKo: MARKET_COLLAB_PRESET.audioLabelKo,
      titleEn: MARKET_COLLAB_PRESET.audioLabelEn,
      badgeKo: MARKET_COLLAB_PRESET.badgeKo,
      badgeEn: MARKET_COLLAB_PRESET.badgeEn,
    },
    {
      id: "background-3d-ambient" as const,
      src: AMBIENT_3D_PRESET.audioSrc,
      captionsSrc: undefined,
      buttonKo: "3D 배경 작업 앰비언스",
      buttonEn: "3D Backdrop Ambience",
      titleKo: AMBIENT_3D_PRESET.audioLabelKo,
      titleEn: AMBIENT_3D_PRESET.audioLabelEn,
      badgeKo: AMBIENT_3D_PRESET.badgeKo,
      badgeEn: AMBIENT_3D_PRESET.badgeEn,
    },
  ] as const;

  const activeAudio = audioOptions.find((item) => item.id === activeAudioId) ?? null;

  const chips = [
    {
      label: pick("선별 CC0", "Curated CC0"),
      value:
        typeof assetCount === "number"
          ? ko
            ? `${assetCount}종`
            : `${assetCount}`
          : pick("로컬 색인", "Local index"),
    },
    {
      label: pick("담은 보드", "Picked"),
      value: ko ? `${selectedCount}개` : `${selectedCount}`,
    },
    {
      label: pick("네트워크", "Network"),
      value: pick("기본 0요청", "Zero fetch"),
    },
  ];

  return (
    <section
      data-testid="material-atlas-visual-strip"
      aria-labelledby="material-atlas-visual-title"
      className="grid gap-4 rounded-2xl border border-line bg-card p-3 sm:p-4 [word-break:keep-all]"
    >
      <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-xl bg-panel outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
          <img
            src={ATLAS_SWATCH_ART.src}
            alt=""
            aria-hidden="true"
            width={ATLAS_SWATCH_ART.width}
            height={ATLAS_SWATCH_ART.height}
            loading="eager"
            decoding="async"
            className="aspect-video w-full object-cover"
          />
        </div>

        <div className="grid min-w-0 gap-3 px-1">
          <span className="inline-flex w-fit items-center rounded-full border border-line bg-panel px-2.5 py-0.5 text-[11px] font-semibold text-accent">
            {pick("CC0 질감 · 3D 소품 아틀리에", "CC0 Texture & 3D Prop Atelier")}
          </span>

          <div className="grid gap-1.5">
            <h2
              id="material-atlas-visual-title"
              className="m-0 text-xl font-bold tracking-tight text-fg [text-wrap:balance] sm:text-2xl"
            >
              {pick("장면 재질과 출처 명세를 한 보드에 정리해요", "Collect scene textures and CC0 provenance on one board")}
            </h2>
            <p className="m-0 text-sm leading-relaxed text-fg-2">
              {pick(
                "브라우저 로컬 색인에서 재질·소품·HDRI를 바로 골라 스튜디오 캔버스와 명세서로 넘겨요.",
                "Pick textures, 3D props, and HDRI lighting from the local catalog and export source specs.",
              )}
            </p>
          </div>

          <ul
            className="m-0 flex list-none flex-wrap gap-1.5 p-0"
            aria-label={pick("소재 도감 요약 수치", "Material atlas summary metrics")}
          >
            {chips.map((chip) => (
              <li
                key={chip.label}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg tabular-nums"
              >
                <span className="text-fg-2">{chip.label}</span>
                <strong className="font-semibold text-fg">{chip.value}</strong>
              </li>
            ))}
          </ul>

          <div
            role="group"
            aria-label={pick("소재 도감 오디오 안내 선택", "Choose material atlas audio guide")}
            className="flex flex-wrap items-center gap-2 pt-0.5"
          >
            {audioOptions.map((item) => {
              const pressed = activeAudioId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`material-atlas-audio-toggle-${item.id}`}
                  aria-pressed={pressed}
                  onClick={() => setActiveAudioId((prev) => (prev === item.id ? null : item.id))}
                  className={`${AUDIO_BTN_BASE} ${
                    pressed
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                  }`}
                >
                  {pressed ? (
                    <X size={14} aria-hidden="true" className="shrink-0" />
                  ) : (
                    <Play size={14} aria-hidden="true" className="shrink-0" />
                  )}
                  <Headphones size={14} aria-hidden="true" className="shrink-0" />
                  <span>
                    {pressed
                      ? pick("오디오 닫기", "Close audio")
                      : pick(item.buttonKo, item.buttonEn)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {activeAudio ? (
        <div
          data-testid="material-atlas-audio-slot"
          className="grid gap-2 rounded-xl border border-accent/40 bg-panel p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-fg">
              {pick(activeAudio.titleKo, activeAudio.titleEn)}
            </span>
            <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-accent tabular-nums">
              {pick(activeAudio.badgeKo, activeAudio.badgeEn)}
            </span>
          </div>
          <audio
            key={activeAudio.id}
            data-testid={`material-atlas-audio-player-${activeAudio.id}`}
            controls
            preload="none"
            src={activeAudio.src}
            aria-label={pick(activeAudio.titleKo, activeAudio.titleEn)}
            className="w-full"
          >
            <track
              kind="captions"
              src={
                activeAudio.captionsSrc ??
                buildAmbientCaptionDataUrl(
                  pick(activeAudio.titleKo, activeAudio.titleEn),
                  pick(activeAudio.badgeKo, activeAudio.badgeEn),
                )
              }
              srcLang={activeAudio.captionsSrc ? "ko" : ko ? "ko" : "en"}
              label={pick("소재 도감 오디오 자막", "Material atlas audio captions")}
              default
            />
          </audio>
        </div>
      ) : null}

      <details className="group rounded-xl border border-line bg-panel/70 px-3 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-2">
            <span>
              {pick("배경 투시·질감 매핑 활용 가이드 보기", "View backdrop perspective & texture mapping guide")}
            </span>
            <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
              2
            </span>
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="grid items-center gap-3 border-t border-line/70 py-3 text-xs leading-relaxed text-fg-2 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-lg border border-line bg-card">
            <img
              src={ATLAS_MAQUETTE_ART.src}
              alt=""
              aria-hidden="true"
              width={ATLAS_MAQUETTE_ART.width}
              height={ATLAS_MAQUETTE_ART.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full object-cover"
            />
          </div>
          <div className="grid gap-1.5">
            <p className="m-0 font-semibold text-fg">
              {pick(ATLAS_MAQUETTE_ART.titleKo, ATLAS_MAQUETTE_ART.titleEn)}
              <span className="ml-2 font-mono text-[11px] text-accent">
                {pick(ATLAS_MAQUETTE_ART.tagKo, ATLAS_MAQUETTE_ART.tagEn)}
              </span>
            </p>
            <p className="m-0">{pick(ATLAS_MAQUETTE_ART.captionKo, ATLAS_MAQUETTE_ART.captionEn)}</p>
            <p className="m-0">
              {pick(
                "제공처 미리보기 썸네일은 아래 체크박스를 켠 경우에만 불러오며, 기본 상태에서는 외부 요청을 보내지 않아요.",
                "Provider thumbnail previews stay off by default and load only when you opt in below.",
              )}
            </p>
          </div>
        </div>
      </details>
    </section>
  );
}
