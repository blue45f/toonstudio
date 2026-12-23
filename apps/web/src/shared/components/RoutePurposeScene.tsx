import { WorkflowIllustration } from "./site-experience/WorkflowIllustration";
import { WORKFLOW_BY_ROUTE_KIND, workflowVisualForPath } from "./site-experience/workflow-route-art";
import { workflowIllustrationSource, workflowIllustrationSources } from "./site-experience/workflow-illustration";
import { BadgeCheck, Box, Boxes, Brush, CalendarClock, ChevronDown, Compass, FolderKanban, Gamepad2, GraduationCap, Layers3, MessageCircleMore, Pause, Play, ScanSearch, ShieldCheck, Workflow, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAtelierMotion } from "./site-experience/use-atelier-motion";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useT } from "@/shared/lib/i18n";
import { useTheme } from "@/shared/lib/theme";
import type { SiteRouteExperience } from "@/shared/lib/site-route-experience";
import type { SiteRouteVisualKind, SiteRouteVisualProfile } from "@/shared/lib/site-route-visual";
import "./route-purpose-scene.css";
import "./site-experience/site-art-ui.css";

const ROUTE_STAGE_PILLS: Record<SiteRouteVisualKind, readonly [string, string, string]> = {
  workflow: ["nb-workflow-bridge", "STAGE 00 · 통합 창작 동선", "STAGE 00 · WORKFLOW COMPASS"],
  discover: ["nb-discover-spotlight", "STAGE 01 · 작품 발견", "STAGE 01 · DISCOVER"],
  create: ["nb-create-canvas", "STAGE 02 · 창작 캔버스", "STAGE 02 · CREATIVE CANVAS"],
  planning: ["nb-planning-storylab", "STAGE 02 · 스토리랩 & 기획", "STAGE 02 · STORY LAB"],
  spatial: ["nb-spatial-stage", "STAGE 02 · 3D 배경 & 포저", "STAGE 02 · 3D SPATIAL STAGE"],
  assets: ["nb-market-atelier", "STAGE 04 · 마켓 & 핏", "STAGE 04 · ASSET MARKET"],
  production: ["nb-production-control", "STAGE 03 · 제작 운영 & 검수", "STAGE 03 · PRODUCTION OPS"],
  review: ["nb-production-control", "STAGE 03 · 제작 운영 & 검수", "STAGE 03 · PRODUCTION OPS"],
  publish: ["nb-showcase-premiere", "STAGE 03 · 쇼케이스 & 콜라보", "STAGE 03 · SHOWCASE GALLERY"],
  learn: ["nb-learn-academy", "STAGE 03 · 드로잉 아카데미", "STAGE 03 · CREATOR ACADEMY"],
  connect: ["nb-community-plaza", "STAGE 03 · 커뮤니티 광장", "STAGE 03 · COMMUNITY PLAZA"],
  manage: ["nb-manage-vault", "STAGE 04 · 마이 스페이스", "STAGE 04 · MY SPACE"],
  trust: ["nb-trust-sanctuary", "STAGE 04 · 신뢰 & 접근성", "STAGE 04 · TRUST SANCTUARY"],
  play: ["nb-play-fortune", "STAGE 04 · 플레이 & 운세", "STAGE 04 · INTERACTIVE PLAY"],
};

const toBilingualLocale = (locale: string): "ko" | "en" => (locale.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en");

const ICONS: Record<SiteRouteVisualKind, LucideIcon> = {
  workflow: Workflow, discover: Compass, create: Brush, planning: Layers3, spatial: Box, assets: Boxes,
  production: CalendarClock, review: ScanSearch, publish: BadgeCheck, learn: GraduationCap,
  connect: MessageCircleMore, manage: FolderKanban, trust: ShieldCheck, play: Gamepad2,
};

const CONTEXT_LABELS: Record<SiteRouteExperience["contextLevel"], { ko: string; en: string }> = {
  global: { ko: "전체 서비스", en: "Global" }, project: { ko: "작품 단위", en: "Project" },
  episode: { ko: "회차 단위", en: "Episode" }, scene: { ko: "장면 단위", en: "Scene" }, cut: { ko: "컷 단위", en: "Panel" },
};

const MOBILE_LABELS: Record<SiteRouteExperience["mobilePolicy"], { ko: string; en: string }> = {
  full: { ko: "모바일 전체 지원", en: "Mobile ready" }, review: { ko: "모바일 검토 지원", en: "Mobile review" },
  preview: { ko: "모바일 미리보기", en: "Mobile preview" }, "desktop-required": { ko: "큰 화면 권장", en: "Large screen" },
};

function responsiveAtelierSrcSet(image: string): string | undefined {
  const match = image.match(/^(\/brand\/atelier-[^/.]+)\.webp$/u);
  if (!match) return undefined;
  return `${match[1]}-640.webp 640w, ${match[1]}-960.webp 960w, ${image} 1440w`;
}

interface RoutePurposeSceneProps {
  readonly title: string;
  readonly locale: string;
  readonly experience: SiteRouteExperience;
  readonly profile: SiteRouteVisualProfile;
}

/**
 * A route-level visual summary. The image remains the fallback; video and 3D motion are
 * progressive enhancements that stop offscreen, in calm mode and for reduced-motion users.
 */
function RoutePurposeCard({
  title,
  locale,
  experience,
  profile,
}: RoutePurposeSceneProps) {
  const copyLocale: "ko" | "en" = toBilingualLocale(locale) === "ko" ? "ko" : "en";
  const t = useT();
  const theme = useTheme((state) => state.resolvedTheme);
  const Icon = ICONS[profile.kind];
  const videoRef = useRef<HTMLVideoElement>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const [failedPreviewSource, setFailedPreviewSource] = useState<string | null>(null);
  const [failedProfileSource, setFailedProfileSource] = useState<string | null>(null);
  const { hostRef, motionAllowed, paused, running, setPaused } = useAtelierMotion();
  const context = CONTEXT_LABELS[experience.contextLevel][copyLocale];
  const mobile = MOBILE_LABELS[experience.mobilePolicy][copyLocale];
  const purpose = t(experience.pagePurpose);
  const action = experience.primaryAction ? t(experience.primaryAction) : null;
  const illustratedSource = workflowIllustrationSource(WORKFLOW_BY_ROUTE_KIND[profile.kind]);
  const illustrated = theme === "starlight" && failedSource !== illustratedSource;
  const previewFallback = profile.previewImage ?? profile.backdrop?.poster ?? null;
  const previewAvailable = Boolean(previewFallback) && failedPreviewSource !== previewFallback;
  const profileAvailable = Boolean(profile.image) && failedProfileSource !== profile.image;
  const imageSource = illustrated
    ? illustratedSource
    : previewAvailable
      ? previewFallback
      : profileAvailable
        ? profile.image
        : null;
  const imageSrcSet = illustrated
    ? workflowIllustrationSources(WORKFLOW_BY_ROUTE_KIND[profile.kind])
    : imageSource
      ? responsiveAtelierSrcSet(imageSource)
      : undefined;
  const handleImageError = () => {
    if (illustrated) {
      setFailedSource(illustratedSource);
    } else if (imageSource === previewFallback && previewFallback) {
      setFailedPreviewSource(previewFallback);
    } else if (imageSource === profile.image && profile.image) {
      setFailedProfileSource(profile.image);
    }
  };
  const effectiveRunning = running && guideOpen;
  const hasAmbientBackdrop = !profile.video && Boolean(profile.backdrop);
  const videoEnabled = (Boolean(profile.video) || hasAmbientBackdrop) && motionAllowed && !videoFailed;

  useEffect(() => {
    setGuideOpen(false);
  }, [experience.canonicalPath]);

  useEffect(() => {
    setVideoFailed(false);
    setVideoReady(false);
  }, [profile.kind, profile.backdrop?.src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoEnabled) return;
    if (!effectiveRunning) {
      video.pause();
      return;
    }
    const play = () => {
      if (
        profile.video
        && (
          video.currentTime < profile.video.startSeconds - 0.25
          || video.currentTime >= profile.video.endSeconds - 0.08
        )
      ) {
        video.currentTime = profile.video.startSeconds;
      }
      void video.play().catch(() => setVideoFailed(true));
    };
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) play();
    else video.addEventListener("loadedmetadata", play, { once: true });
    return () => {
      video.removeEventListener("loadedmetadata", play);
      video.pause();
    };
  }, [profile.video, profile.backdrop?.src, effectiveRunning, videoEnabled]);

  const restartVideo = () => {
    const video = videoRef.current;
    if (!video || !profile.video || !effectiveRunning) return;
    video.currentTime = profile.video.startSeconds;
    void video.play().catch(() => setVideoFailed(true));
  };

  const keepVideoInSegment = () => {
    const video = videoRef.current;
    if (!video || !profile.video || video.currentTime < profile.video.endSeconds - 0.08) return;
    video.currentTime = profile.video.startSeconds;
    if (effectiveRunning) void video.play().catch(() => setVideoFailed(true));
  };

  const stagePill = ROUTE_STAGE_PILLS[profile.kind] ?? ROUTE_STAGE_PILLS.workflow;
  const toggleLabel = paused
    ? copyLocale === "ko" ? "페이지 모션 재생" : "Play page motion"
    : copyLocale === "ko" ? "페이지 모션 일시정지" : "Pause page motion";

  return (
    <div ref={hostRef} className="route-purpose-scene-shell" data-slot="route-introduction" data-route-visual-shell="true" data-density={profile.density}>
      <details
        className="route-purpose-scene-disclosure"
        open={guideOpen}
        onToggle={(event) => setGuideOpen(event.currentTarget.open)}
      >
        <summary className="route-purpose-scene-summary">
          <span className="route-purpose-scene-summary__meta">
            <WorkflowIllustration kind={workflowVisualForPath(experience.canonicalPath)} decorative className="route-purpose-scene-summary__thumb" />
            <span className="route-purpose-scene-summary__title">{title}</span>
          </span>
          <span className="route-purpose-scene-summary__action">
            <span>{copyLocale === "ko" ? "화면 안내" : "Page guide"}</span>
            <ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" className="route-purpose-scene-summary__chevron" />
          </span>
        </summary>
        <section
          key={experience.canonicalPath}
          className="route-purpose-scene"
          data-artwork-collection={illustrated ? "workflow-20260928" : "route-profile"}
          data-route-visual-kind={profile.kind}
          data-route-visual-motion={profile.motion}
          data-route-visual-running={effectiveRunning ? "true" : "false"}
          aria-label={copyLocale === "ko" ? `${title} 화면 안내` : `${title} page guide`}
        >
        <div className="route-purpose-scene__copy">
          <p className="route-purpose-scene__eyebrow"><Compass size={14} aria-hidden="true" />{profile.eyebrow[copyLocale]}</p>
          <h2>{title}</h2>
          <p className="route-purpose-scene__purpose">{purpose}</p>
          <div className="route-purpose-scene__meta" aria-label={copyLocale === "ko" ? "페이지 사용 범위" : "Page scope"}>
            <span>{context}</span>
            <span>{mobile}</span>
            {action ? <strong>{copyLocale === "ko" ? "다음: " : "Next: "}{action}</strong> : null}
          </div>
          <div className="route-purpose-scene__quick-flow" data-testid="route-purpose-quick-flow">
            {profile.layers.map((layer, index) => (
              <span key={layer.en} className="route-purpose-scene__quick-step">{`${index + 1}. ${layer[copyLocale]}`}</span>
            ))}
          </div>
          {profile.stagePill !== null ? (
            <p className="nb-site-purpose-pill" data-atelier-card={stagePill[0]}>
              <span>{profile.stagePill?.[copyLocale] ?? stagePill[copyLocale === "ko" ? 1 : 2]}</span>
            </p>
          ) : null}
        </div>

        <figure className="route-purpose-scene__visual" aria-hidden="true">
          <div className="route-purpose-scene__media">
            {guideOpen && imageSource ? (
              <img
                src={imageSource}
                srcSet={imageSrcSet}
                sizes={imageSrcSet ? "(max-width: 760px) calc(100vw - 2rem), 44vw" : undefined}
                alt=""
                width={960}
                height={536}
                loading={profile.density === "prominent" ? "eager" : "lazy"}
                fetchPriority={profile.density === "prominent" ? "high" : "auto"}
                decoding="async"
                draggable={false}
                onError={handleImageError}
                style={{ objectPosition: illustrated || imageSource === previewFallback ? "center" : profile.imagePosition, objectFit: "cover" }}
              />
            ) : null}
            {videoEnabled && (profile.video || profile.backdrop) ? (
              <video
                ref={videoRef}
                muted
                loop={!profile.video}
                playsInline
                preload="none"
                poster={(profile.video ? imageSource : (profile.backdrop?.poster ?? imageSource)) ?? undefined}
                tabIndex={-1}
                data-ready={videoReady ? "true" : "false"}
                onCanPlay={() => setVideoReady(true)}
                onEnded={profile.video ? restartVideo : undefined}
                onTimeUpdate={profile.video ? keepVideoInSegment : undefined}
                onError={() => setVideoFailed(true)}
              >
                {profile.video ? (
                  <>
                    <source media="(max-width: 639px)" src={profile.video.portraitSrc} type="video/mp4" />
                    <source src={profile.video.src} type="video/mp4" />
                  </>
                ) : profile.backdrop ? (
                  <>
                    {profile.backdrop.portraitSrc ? (
                      <source media="(max-width: 639px)" src={profile.backdrop.portraitSrc} type="video/mp4" />
                    ) : null}
                    <source src={profile.backdrop.src} type="video/mp4" />
                  </>
                ) : null}
              </video>
            ) : null}
            <svg className="route-purpose-scene__kinetic-vector" data-testid="route-purpose-kinetic-vector" viewBox="0 0 360 220" fill="none" aria-hidden="true" focusable="false">
              <path className="route-purpose-scene__kinetic-path" d="M 28 168 C 118 56, 224 172, 332 48" />
              <circle className="route-purpose-scene__kinetic-node" cx="62" cy="138" r="5" />
              <circle className="route-purpose-scene__kinetic-node" cx="182" cy="112" r="5.5" />
              <circle className="route-purpose-scene__kinetic-node" cx="304" cy="64" r="5" />
            </svg>
            <span className="route-purpose-scene__scan" />
          </div>
          <span className="route-purpose-scene__focus-ring"><Icon size={24} /></span>
          <div className="route-purpose-scene__cards">
            {profile.layers.map((layer, index) => (
              <span className="route-purpose-scene__card" data-card={index + 1} key={layer.en}><i /><b>{layer[copyLocale]}</b></span>
            ))}
          </div>
          <span className="route-purpose-scene__orbit"><i /><i /><i /></span>
        </figure>

        {motionAllowed ? (
          <button
            type="button"
            className="route-purpose-scene__motion-toggle"
            aria-pressed={paused}
            aria-label={toggleLabel}
            onClick={() => setPaused(!paused)}
            title={toggleLabel}
          >
            {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            <span className="route-purpose-scene__motion-label" aria-hidden="true">{paused ? (copyLocale === "ko" ? "재생" : "Play") : (copyLocale === "ko" ? "정지" : "Pause")}</span>
          </button>
        ) : null}
      </section>
      </details>
    </div>
  );
}

/** 귀퉁이 단추 안의 안내. 제목·그림은 이미 머리에 있으니 쓰임 한 줄과 세 걸음만 남긴다. */
function RoutePurposeNote({ locale, experience, profile }: RoutePurposeSceneProps) {
  const copyLocale: "ko" | "en" = toBilingualLocale(locale) === "ko" ? "ko" : "en";
  const t = useT();
  return (
    <div className="route-purpose-note" data-slot="route-introduction">
      <p className="route-purpose-note__purpose">{t(experience.pagePurpose)}</p>
      <ol className="route-purpose-note__steps" aria-label={copyLocale === "ko" ? "쓰는 순서" : "How it goes"}>
        {profile.layers.map((layer, index) => (
          <li key={layer.en}>
            <span className="route-purpose-note__number" aria-hidden="true">{index + 1}</span>
            {layer[copyLocale]}
          </li>
        ))}
      </ol>
      <p className="route-purpose-note__scope">
        {CONTEXT_LABELS[experience.contextLevel][copyLocale]}
        {" · "}
        {MOBILE_LABELS[experience.mobilePolicy][copyLocale]}
      </p>
    </div>
  );
}

/** 그림 머리가 있는 화면에서는 귀퉁이 단추 안에 납작하게, 없는 화면에서는 접힌 띠로 둔다. */
export function RoutePurposeScene(props: RoutePurposeSceneProps) {
  return (
    <PageExtra inline={<RoutePurposeCard {...props} />}>
      <RoutePurposeNote {...props} />
    </PageExtra>
  );
}
