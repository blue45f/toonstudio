/**
 * 컷츠 스튜디오 — 클립 만들기 (`/cuts/studio`).
 *
 * 3단계: ① 회차 선택 → ② 자동 변환 미리보기 → ③ 게시.
 * 미리보기까지는 로그인 없이 가능하고, 게시 버튼을 누르면
 * 게스트에게 로그인 유도를 띄운다.
 */

import { ArrowLeft, ArrowRight, Check, ChevronDown, Clapperboard, Coins, Copy, Film, Headphones, Play, Search, Shuffle, SlidersHorizontal, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { Switch } from "@/shared/components/ui/switch";
import Link from "@/shared/navigation/router-link";
import { openTuckedFold, TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { cn } from "@/shared/lib/utils";
import { useI18n } from "@/shared/lib/i18n-core";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { awardCutsClipPublished } from "@/domains/account/public/asset-points";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";

import { CutsEpisodePicker } from "./CutsEpisodePicker";
import { CutsPlayer } from "./CutsPlayer";
import { CutsRemixBadge } from "./CutsRemixBadge";
import { CutsRhythmDirectorPanel } from "./CutsRhythmDirectorPanel";
import { CutsStudioMotionTuningDetails } from "./CutsStudioMotionTuningDetails";
import { buildCutsClip } from "./cuts-clip-builder";
import {
  applyPresetToRhythmConfig,
  applyRhythmToClip,
  DEFAULT_CUTS_RHYTHM_CONFIG,
  getCutsRhythmPreset,
  loadCutsRhythmConfig,
  nudgeShotDurationOffset,
  parseCutsRhythmPresetParam,
  saveCutsRhythmConfig,
  type CutsPlaybackRate,
  type CutsRhythmConfig,
  type CutsRhythmPresetId,
} from "./cuts-rhythm-director";
import {
  buildRemixClip,
  guardRemixPublish,
  resolveRemixAllowed,
} from "./cuts-remix";
import { DEMO_EPISODES } from "./cuts-seed";
import { useCutsHydrated, useCutsStore } from "./cuts-store";
import type { CutsClip, EpisodeSource } from "./cuts-types";

import "./cuts.css";

type StudioStep = "select" | "preview" | "done";

const STEP_LABELS = [
  { id: "select", ko: "회차 고르기", en: "Pick an episode" },
  { id: "preview", ko: "미리보기", en: "Preview" },
  { id: "done", ko: "게시 완료", en: "Published" },
] as const;

const CUTS_STUDIO_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["cuts-studio"];
const CUTS_STUDIO_VIDEO =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-motion-camera")
  ?? NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[0];
const CUTS_STUDIO_AUDIO =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-discover-ranking-cuts")
  ?? NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const CUTS_VIDEO_CAPTIONS_SRC = "data:text/vtt;charset=utf-8,WEBVTT";

function Stepper({ step }: Readonly<{ step: StudioStep }>) {
  const t = useBilingual("cuts");
  const order: StudioStep[] = ["select", "preview", "done"];
  const currentIndex = order.indexOf(step);
  return (
    <ol className="cuts-studio__steps" aria-label={t("클립 만들기 단계", "Clip creation steps")}>
      {STEP_LABELS.map((label, index) => (
        <li
          key={label.id}
          className={
            `cuts-studio__step` +
            (index === currentIndex ? " cuts-studio__step--current" : "") +
            (index < currentIndex ? " cuts-studio__step--done" : "")
          }
          aria-current={index === currentIndex ? "step" : undefined}
        >
          <span className="cuts-studio__step-dot" aria-hidden="true">{index + 1}</span>
          <span className={index === currentIndex ? undefined : "sr-only"}>{t(label.ko, label.en)}</span>
        </li>
      ))}
    </ol>
  );
}

/** 작가 설정 — 작품별 팬 리믹스 허용 토글. 기본값은 허용 안 함(opt-in)이다. */
function RemixPolicySettings() {
  const t = useBilingual("cuts");
  const actorId = useAuthActorId();
  const remixOverrides = useCutsStore((state) => state.remixPolicyOverrides);
  const setRemixAllowed = useCutsStore((state) => state.setRemixAllowed);

  const handleToggle = (episode: EpisodeSource) => {
    const allowed = resolveRemixAllowed(episode, remixOverrides);
    const result = setRemixAllowed(
      { titleId: episode.titleId, episodeNumber: episode.episodeNumber },
      !allowed,
      actorId,
    );
    if (result.needsLogin) {
      requestAuthModalOpen({ reason: "protected-action", source: "cuts-remix-toggle" });
    }
  };

  return (
    <section
      className="cuts-remix-settings [word-break:keep-all]"
      aria-label={t("작가 설정", "Creator settings")}
    >
      <h2 className="[word-break:keep-all]">{t("작가 설정: 팬 리믹스 허용", "Creator settings — fan remix permission")}</h2>
      <p className="[word-break:keep-all]">
        {t(
          "허용 시 팬 리믹스가 열리며, 원작 출처 표시는 자동 고정돼요.",
          "Allowed titles open to fan remixes with locked automatic original credit.",
        )}
      </p>
      {DEMO_EPISODES.map((episode) => {
        const allowed = resolveRemixAllowed(episode, remixOverrides);
        return (
          <div
            key={`${episode.titleId}-ep${episode.episodeNumber}`}
            className="cuts-remix-settings__row"
          >
            <div className="cuts-remix-settings__meta [word-break:keep-all]">
              {episode.title} {t(`${episode.episodeNumber}화`, `Ep.${episode.episodeNumber}`)}
              <span>
                {allowed
                  ? t("팬 리믹스 허용 중", "Fan remixes allowed")
                  : t("허용 안 함", "Not allowed")}
              </span>
            </div>
            <Switch
              checked={allowed}
              onCheckedChange={() => handleToggle(episode)}
              aria-label={t("「{{title}}」 팬 리믹스 허용", "Allow fan remixes of “{{title}}”")
                .replace("{{title}}", episode.title)}
            />
          </div>
        );
      })}
    </section>
  );
}

/** 작가 수익 — 리워드 펀드 정산 대시보드 진입. */
function RewardFundLink() {
  const t = useBilingual("cuts");
  return (
    <section
      className="cuts-remix-settings [word-break:keep-all]"
      aria-label={t("리워드 펀드", "Reward fund")}
    >
      <h2 className="[word-break:keep-all]">{t("리워드 펀드 정산", "Reward fund settlement")}</h2>
      <p className="[word-break:keep-all]">
        {t(
          "유효 조회 지분과 팬 리믹스 원작 귀속분(30%)을 월간 펀드에서 합산해요.",
          "Monthly fund payouts combine your clip views plus 30% from fan remixes.",
        )}
      </p>
      <Link href="/cuts/rewards" className="cuts-button cuts-button--ghost inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]">
        <Coins size={16} aria-hidden="true" /> {t("정산 대시보드 보기", "Open settlement dashboard")}
      </Link>
    </section>
  );
}

function ClipPreview({
  clip,
  rhythmConfig,
  onSelectPreset,
  onChangeRate,
  onToggleLetterbox,
  onNudgeShot,
  onResetRhythm,
}: Readonly<{
  clip: CutsClip;
  rhythmConfig: CutsRhythmConfig;
  onSelectPreset: (presetId: CutsRhythmPresetId) => void;
  onChangeRate: (rate: CutsPlaybackRate) => void;
  onToggleLetterbox: () => void;
  onNudgeShot: (shotId: string, deltaMs: number) => void;
  onResetRhythm: () => void;
}>) {
  const t = useBilingual("cuts");
  const [muted, setMuted] = useState(true);
  const [activeShotIndex, setActiveShotIndex] = useState(0);
  const [jumpRequest, setJumpRequest] = useState<{ readonly shotIndex: number; readonly nonce: number } | null>(null);
  const [copiedSsml, setCopiedSsml] = useState(false);
  const ssmlTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (ssmlTimerRef.current !== null) window.clearTimeout(ssmlTimerRef.current);
    };
  }, []);

  const copySsml = async () => {
    try {
      await navigator.clipboard.writeText(clip.narrationSsml);
      setCopiedSsml(true);
      if (ssmlTimerRef.current !== null) window.clearTimeout(ssmlTimerRef.current);
      ssmlTimerRef.current = window.setTimeout(() => setCopiedSsml(false), 2200);
    } catch {
      setCopiedSsml(false);
    }
  };

  return (
    <div className="cuts-studio__preview">
      <CutsPlayer
        clip={clip}
        active
        muted={muted}
        onToggleMute={() => setMuted((value) => !value)}
        rhythmPreset={rhythmConfig.presetId}
        playbackRate={rhythmConfig.playbackRate}
        letterbox={rhythmConfig.letterbox}
        jumpRequest={jumpRequest}
        onShotChange={setActiveShotIndex}
      />
      <div>
        {clip.remix ? <CutsRemixBadge clip={clip} /> : null}
        <CutsRhythmDirectorPanel
          clip={clip}
          config={rhythmConfig}
          activeShotIndex={activeShotIndex}
          onSelectPreset={onSelectPreset}
          onChangeRate={onChangeRate}
          onToggleLetterbox={onToggleLetterbox}
          onNudgeShot={onNudgeShot}
          onJumpShot={(index) =>
            setJumpRequest((prev) => ({ shotIndex: index, nonce: (prev?.nonce ?? 0) + 1 }))
          }
          onReset={onResetRhythm}
        />
        <details className="cuts-ssml mt-4">
          <summary className="min-h-11 [word-break:keep-all]">{t("내레이션 대본 코드 보기 (음성 내보내기용)", "View narration script (for cloud voice export)")}</summary>
          <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-testid="cuts-copy-ssml-btn"
              onClick={() => void copySsml()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg [word-break:keep-all]"
            >
              {copiedSsml ? <Check size={14} aria-hidden="true" className="text-good" /> : <Copy size={14} aria-hidden="true" />}
              {copiedSsml ? t("대본 복사됨", "Script copied") : t("SSML 대본 복사", "Copy SSML script")}
            </button>
          </div>
          <pre>{clip.narrationSsml}</pre>
        </details>
      </div>
    </div>
  );
}

export function CutsStudioPage() {
  const t = useBilingual("cuts");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const actorId = useAuthActorId();
  const publishClip = useCutsStore((state) => state.publishClip);
  const clips = useCutsStore((state) => state.clips);
  const remixPolicyOverrides = useCutsStore((state) => state.remixPolicyOverrides);
  const bindCutsOwner = useCutsStore((state) => state.bindCutsOwner);
  const cutsHydrated = useCutsHydrated();
  useEffect(() => {
    if (cutsHydrated) bindCutsOwner(actorId);
  }, [cutsHydrated, actorId, bindCutsOwner]);

  const remixOfParam = searchParams.get("remixOf");
  const remixEpisode = useMemo(() => {
    if (!remixOfParam) return null;
    const separator = remixOfParam.lastIndexOf(":");
    if (separator <= 0) return null;
    const titleId = remixOfParam.slice(0, separator);
    const episodeNumber = Number(remixOfParam.slice(separator + 1));
    if (!Number.isFinite(episodeNumber)) return null;
    return (
      DEMO_EPISODES.find(
        (entry) => entry.titleId === titleId && entry.episodeNumber === episodeNumber,
      ) ?? null
    );
  }, [remixOfParam]);
  const remixParamInvalid = remixOfParam !== null && remixEpisode === null;

  const originalClipId = useMemo(() => {
    if (!remixEpisode) return null;
    const original = clips.find(
      (clip) =>
        clip.titleId === remixEpisode.titleId
        && clip.episodeNumber === remixEpisode.episodeNumber
        && !clip.remix,
    );
    if (original) return original.id;
    return buildCutsClip(remixEpisode, "preview")?.id ?? null;
  }, [remixEpisode, clips]);

  const fromTitleParam = searchParams.get("fromTitle")?.trim() || null;
  const fromEpisodeParam = searchParams.get("ep")?.trim() || null;
  const handoffEpisode = useMemo(() => {
    if (remixOfParam || !fromTitleParam) return null;
    const parsedEp = fromEpisodeParam ? Number(fromEpisodeParam) : Number.NaN;
    if (Number.isFinite(parsedEp)) {
      const exact = DEMO_EPISODES.find(
        (entry) => entry.titleId === fromTitleParam && entry.episodeNumber === parsedEp,
      );
      if (exact) return exact;
    }
    return DEMO_EPISODES.find((entry) => entry.titleId === fromTitleParam) ?? null;
  }, [remixOfParam, fromTitleParam, fromEpisodeParam]);

  const [step, setStep] = useState<StudioStep>("select");
  const [selected, setSelected] = useState<EpisodeSource | null>(remixEpisode ?? handoffEpisode);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  const [publishBlocked, setPublishBlocked] = useState(false);
  const [heroVideoOpen, setHeroVideoOpen] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const initialMoodPreset = parseCutsRhythmPresetParam(searchParams.get("mood"));
  const [rhythmConfig, setRhythmConfig] = useState<CutsRhythmConfig>(() => {
    const base = loadCutsRhythmConfig();
    return initialMoodPreset ? applyPresetToRhythmConfig(base, initialMoodPreset) : base;
  });

  const updateRhythmConfig = (updater: (prev: CutsRhythmConfig) => CutsRhythmConfig) => {
    setRhythmConfig((prev) => {
      const next = updater(prev);
      saveCutsRhythmConfig(next);
      return next;
    });
  };

  const isRemixDraft =
    remixEpisode !== null
    && selected?.titleId === remixEpisode.titleId
    && selected?.episodeNumber === remixEpisode.episodeNumber;
  const remixNotAllowed =
    isRemixDraft && selected !== null
      ? !resolveRemixAllowed(selected, remixPolicyOverrides)
      : false;

  const draft = useMemo(() => {
    if (!selected) return null;
    const baseClip = isRemixDraft && originalClipId
      ? buildRemixClip(selected, actorId ?? "guest", originalClipId)
      : buildCutsClip(selected, actorId ?? "guest");
    return baseClip ? applyRhythmToClip(baseClip, rhythmConfig) : null;
  }, [selected, isRemixDraft, originalClipId, actorId, rhythmConfig]);

  const publishedClip = clips.find((clip) => clip.id === publishedId) ?? null;
  const publishedRemix = publishedClip?.remix;
  const remixEnabledEpisodes = DEMO_EPISODES.filter((ep) => resolveRemixAllowed(ep, remixPolicyOverrides)).length;
  const activeDraftShots = draft?.shots.length ?? 0;

  const handleSelect = (episode: EpisodeSource) => {
    setSelected(episode);
    setPublishBlocked(false);
  };

  const handlePublish = () => {
    if (!draft || !selected) return;
    if (!actorId) {
      requestAuthModalOpen({
        reason: "protected-action",
        source: isRemixDraft ? "cuts-remix-publish" : "cuts-publish",
      });
      return;
    }
    if (isRemixDraft) {
      const decision = guardRemixPublish(selected, remixPolicyOverrides, actorId);
      if (!decision.ok) {
        setPublishBlocked(true);
        return;
      }
    }
    const clip: CutsClip = { ...draft, createdBy: actorId, publishedAt: new Date().toISOString() };
    publishClip(clip);
    awardCutsClipPublished(clip.id);
    setPublishedId(clip.id);
    setStep("done");
  };

  return (
    <div className="cuts-studio">
      <SceneHead
        scene="slice"
        size="strip"
        title={t("클립 만들기", "Create a clip")}
        titleId="cuts-studio-title"
        corner={<SiteContextualSubNav pathnameOverride="/cuts/studio" />}
        moreLabel={t("더보기", "More")}
        more={[
          ...(step === "select" ? [
            { id: "find", label: t("회차 찾기", "Find an episode"), icon: Search, opensPanel: true, onSelect: () => openTuckedFold("cuts-episode-finder") },
            { id: "policy", label: t("리믹스 허용·리워드", "Remix & rewards"), icon: Shuffle, opensPanel: true, onSelect: () => openTuckedFold("cuts-studio-policy") },
          ] : []),
          { id: "advanced", label: t("고급 설정", "Advanced"), icon: SlidersHorizontal, opensPanel: true, onSelect: () => openTuckedFold("cuts-studio-advanced") },
          { id: "feed", label: t("피드로 돌아가기", "Back to feed"), icon: ArrowLeft, to: "/cuts" },
          { id: "rewards", label: t("리워드 정산", "Reward settlement"), icon: Coins, to: "/cuts/rewards" },
          { id: "promo", label: t("예고편·트레일러 스튜디오", "Promo trailer studio"), icon: Clapperboard, to: "/showcase/promo" },
          { id: "motion", label: t("모션 웹툰 스튜디오", "Motion webtoon studio"), icon: Film, to: "/studio/motion-webtoon" },
        ]}
      />

      <div>
        <AtelierPageVisualHero
          testId="cuts-studio-atelier-visual-hero"
          imageSrc={CUTS_STUDIO_HERO.src}
          imageAlt={t(CUTS_STUDIO_HERO.altKo, CUTS_STUDIO_HERO.altEn)}
          eyebrow={t(CUTS_STUDIO_HERO.eyebrowKo, CUTS_STUDIO_HERO.eyebrowEn)}
          title={t(CUTS_STUDIO_HERO.titleKo, CUTS_STUDIO_HERO.titleEn)}
          subtitle={t(
            "회차를 고르면 패널 이미지·자막·내레이션을 묶어 9:16 세로형 클립으로 자동 변환해요.",
            "Pick an episode and its panels, captions, and narration become a 9:16 vertical clip automatically.",
          )}
          chips={CUTS_STUDIO_HERO.chips.map((chip) => ({
            label: t(chip.labelKo, chip.labelEn),
            value: t(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={t("숏폼 연출 동영상 · 오디오 브리핑", "Short-form direction video & audio briefing")}
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">
            {t(
              "회차 변환과 리듬 편집을 시작하기 전에 모션 카메라 동영상 개요나 오디오 가이드를 열어 확인할 수 있어요.",
              "Open the motion camera video overview or audio guide on demand before pacing your vertical clip.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {CUTS_STUDIO_VIDEO ? (
              <button
                type="button"
                data-testid="cuts-studio-video-brief-toggle"
                aria-pressed={heroVideoOpen}
                onClick={() => setHeroVideoOpen((open) => !open)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                  heroVideoOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {heroVideoOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                <Film size={14} aria-hidden="true" className="shrink-0" />
                <span>
                  {heroVideoOpen
                    ? t("동영상 개요 닫기", "Close video overview")
                    : `${t(CUTS_STUDIO_VIDEO.titleKo, CUTS_STUDIO_VIDEO.titleEn)} (${CUTS_STUDIO_VIDEO.durationLabel})`}
                </span>
              </button>
            ) : null}
            {CUTS_STUDIO_AUDIO ? (
              <button
                type="button"
                data-testid="cuts-studio-audio-guide-toggle"
                aria-pressed={heroAudioOpen}
                onClick={() => setHeroAudioOpen((open) => !open)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                  heroAudioOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {heroAudioOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                <Headphones size={14} aria-hidden="true" className="shrink-0" />
                <span>
                  {heroAudioOpen
                    ? t("오디오 가이드 닫기", "Close audio guide")
                    : t(CUTS_STUDIO_AUDIO.titleKo, CUTS_STUDIO_AUDIO.titleEn)}
                </span>
              </button>
            ) : null}
          </div>
          {heroVideoOpen && CUTS_STUDIO_VIDEO ? (
            <video
              controls
              playsInline
              preload="none"
              poster={CUTS_STUDIO_VIDEO.posterSrc}
              src={CUTS_STUDIO_VIDEO.videoSrc}
              aria-label={t(CUTS_STUDIO_VIDEO.titleKo, CUTS_STUDIO_VIDEO.titleEn)}
              className="aspect-video w-full max-w-md rounded-lg border border-line bg-card"
            >
              <track
                kind="captions"
                src={CUTS_VIDEO_CAPTIONS_SRC}
                srcLang="ko"
                label={t("한국어 자막", "Korean captions")}
                default
              />
            </video>
          ) : null}
          {heroAudioOpen && CUTS_STUDIO_AUDIO ? (
            <audio
              controls
              preload="none"
              src={CUTS_STUDIO_AUDIO.src}
              aria-label={t(CUTS_STUDIO_AUDIO.titleKo, CUTS_STUDIO_AUDIO.titleEn)}
              className="w-full"
            >
              <track
                kind="captions"
                src={CUTS_STUDIO_AUDIO.captionsSrc}
                srcLang="ko"
                label={t("한국어 자막", "Korean captions")}
                default
              />
            </audio>
          ) : null}
        </AtelierPageVisualHero>
      </div>

      <Stepper step={step} />

      <PageExtra>
      <SurfaceTelemetryAudioHud
        testId="cuts-studio-telemetry-hud"
        title={t("클립 변환 준비·리믹스 현황", "Clip conversion & remix readiness")}
        summaryBadge={t(`보유 클립 ${clips.length}편`, `${clips.length} clips in feed`)}
        locale={isKo ? "ko" : "en"}
        className="my-3"
        segments={[
          { id: "episodes", label: t("변환 가능 회차", "Source episodes"), value: DEMO_EPISODES.length, tone: "accent" },
          { id: "remix", label: t("리믹스 허용", "Remix allowed"), value: remixEnabledEpisodes, tone: "good" },
          { id: "shots", label: t("현재 클립 컷", "Active clip shots"), value: activeDraftShots, tone: "cool" },
        ]}
      />
      </PageExtra>

      {remixParamInvalid ? (
        <p className="cuts-studio__notice [word-break:keep-all]" role="note">
          {t(
            "원작을 찾지 못해 일반 클립 만들기로 진행해요.",
            "We couldn't find the original, so you're in standard clip creation.",
          )}
        </p>
      ) : null}

      {fromTitleParam && !remixParamInvalid ? (
        <p className="cuts-studio__notice [word-break:keep-all]" role="note" data-testid="cuts-reader-handoff-notice">
          {initialMoodPreset
            ? t(
                `뷰어에서 가져온 ${fromEpisodeParam ? `${fromEpisodeParam}화 ` : ""}${getCutsRhythmPreset(initialMoodPreset).labelKo} 리듬이 미리 적용됐어요. 아래에서 회차를 골라 바로 미리보세요.`,
                `The ${getCutsRhythmPreset(initialMoodPreset).labelEn} rhythm from the reader is preloaded. Pick an episode below to preview it right away.`,
              )
            : t(
                `뷰어에서 ${fromEpisodeParam ? `${fromEpisodeParam}화 ` : ""}컷츠 만들기로 이어졌어요. 아래에서 회차를 골라 변환해 보세요.`,
                `Opened from the reader${fromEpisodeParam ? ` (Ep.${fromEpisodeParam})` : ""}. Pick an episode below to convert.`,
              )}
        </p>
      ) : null}

      {step === "select" ? (
        <>
          {isRemixDraft ? (
            <p className="cuts-studio__notice [word-break:keep-all]" role="note">
              <Shuffle size={16} aria-hidden="true" />{" "}
              {t(
                "팬 리믹스 모드예요. 원작 표시가 자동으로 붙고 지울 수 없어요.",
                "You're in fan remix mode. Original credit is attached automatically and can't be removed.",
              )}
            </p>
          ) : null}
          {remixNotAllowed ? (
            <p className="cuts-studio__notice [word-break:keep-all]" role="alert">
              {t(
                "이 작품은 작가가 팬 리믹스를 허용하지 않았어요.",
                "The creator hasn't allowed fan remixes of this title.",
              )}
            </p>
          ) : null}
          <CutsEpisodePicker
            selected={selected}
            onSelect={handleSelect}
            remixOverrides={remixPolicyOverrides}
          />
          {/* 회차를 고르면 다음 단추가 나온다. */}
          {selected ? (
          <div className="cuts-studio__actions">
            <button
              type="button"
              className="cuts-button cuts-button--primary inline-flex min-h-11 items-center gap-2 whitespace-nowrap [word-break:keep-all]"
              disabled={remixNotAllowed}
              onClick={() => setStep("preview")}
            >
              {t("클립으로 변환하기", "Convert to clip")} <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
          ) : null}
          <details
            id="cuts-studio-policy"
            data-testid="cuts-studio-creator-policy-disclosure"
            className={cn("group/cuts-policy mt-5 rounded-2xl border border-line bg-panel/60", TUCKED_FOLD)}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-card/70 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] [&::-webkit-details-marker]:hidden">
              <span>{t("리믹스 허용·리워드", "Remix & rewards")}</span>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="shrink-0 text-fg-2 transition-transform duration-150 group-open/cuts-policy:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="space-y-3 border-t border-line px-4 py-3">
              <RemixPolicySettings />
              <RewardFundLink />
            </div>
          </details>
        </>
      ) : null}

      {step === "preview" && draft ? (
        <>
          <ClipPreview
            clip={draft}
            rhythmConfig={rhythmConfig}
            onSelectPreset={(presetId) => updateRhythmConfig((prev) => applyPresetToRhythmConfig(prev, presetId))}
            onChangeRate={(rate) => updateRhythmConfig((prev) => ({ ...prev, playbackRate: rate }))}
            onToggleLetterbox={() => updateRhythmConfig((prev) => ({ ...prev, letterbox: !prev.letterbox }))}
            onNudgeShot={(shotId, deltaMs) => updateRhythmConfig((prev) => nudgeShotDurationOffset(prev, shotId, deltaMs))}
            onResetRhythm={() => updateRhythmConfig(() => DEFAULT_CUTS_RHYTHM_CONFIG)}
          />
          {!actorId ? (
            <p className="cuts-studio__notice [word-break:keep-all]" role="note">
              {t(
                "게스트로 미리보는 중이에요. 게시하려면 로그인이 필요해요.",
                "You're previewing as a guest. Sign in to publish.",
              )}
            </p>
          ) : null}
          {publishBlocked ? (
            <p className="cuts-studio__notice [word-break:keep-all]" role="alert">
              {t(
                "원작자가 리믹스 허용을 껐어요. 지금은 이 작품으로 게시할 수 없어요.",
                "The creator turned off remixes. You can't publish this remix right now.",
              )}
            </p>
          ) : null}
          <div className="cuts-studio__actions">
            <button
              type="button"
              className="cuts-button cuts-button--ghost inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
              onClick={() => setStep("select")}
            >
              <ArrowLeft size={16} aria-hidden="true" /> {t("다시 선택", "Pick again")}
            </button>
            <button
              type="button"
              className="cuts-button cuts-button--primary inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
              onClick={handlePublish}
              disabled={!cutsHydrated}
            >
              <Upload size={16} aria-hidden="true" /> {t("피드에 게시하기", "Publish to feed")}
            </button>
          </div>
        </>
      ) : null}

      {step === "done" && publishedId ? (
        <div className="cuts-studio__notice [word-break:keep-all]" role="status">
          <p>
            <Check size={18} aria-hidden="true" />{" "}
            {t("클립이 피드에 게시됐어요", "Your clip is live on the feed")}
          </p>
          <div className="cuts-studio__actions">
            <button
              type="button"
              className="cuts-button cuts-button--primary inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
              onClick={() => navigate("/cuts")}
            >
              {t("피드에서 확인하기", "See it on the feed")}
            </button>
            {publishedRemix ? (
              <button
                type="button"
                className="cuts-button cuts-button--ghost inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
                onClick={() => navigate(`/cuts?fanOf=${publishedRemix.titleId}`)}
              >
                <Shuffle size={16} aria-hidden="true" />{" "}
                {t("이 작품의 팬 리믹스 보기", "See fan remixes of this title")}
              </button>
            ) : null}
            <button
              type="button"
              className="cuts-button cuts-button--ghost inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
              onClick={() => {
                setSelected(null);
                setPublishedId(null);
                setPublishBlocked(false);
                setStep("select");
              }}
            >
              {t("다른 클립 만들기", "Make another clip")}
            </button>
          </div>
        </div>
      ) : null}

      <CutsStudioMotionTuningDetails />
    </div>
  );
}
