import { Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useI18n } from "@/shared/lib/i18n";

export interface TraceDirectionVisualStripProps {
  readonly variant: "trace" | "direction";
  readonly completedCount?: number;
  readonly totalLessons?: number;
}

type LearnAudioId = "ink-lineart-lofi" | "storyboard-rain-piano";

const INK_FOCUS_PRESET =
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find((item) => item.id === "preset-ink-lineart-focus") ??
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6[0]!;

const STORY_PACING_PRESET =
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find((item) => item.id === "preset-story-pacing-cue") ??
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6[0]!;

const PEN_DISPLAY_ART =
  GEMINI_ULTRA_STUDIO_CRAFT_8.find((item) => item.id === "craft-multidevice-pen-display") ??
  GEMINI_ULTRA_STUDIO_CRAFT_8[0]!;

const SPATIAL_SCROLL_ART =
  GEMINI_ULTRA_STUDIO_CRAFT_8.find((item) => item.id === "craft-spatial-depth-scroll") ??
  GEMINI_ULTRA_STUDIO_CRAFT_8[0]!;

function buildFocusCaptionsDataUrl(title: string, note: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:45.000\n${title} — ${note}\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

const AUDIO_BTN_BASE =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

export function TraceDirectionVisualStrip({
  variant,
  completedCount,
  totalLessons,
}: TraceDirectionVisualStripProps) {
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const pick = (k: string, e: string): string => (ko ? k : e);
  const [activeAudioId, setActiveAudioId] = useState<LearnAudioId | null>(null);

  const isDirection = variant === "direction";
  const craftArt = isDirection ? SPATIAL_SCROLL_ART : PEN_DISPLAY_ART;

  const audioOptions = isDirection
    ? ([
        {
          id: "ink-lineart-lofi" as const,
          src: INK_FOCUS_PRESET.audioSrc,
          buttonKo: "선화 집중 로파이",
          buttonEn: "Ink Lo-Fi Focus",
          titleKo: INK_FOCUS_PRESET.audioLabelKo,
          titleEn: INK_FOCUS_PRESET.audioLabelEn,
          badgeKo: INK_FOCUS_PRESET.badgeKo,
          badgeEn: INK_FOCUS_PRESET.badgeEn,
        },
        {
          id: "storyboard-rain-piano" as const,
          src: STORY_PACING_PRESET.audioSrc,
          buttonKo: "콘티 피아노 앰비언스",
          buttonEn: "Storyboard Rain Piano",
          titleKo: STORY_PACING_PRESET.audioLabelKo,
          titleEn: STORY_PACING_PRESET.audioLabelEn,
          badgeKo: STORY_PACING_PRESET.badgeKo,
          badgeEn: STORY_PACING_PRESET.badgeEn,
        },
      ] as const)
    : ([
        {
          id: "ink-lineart-lofi" as const,
          src: INK_FOCUS_PRESET.audioSrc,
          buttonKo: "선화·트레이싱 집중 로파이 듣기",
          buttonEn: "Listen: Ink & Tracing Lo-Fi",
          titleKo: INK_FOCUS_PRESET.audioLabelKo,
          titleEn: INK_FOCUS_PRESET.audioLabelEn,
          badgeKo: INK_FOCUS_PRESET.badgeKo,
          badgeEn: INK_FOCUS_PRESET.badgeEn,
        },
      ] as const);

  const activeAudio = audioOptions.find((item) => item.id === activeAudioId) ?? null;

  const chips = isDirection
    ? [
        {
          label: pick("학습 현황", "Progress"),
          value:
            typeof completedCount === "number" && typeof totalLessons === "number"
              ? `${completedCount}/${totalLessons}`
              : pick("14개 장면", "14 scenes"),
        },
        {
          label: pick("핵심 주제", "Tracks"),
          value: pick("카메라·컷·감정", "Camera · Panels · Mood"),
        },
        {
          label: pick("집중 사운드", "Focus audio"),
          value: "-14 LUFS",
        },
      ]
    : [
        {
          label: pick("가이드 격리", "Guide layer"),
          value: pick("내보내기 제외", "Excluded on export"),
        },
        {
          label: pick("집중 연습", "Focus drills"),
          value: pick("동세·형태·투시", "Gesture · Form · Persp"),
        },
        {
          label: pick("집중 사운드", "Focus audio"),
          value: "-14 LUFS",
        },
      ];

  return (
    <div
      data-testid={isDirection ? "direction-learning-visual-strip" : "trace-practice-visual-strip"}
      className="my-5 grid gap-3 [word-break:keep-all]"
    >
      <AtelierPageVisualHero
        testId={isDirection ? "hero-learn-direction" : "hero-learn-trace"}
        imageSrc="/brand/atelier-page-heroes/trace-direction-vellum-atelier-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/messages.webp"
        imageAlt={
          isDirection
            ? pick(
                "웹툰 컷 연출과 카메라 샷, 스크롤 호흡을 비교하는 학습 데스크 일러스트",
                "Illustration of a comic directing desk comparing camera framing and vertical pacing",
              )
            : pick(
                "잠긴 참고 가이드 위에서 선화 필압과 형태를 연습하는 드로잉 데스크 일러스트",
                "Illustration of a drawing desk practicing lineart strokes over a locked reference sheet",
              )
        }
        eyebrow={
          isDirection
            ? pick("컷 연출 · 시선 흐름", "Panel Direction & Pacing")
            : pick("선화 · 트레이싱 아틀리에", "Lineart & Tracing Atelier")
        }
        title={
          isDirection
            ? pick("샷 크기와 여백 변화가 만드는 장면 호흡을 비교해요", "See how shot scale and gutters shape pacing")
            : pick("가이드는 참고용으로, 선 감각은 손에 익혀요", "Keep guides separate while building line control")
        }
        subtitle={
          isDirection
            ? pick(
                "카메라 각도, 180도 대화 축, 세로 스크롤 반전을 14개 인터랙티브 장면으로 익혀요.",
                "Practice framing, the 180-degree axis, and vertical scroll reveals across 14 live scenes.",
              )
            : pick(
                "잠긴 참고판 위에서 불투명도와 흑백·반전을 조절하며 내 원고 레이어에 직접 그려요.",
                "Adjust opacity, grayscale, and flip controls over a locked sheet while drawing on your canvas.",
              )
        }
        chips={chips}
        actions={
          <div
            role="group"
            aria-label={pick("연습 집중 사운드 선택", "Choose practice focus sound")}
            className="flex flex-wrap items-center gap-2"
          >
            {audioOptions.map((item) => {
              const pressed = activeAudioId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`trace-direction-audio-toggle-${item.id}`}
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
                      ? pick("사운드 닫기", "Close audio")
                      : pick(item.buttonKo, item.buttonEn)}
                  </span>
                </button>
              );
            })}
          </div>
        }
        disclosureLabel={
          isDirection
            ? pick("3단 시차 깊이·연출 관찰 포인트 보기", "View 3-plane depth & staging notes")
            : pick("펜 디스플레이 셋업·선 연습 체크포인트 보기", "View pen display setup & stroke notes")
        }
        disclosureCount={3}
      >
        <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-lg border border-line bg-card">
            <img
              src={craftArt.src}
              alt={pick(craftArt.titleKo, craftArt.titleEn)}
              width={craftArt.width}
              height={craftArt.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full object-cover"
            />
          </div>
          <div className="grid gap-1.5">
            <p className="m-0 font-semibold text-fg">
              {pick(craftArt.titleKo, craftArt.titleEn)}
              <span className="ml-2 font-mono text-[11px] text-accent">
                {pick(craftArt.tagKo, craftArt.tagEn)}
              </span>
            </p>
            <p className="m-0">{pick(craftArt.captionKo, craftArt.captionEn)}</p>
            <p className="m-0">
              {isDirection
                ? pick(
                    "장면 하나를 직접 조작한 뒤 내 콘티에 같은 시선 유도 규칙을 적용해 보세요.",
                    "Experiment with one live panel, then carry the same eye-flow cue into your storyboard.",
                  )
                : pick(
                    "연습 중간마다 참고판을 숨겨 내 선만으로도 동세와 실루엣이 읽히는지 점검해요.",
                    "Hide the reference sheet periodically to verify that your strokes read clearly on their own.",
                  )}
            </p>
          </div>
        </div>
        <JewelStudioMediaDock heroId="trace-direction-vellum-atelier" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {activeAudio ? (
          <div
            data-testid="trace-direction-audio-slot"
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
              data-testid={`trace-direction-audio-player-${activeAudio.id}`}
              controls
              preload="none"
              src={activeAudio.src}
              aria-label={pick(activeAudio.titleKo, activeAudio.titleEn)}
              className="w-full"
            >
              <track
                kind="captions"
                src={buildFocusCaptionsDataUrl(
                  pick(activeAudio.titleKo, activeAudio.titleEn),
                  pick(activeAudio.badgeKo, activeAudio.badgeEn),
                )}
                srcLang={ko ? "ko" : "en"}
                label={pick("집중 사운드 안내 자막", "Focus audio cue captions")}
                default
              />
            </audio>
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
