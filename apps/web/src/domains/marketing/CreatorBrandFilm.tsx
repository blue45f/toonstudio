import { ArrowDown, ArrowRight, ArrowUpRight, Captions, ChevronUp, Play, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";

import Link from "@/shared/navigation/router-link";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import { BrandFilmStoryboard } from "./BrandFilmStoryboard";
import { useSeekableMediaAsset } from "./use-seekable-media-asset";
import { TOUR_VIDEO_MAX_BYTES } from "./seekable-media-asset";
import { CREATOR_FILM_DOWNLOADS, CREATOR_FILM_UI, createCreatorFilmPlayback, creatorFilmChapterAt, type CreatorBrandFilmController } from "./creator-film-playback";
import { CREATOR_FILM, CREATOR_FILM_CHAPTER_LINKS, type CreatorHomeCopy } from "./creator-home-content";
import { productTourShortcut } from "./product-tour-playback";

import "./marketing-page.css";
import "./creator-brand-film.css";

type FilmMode = "poster" | "playing" | "error";

/** 접힌 재생 상자를 페이지의 단추와 더보기에서 여는 제어기. */
export interface CreatorBrandFilmStageController extends CreatorBrandFilmController {
  readonly showDownloads: () => void;
}

export interface CreatorBrandFilmProps {
  readonly copy: CreatorHomeCopy;
  readonly locale: "ko" | "en";
  /** 페이지 히어로가 이미 같은 제목을 보여 줄 때 시각적 제목만 숨긴다(스크린 리더에는 유지). */
  readonly hideHeading?: boolean;
  /** 페이지의 재생 버튼이 포스터를 한 번 더 누르지 않고 바로 재생하도록 제어기를 노출한다. */
  readonly controllerRef?: Ref<CreatorBrandFilmStageController>;
  /** 재생하거나 영상을 받으려고 할 때까지 재생 상자를 접어 둔다. */
  readonly folded?: boolean;
  /**
   * "player"는 /brand-film 전용 전체 재생기, "link-card"는 홈 등 보조 지면에서
   * 중복 영상 임베드 대신 /product-tour와 /brand-film으로 바로 잇는 단일 카드다.
   */
  readonly presentation?: "player" | "link-card";
}

function CreatorBrandFilmLinkCard({ copy, hideHeading }: { readonly copy: CreatorHomeCopy; readonly hideHeading: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.CreatorBrandFilm");
  return (
    <section className="mk-film mk-film--teaser" id="creator-film" aria-labelledby="creator-film-title" data-testid="creator-film-link-card">
      <div className="mk-film__teaser-layout">
        <div className={hideHeading ? "sr-only" : "mk-film__heading"}>
          <h2 id="creator-film-title" className="mk-h2" tabIndex={-1}>{copy.filmTitle}</h2>
          <p className="mk-body">
            {bi(
              "전체 작업 흐름을 챕터별로 살펴보려면 9분 18초 제품 투어를, 핵심 분위기만 빠르게 보려면 24초 브랜드 필름을 열어 보세요.",
              "Open the 9-minute 18-second product tour for a chapter-by-chapter walkthrough, or the 24-second brand film for a quick overview.",
            )}
          </p>
          <div className="mk-film__teaser-actions">
            <Link href="/product-tour" className="mk-button mk-button--primary">
              <Play size={16} aria-hidden="true" />
              {bi("9분 18초 제품 투어 보기", "Watch the 9m 18s product tour")}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link href="/brand-film" className="mk-button">
              {bi("24초 브랜드 필름 보기", "Watch the 24s brand film")}
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <Link href="/brand-film" className="mk-film__teaser-thumb" aria-label={copy.filmPlay}>
          <img src={CREATOR_FILM.poster} width={1280} height={720} loading="lazy" decoding="async" alt="" />
          <span className="mk-film__teaser-badge" aria-hidden="true">00:24</span>
        </Link>
      </div>
    </section>
  );
}

/**
 * 24초 브랜드 필름 재생기와 네 장면 그림. 재생 전에는 영상을 불러오지 않는다.
 * 자막·'이 기능 열기'·다운로드는 재생 상자 안에 두고, 장면 그림은 상자를 접어도 남는다.
 */
export function CreatorBrandFilm(props: CreatorBrandFilmProps) {
  if (props.presentation === "link-card") {
    return <CreatorBrandFilmLinkCard copy={props.copy} hideHeading={props.hideHeading ?? false} />;
  }
  return <CreatorBrandFilmPlayer {...props} />;
}

function CreatorBrandFilmPlayer({ copy, locale, hideHeading = false, controllerRef, folded = false }: CreatorBrandFilmProps) {
  const bi = useBilingualLocalizer("domains.marketing.CreatorBrandFilm");
  const [open, setOpen] = useState(!folded);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [mode, setMode] = useState<FilmMode>("poster");
  const [loading, setLoading] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);
  const [captionsOn, setCaptionsOn] = useState(true);
  // 좁은 화면에서는 세로형(9:16) 에디션을 서빙한다. 재생 시작 시점에 고정해
  // 재생 중 뷰포트 변경으로 영상이 다시 준비되는 일을 막는다.
  const filmPortrait = useMediaQuery("(max-width: 720px)");
  const [playbackSrc, setPlaybackSrc] = useState<string | null>(null);
  const preparedMedia = useSeekableMediaAsset(playbackSrc, TOUR_VIDEO_MAX_BYTES, "video");
  const videoRef = useRef<HTMLVideoElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const downloadsRef = useRef<HTMLElement>(null);
  const openerRef = useRef<Element | null>(null);
  const arrival = useRef<"player" | "downloads" | null>(null);
  const posterRef = useRef<HTMLButtonElement>(null);
  const playbackRef = useRef<ReturnType<typeof createCreatorFilmPlayback> | null>(null);
  const requestedStart = useRef(0);
  const focusPlayer = useRef(false);
  const restorePosterFocus = useRef(false);
  const ui = bi(CREATOR_FILM_UI.ko, CREATOR_FILM_UI.en);

  const failPlayback = useCallback(() => {
    // 사라지는 컨트롤이 포커스를 가진 경우에만 포스터로 되돌린다.
    restorePosterFocus.current = focusPlayer.current || document.activeElement === videoRef.current;
    focusPlayer.current = false;
    setLoading(false);
    setPlaybackSrc(null);
    setMode("error");
  }, []);

  useEffect(() => {
    if (preparedMedia.error) failPlayback();
  }, [preparedMedia.error, failPlayback]);

  useEffect(() => {
    if (mode !== "playing") {
      if (restorePosterFocus.current) {
        posterRef.current?.focus({ preventScroll: true });
        restorePosterFocus.current = false;
      }
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    const controller = createCreatorFilmPlayback(video, { duration: CREATOR_FILM.duration, onFailure: failPlayback });
    playbackRef.current = controller;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") controller.pause();
    };
    document.addEventListener("visibilitychange", onVisibility);
    if (document.visibilityState !== "hidden") controller.seekAndPlay(requestedStart.current);
    if (focusPlayer.current) {
      video.focus({ preventScroll: true });
      focusPlayer.current = false;
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      controller.dispose();
      if (playbackRef.current === controller) playbackRef.current = null;
    };
  }, [mode, failPlayback]);

  // 자막 표시 여부는 <track>의 default가 아니라 textTracks 모드로 즉시 반영한다.
  useEffect(() => {
    const tracks = videoRef.current?.textTracks;
    if (!tracks) return;
    for (const track of Array.from(tracks)) track.mode = captionsOn ? "showing" : "hidden";
  }, [captionsOn, mode, preparedMedia.url]);

  /** 상자가 그려진 뒤 그 자리로 옮겨 간다. 재생할 때의 초점은 영상이 스스로 가져간다. */
  const arrive = () => {
    const panel = panelRef.current;
    if (!panel || !arrival.current) return;
    panel.scrollIntoView?.({ block: "start" });
    if (arrival.current === "downloads") downloadsRef.current?.focus({ preventScroll: true });
    arrival.current = null;
  };

  useEffect(arrive);

  const openPanel = (target: "player" | "downloads") => {
    if (!open) openerRef.current = document.activeElement;
    arrival.current = target;
    setOpen(true);
    arrive();
  };

  const syncChapter = (seconds: number) => {
    const chapter = creatorFilmChapterAt(seconds, CREATOR_FILM.chapters);
    setActiveChapter(chapter);
    const start = CREATOR_FILM.chapters[chapter] ?? 0;
    const end = CREATOR_FILM.chapters[chapter + 1] ?? CREATOR_FILM.duration;
    const progress = end > start ? Math.min(1, Math.max(0, (seconds - start) / (end - start))) : 0;
    sectionRef.current?.style.setProperty("--film-chapter-progress", progress.toFixed(3));
  };

  const playAt = (seconds: number, moveFocus = false) => {
    if (moveFocus) openPanel("player");
    requestedStart.current = seconds;
    focusPlayer.current = moveFocus;
    syncChapter(seconds);
    setLoading(!videoRef.current || videoRef.current.readyState < 3);
    if (mode === "playing") {
      playbackRef.current?.seekAndPlay(seconds);
      if (moveFocus) {
        videoRef.current?.focus({ preventScroll: true });
        focusPlayer.current = false;
      }
    } else {
      setPlaybackSrc(filmPortrait ? CREATOR_FILM.srcPortrait : CREATOR_FILM.src);
      setMode("playing");
    }
  };

  const showDownloads = () => {
    setDownloadsOpen(true);
    openPanel("downloads");
  };

  useImperativeHandle(controllerRef, () => ({
    playFrom: (seconds: number) => playAt(seconds, true),
    showDownloads,
  }));

  const closeFilm = () => {
    playbackRef.current?.pause();
    restorePosterFocus.current = true;
    setLoading(false);
    setPlaybackSrc(null);
    setMode("poster");
  };

  /** 상자를 접고, 열 때 누른 곳으로 초점을 돌려준다. */
  const foldFilm = () => {
    closeFilm();
    restorePosterFocus.current = false;
    setOpen(false);
    const opener = openerRef.current;
    const target = opener instanceof HTMLElement && opener !== document.body && opener.isConnected
      ? opener
      : sectionRef.current?.querySelector<HTMLElement>(".mk-film__chapters button");
    target?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const shortcut = productTourShortcut(event);
    if (!shortcut || !open) return;
    if (shortcut === "previous" || shortcut === "next") {
      const index = Math.min(CREATOR_FILM.chapters.length - 1, Math.max(0, activeChapter + (shortcut === "next" ? 1 : -1)));
      if (index === activeChapter) return;
      playAt(CREATOR_FILM.chapters[index] ?? 0);
    } else if (shortcut === "captions") {
      setCaptionsOn((current) => !current);
    } else {
      const video = videoRef.current;
      if (!video) return;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      else void video.requestFullscreen().catch(() => undefined);
    }
    event.preventDefault();
  };

  const playing = mode === "playing";
  const featureOpen = bi("이 기능 열기", "Open this feature");

  return (
    <section ref={sectionRef} className="mk-film-stage" id="creator-film" aria-labelledby="creator-film-title">
      <div className="mk-key-scope" role="presentation" onKeyDown={handleKeyDown}>
        <div className={hideHeading ? "sr-only" : "mk-film__heading"}>
          <h2 id="creator-film-title" className="mk-h2" tabIndex={-1}>{copy.filmTitle}</h2>
          <p className="mk-body">{copy.filmBody}</p>
        </div>

        {open ? (
          <div ref={panelRef} className="mk-film">
            <div className="mk-film__frame" data-film-orientation={filmPortrait ? "portrait" : "landscape"} aria-busy={playing && (loading || preparedMedia.loading)}>
              {playing ? (
                <video
                  id="creator-brand-video"
                  ref={videoRef}
                  src={preparedMedia.url ?? undefined}
                  controls
                  muted
                  playsInline
                  tabIndex={0}
                  preload="metadata"
                  poster={CREATOR_FILM.poster}
                  aria-label={copy.filmLabel}
                  onCanPlay={() => setLoading(false)}
                  onPlaying={() => setLoading(false)}
                  onSeeked={(event) => { setLoading(false); syncChapter(event.currentTarget.currentTime); }}
                  onWaiting={() => setLoading(true)}
                  onError={failPlayback}
                  onTimeUpdate={(event) => syncChapter(event.currentTarget.currentTime)}
                >
                  <track kind="captions" src={locale === "ko" ? CREATOR_FILM.captions : CREATOR_FILM.captionsEn} srcLang={locale} label={locale === "ko" ? "한국어" : "English"} default />
                </video>
              ) : (
                <button ref={posterRef} type="button" className="mk-film__poster" onClick={() => playAt(0, true)} aria-label={copy.filmPlay} data-testid="creator-film-play">
                  <img src={CREATOR_FILM.poster} width={1280} height={720} loading="lazy" alt="" />
                  <span className="mk-film__play" aria-hidden="true"><Play size={28} fill="currentColor" /></span>
                  <span className="mk-film__caption">
                    {bi("브랜드 필름 재생 · 00:24", "Play the brand film · 00:24")}
                  </span>
                </button>
              )}
            </div>

            <p className="mk-film__era">{bi("제작 당시 아트 디렉션 · 현재 브랜드 색과 달라요", "Original art direction · differs from the current brand colors")}</p>

            {playing && loading ? <p className="mk-film__status" role="status">{ui.loading}</p> : null}
            {mode === "error" ? (
              <p className="mk-film__error" role="alert">
                {copy.filmError}
                <button type="button" onClick={() => playAt(0, true)}><RotateCcw size={14} aria-hidden="true" />{copy.retry}</button>
              </p>
            ) : null}

            <div className="mk-film__toolbar">
              <button type="button" className="mk-film__tool" aria-pressed={captionsOn} onClick={() => setCaptionsOn((current) => !current)}>
                <Captions size={15} aria-hidden="true" />{bi("자막", "Captions")}
              </button>
              {playing ? <button type="button" className="mk-film__tool" onClick={closeFilm}>{copy.filmReset}</button> : null}
              <p className="mk-film__hint">{bi("← → 장면 이동 · F 전체화면 · C 자막", "← → scenes · F fullscreen · C captions")}</p>
              <button type="button" className="mk-film__tool" onClick={foldFilm}>
                <ChevronUp size={15} aria-hidden="true" />{bi("접기", "Fold")}
              </button>
            </div>

            <ul className="mk-film__features" aria-label={featureOpen}>
              {CREATOR_FILM_CHAPTER_LINKS.map((link, index) => (
                <li key={link.href}>
                  <Link href={link.href} className="mk-film__feature" aria-label={`${copy.chapterLabels[index]} — ${featureOpen}: ${bi(link.ko, link.en)}`}>
                    {bi(link.ko, link.en)}<ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>

            <div className="mk-film__details">
              <details>
                <summary>{copy.transcript}</summary>
                <p>{copy.transcriptBody}</p>
              </details>
              <details className="mk-film__downloads" open={downloadsOpen} onToggle={(event) => setDownloadsOpen(event.currentTarget.open)}>
                <summary ref={downloadsRef}>{ui.downloads}</summary>
                <div className="mk-film__download-grid">
                  {CREATOR_FILM_DOWNLOADS.map((film) => (
                    <a key={film.id} href={film.src} download={film.src.split("/").pop()}>
                      <span>{ui[film.id]} <ArrowDown size={16} aria-hidden="true" /></span>
                      <small>{film.ratio} · {film.size}</small>
                    </a>
                  ))}
                </div>
                <p>{ui.downloadNote}</p>
              </details>
            </div>
          </div>
        ) : null}

        <BrandFilmStoryboard
          label={copy.filmLabel}
          titles={copy.chapterLabels}
          activeChapter={playing ? activeChapter : null}
          onPlay={(seconds) => playAt(seconds, true)}
        />
      </div>
    </section>
  );
}
