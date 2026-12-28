import { Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import { COLLAB_MEDIA_HAIRLINE_FRAME } from "./collaboration-ui";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useI18n } from "@/shared/lib/i18n";

export interface CollaborationVisualHeroStripProps {
  readonly variant?: "board" | "recruiting" | "plaza";
  readonly activeFilterCount?: number;
}

type CollabAudioId = "market-fit-collab" | "crdt-collab";

const MARKET_COLLAB_PRESET =
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find((item) => item.id === "preset-market-collab-brief") ??
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6[0]!;

const COLLAB_CRAFT_ART =
  GEMINI_ULTRA_STUDIO_CRAFT_8.find((item) => item.id === "craft-market-fit-atelier") ??
  GEMINI_ULTRA_STUDIO_CRAFT_8[0]!;

const COLLAB_AUDIO_GUIDES: readonly {
  readonly id: CollabAudioId;
  readonly src: string;
  readonly captionsSrc: string;
  readonly buttonKo: string;
  readonly buttonEn: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
}[] = [
  {
    id: "market-fit-collab",
    src: MARKET_COLLAB_PRESET.audioSrc,
    captionsSrc:
      MARKET_COLLAB_PRESET.captionsSrc ?? "/audio/notebooklm-guides/guide-market-fit-collab.vtt",
    buttonKo: "팀 분업·소재 브리핑",
    buttonEn: "Team & fit briefing",
    titleKo: MARKET_COLLAB_PRESET.audioLabelKo,
    titleEn: MARKET_COLLAB_PRESET.audioLabelEn,
    badgeKo: MARKET_COLLAB_PRESET.badgeKo,
    badgeEn: MARKET_COLLAB_PRESET.badgeEn,
  },
  {
    id: "crdt-collab",
    src: "/audio/notebooklm-guides/guide-crdt-collab.mp3",
    captionsSrc: "/audio/notebooklm-guides/guide-crdt-collab.vtt",
    buttonKo: "CRDT 실시간 분업 브리핑",
    buttonEn: "CRDT team collab briefing",
    titleKo: "충돌 없는 Yjs CRDT 웹툰 팀 실시간 분업",
    titleEn: "Real-Time CRDT Webtoon Team Collaboration",
    badgeKo: "CRDT · -16 LUFS",
    badgeEn: "CRDT · -16 LUFS",
  },
];

const AUDIO_BTN_BASE =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

export function CollaborationVisualHeroStrip({
  variant = "board",
  activeFilterCount,
}: CollaborationVisualHeroStripProps) {
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const pick = (k: string, e: string): string => (ko ? k : e);
  const [activeAudioId, setActiveAudioId] = useState<CollabAudioId | null>(null);

  const isRecruiting = variant === "recruiting";
  const isPlaza = variant === "plaza";
  const activeGuide = COLLAB_AUDIO_GUIDES.find((guide) => guide.id === activeAudioId) ?? null;

  const chips = isRecruiting
    ? [
        { label: pick("진행 보드", "Board"), value: pick("5단계 칸반", "5 stages") },
        { label: pick("이동 취소", "Undo"), value: pick("6초 복구", "6s undo") },
        { label: pick("오디오 가이드", "Audio guides"), value: pick("2편 · -16 LUFS", "2 · -16 LUFS") },
      ]
    : isPlaza
      ? [
          { label: pick("광장 공간", "Plaza areas"), value: pick("6개 공정 구역", "6 craft areas") },
          { label: pick("공개 대화", "Public chat"), value: pick("광장 · 모집별", "Plaza & openings") },
          { label: pick("오디오 가이드", "Audio guides"), value: pick("2편 · -16 LUFS", "2 · -16 LUFS") },
        ]
      : [
          {
            label: pick("적용 필터", "Active filters"),
            value:
              typeof activeFilterCount === "number" && activeFilterCount > 0
                ? ko
                  ? `${activeFilterCount}개`
                  : `${activeFilterCount}`
                : pick("전체 공고", "All open"),
          },
          { label: pick("연락처 보호", "Privacy"), value: pick("지원자 비공개", "Private contact") },
          { label: pick("오디오 가이드", "Audio guides"), value: pick("2편 · -16 LUFS", "2 · -16 LUFS") },
        ];

  return (
    <div
      data-testid={
        isRecruiting ? "recruiting-visual-hero-strip" : "collaboration-visual-hero-strip"
      }
      className="my-4 grid gap-3 [word-break:keep-all]"
    >
      <AtelierPageVisualHero
        testId={isRecruiting ? "hero-collab-recruiting" : isPlaza ? "hero-collab-plaza" : "hero-collab-board"}
        imageSrc={
          isRecruiting
            ? "/brand/atelier-page-heroes/recruiting-board-studio-hero.webp"
            : "/brand/atelier-page-heroes/collaboration-board-salon-hero.webp"
        }
        jewelIconSrc={
          isRecruiting
            ? "/brand/toonstudio-premium-icons/notifications.webp"
            : "/brand/toonstudio-premium-icons/collab.webp"
        }
        imageAlt={
          isRecruiting
            ? pick(
                "지원자 상태 보드와 팀 합류 일정을 조율하는 구인 관리 작업실 일러스트",
                "Illustration of a recruiting board coordinating applicant stages and team onboarding",
              )
            : isPlaza
              ? pick(
                  "햇살이 드는 웹툰 창작자 구인 광장에서 작가들이 콘티와 펜 디스플레이로 협업하는 일러스트",
                  "Illustration of webtoon creators collaborating around storyboards and pen displays in a sunlit plaza",
                )
              : pick(
                  "선화·채색·배경 웹툰 제작 팀이 공정 역할을 나누는 협업 작업실 일러스트",
                  "Illustration of a webtoon team coordinating inking, coloring, and background roles",
                )
        }
        eyebrow={
          isRecruiting
            ? pick("구인 관리 · 팀 인계", "Recruiting & Handoff")
            : isPlaza
              ? pick("구인 광장 · 2.5D 작업 공간", "Recruiting Plaza · 2.5D Atelier")
              : pick("팀 분업 · 구인 브리핑", "Team Division & Recruiting")
        }
        title={
          isRecruiting
            ? pick("지원 현황을 5단계로 정리하고 팀에 연결해요", "Organize applications across 5 stages")
            : isPlaza
              ? pick("6개 공정 구역을 걸어 다니며 작업 파트너를 만나요", "Walk across 6 craft areas to meet collaborators")
              : pick("공정별 파트너를 찾고 작업 조건을 맞춰요", "Match role partners and align work terms")
        }
        subtitle={
          isRecruiting
            ? pick(
                "드래그나 키보드로 지원 카드를 옮기고, 합류 확정 시 팀 작업실로 바로 이어져요.",
                "Move applicant cards by pointer or keyboard and hand off confirmed hires to your team.",
              )
            : isPlaza
              ? pick(
                  "글·선화·채색·배경·식자·제작 구역과 작업실 집중 라디오, 분업 브리핑을 한 화면에서 써 보세요.",
                  "Explore story, ink, color, 3D, lettering, and production areas with focus radio and team briefings.",
                )
              : pick(
                  "선화·채색·3D 배경·식자 공고를 조건별로 비교하고 팀 분업 브리핑을 들어 보세요.",
                  "Compare inking, coloring, 3D background, and lettering posts alongside team briefings.",
                )
        }
        chips={chips}
        actions={
          <div
            role="group"
            aria-label={pick("협업 오디오 브리핑 선택", "Choose collaboration audio briefing")}
            className="flex flex-wrap items-center gap-2"
          >
            {COLLAB_AUDIO_GUIDES.map((guide) => {
              const pressed = activeAudioId === guide.id;
              return (
                <button
                  key={guide.id}
                  type="button"
                  data-testid={`collab-audio-toggle-${guide.id}`}
                  aria-pressed={pressed}
                  onClick={() => setActiveAudioId((prev) => (prev === guide.id ? null : guide.id))}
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
                  <span>{pick(guide.buttonKo, guide.buttonEn)}</span>
                </button>
              );
            })}
          </div>
        }
        disclosureLabel={
          isRecruiting
            ? pick("키보드 카드 이동·팀 합류 인계 · 미디어 보기", "Keyboard controls, onboarding handoff & media")
            : pick("분업 합의·안전 수칙 · 미디어 보기", "Role handoff, checklist & media")
        }
        disclosureCount={3}
      >
        <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <div className={`overflow-hidden rounded-lg bg-card ${COLLAB_MEDIA_HAIRLINE_FRAME}`}>
            <img
              src={COLLAB_CRAFT_ART.src}
              alt={pick(COLLAB_CRAFT_ART.titleKo, COLLAB_CRAFT_ART.titleEn)}
              width={COLLAB_CRAFT_ART.width}
              height={COLLAB_CRAFT_ART.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full object-cover"
            />
          </div>
          <div className="grid gap-1.5">
            <p className="m-0 font-semibold text-fg">
              {isRecruiting
                ? pick("지원 카드 키보드 이동 및 팀 연결", "Keyboard card moves & team handoff")
                : pick("협업 시작 전 확인할 2가지 약속", "Two checkpoints before starting work")}
            </p>
            <p className="m-0">
              {isRecruiting
                ? pick(
                    "카드에서 Space로 집고 좌우 방향키로 칸을 고른 뒤 다시 Space로 놓을 수 있어요.",
                    "Press Space on a card to pick it up, use Left/Right arrows to pick a stage, and Space to drop.",
                  )
                : pick(
                    "작업 범위·납품 형식·보수 조건을 먼저 맞추고, 지원 연락처는 당사자 외 공개하지 않아요.",
                    "Confirm deliverables, file format, and pay terms upfront while keeping contacts private.",
                  )}
            </p>
            <p className="m-0">
              {pick(
                "CRDT 실시간 분업 브리핑에서 레이어 잠금과 충돌 없는 공동 작업 흐름을 확인할 수 있어요.",
                "Listen to the CRDT briefing for conflict-free multi-artist layer and episode workflows.",
              )}
            </p>
          </div>
        </div>
        <JewelStudioMediaDock
          heroId={isRecruiting ? "recruiting-board-studio" : "collaboration-board-salon"}
          ko={ko}
        />
      </AtelierPageVisualHero>

      <PageExtra>
        {activeGuide ? (
          <div
            data-testid="collab-audio-slot"
            className="grid gap-2 rounded-xl border border-accent/40 bg-panel p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-fg">
                {pick(activeGuide.titleKo, activeGuide.titleEn)}
              </span>
              <span className="rounded-md bg-raised px-2 py-0.5 font-mono text-[11px] text-accent tabular-nums">
                {pick(activeGuide.badgeKo, activeGuide.badgeEn)}
              </span>
            </div>
            <audio
              key={activeGuide.id}
              data-testid={`collab-audio-player-${activeGuide.id}`}
              controls
              preload="none"
              src={activeGuide.src}
              aria-label={pick(activeGuide.titleKo, activeGuide.titleEn)}
              className="w-full"
            >
              <track
                kind="captions"
                src={activeGuide.captionsSrc}
                srcLang="ko"
                label={pick("한국어 브리핑 자막", "Audio briefing captions")}
                default
              />
            </audio>
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
