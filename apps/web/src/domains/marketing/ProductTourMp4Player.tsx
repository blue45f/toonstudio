import { resumeBgmForContext, suspendBgmForContext } from "@/shared/fx";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { AudioLines, LoaderCircle, Play, RotateCcw } from "lucide-react";
import type { KeyboardEvent, Ref } from "react";
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import { useSeekableMediaAsset } from "./use-seekable-media-asset";
import { TOUR_VIDEO_MAX_BYTES } from "./seekable-media-asset";
import { updateProductTourLocation } from "./product-tour-location";
import { clampCreatorFilmTime, creatorFilmChapterAt } from "./creator-film-playback";
import {
  PRODUCT_TOUR_MAX_AUTOMATIC_RECOVERIES,
  PRODUCT_TOUR_STALL_TIMEOUT_MS,
  canAutomaticallyRecoverProductTour,
  isExpectedMediaPlayRejection,
  productTourRecoveryLabel,
  productTourSourceForAttempt,
} from "./product-tour-media-recovery";
import { PRODUCT_TOUR, PRODUCT_TOUR_COPY, type ProductTourLocale } from "./product-tour-content";
import {
  ProductTourChapterRail,
  ProductTourKeyboardHint,
  ProductTourNowPanel,
  ProductTourPlayerHeading,
  ProductTourTranscript,
} from "./ProductTourChapters";
import {
  clampProductTourChapter,
  productTourChapterProgress,
  productTourShortcut,
  type ProductTourPlaybackController,
} from "./product-tour-playback";
import { useProductTourVoiceGuide } from "./use-product-tour-voice-guide";
import { useProductTourSpaceToggle } from "./use-product-tour-space-toggle";

import "./marketing-page.css";
import "./product-tour-player.css";

const TOUR_AUDIO_CONTEXT = "product-tour-video";
const CHAPTER_STARTS: readonly number[] = PRODUCT_TOUR.chapters.map((chapter) => chapter.start);

type PlayerPhase = "idle" | "loading" | "ready" | "recovering" | "failed";
type RecoveryReason = "decode" | "network" | "stall" | "online" | "manual";

function formatMegabytes(bytes: number): string {
  return `${Math.ceil(bytes / (1024 * 1024))} MB`;
}

function browserIsOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine;
}

interface ProductTourMp4PlayerProps {
  readonly locale: ProductTourLocale;
  readonly initialTime?: number;
  readonly fallbackNotice?: string;
  readonly autoPlayOnMount?: boolean;
  readonly controllerRef?: Ref<ProductTourPlaybackController>;
}

export function ProductTourMp4Player({
  locale,
  initialTime = 0,
  fallbackNotice = "",
  autoPlayOnMount = false,
  controllerRef,
}: ProductTourMp4PlayerProps) {
  const bi = useBilingualLocalizer("domains.marketing.ProductTourPlayer");
  const copy = bi(PRODUCT_TOUR_COPY.ko, PRODUCT_TOUR_COPY.en);
  const chapterStarts = CHAPTER_STARTS;
  const initialPosition = clampCreatorFilmTime(initialTime, PRODUCT_TOUR.duration);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const playRequestVersionRef = useRef(0);
  const stallTimerRef = useRef<number | null>(null);
  const requestedStartRef = useRef(initialPosition);
  const resumeAfterLoadRef = useRef(autoPlayOnMount);
  const recoveryCountRef = useRef(0);
  const recoveryBaselineRef = useRef(initialPosition);
  const recoveringRef = useRef(false);
  const waitingForOnlineRef = useRef(false);
  const lastPlaybackTimeRef = useRef(initialPosition);
  const mountedRef = useRef(autoPlayOnMount);
  const [activeChapter, setActiveChapter] = useState(() => creatorFilmChapterAt(initialPosition, chapterStarts));
  const [mounted, setMounted] = useState(autoPlayOnMount);
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const [phase, setPhase] = useState<PlayerPhase>(autoPlayOnMount ? "loading" : "idle");
  const [recoveryDetail, setRecoveryDetail] = useState("");
  const {
    supported: voiceGuideSupported,
    speaking: voiceGuideSpeaking,
    error: voiceGuideError,
    toggle: toggleVoiceGuide,
    stop: stopVoiceGuide,
  } = useProductTourVoiceGuide(locale, activeChapter);
  const source = useMemo(
    () => productTourSourceForAttempt(PRODUCT_TOUR.src, sourceAttempt),
    [sourceAttempt],
  );

  const preparedMedia = useSeekableMediaAsset(mounted ? source : null, TOUR_VIDEO_MAX_BYTES, "video");

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current === null) return;
    window.clearTimeout(stallTimerRef.current);
    stallTimerRef.current = null;
  }, []);

  const releaseSiteMusic = useCallback(() => {
    resumeBgmForContext(TOUR_AUDIO_CONTEXT);
  }, []);

  const failPlayback = useCallback(() => {
    clearStallTimer();
    recoveringRef.current = false;
    waitingForOnlineRef.current = false;
    resumeAfterLoadRef.current = false;
    setPhase("failed");
    releaseSiteMusic();
  }, [clearStallTimer, releaseSiteMusic]);

  const recoverPlayback = useCallback((reason: RecoveryReason) => {
    if (!mountedRef.current || recoveringRef.current) return;
    const video = videoRef.current;
    const currentTime = video
      && video.readyState >= HTMLMediaElement.HAVE_METADATA
      && Number.isFinite(video.currentTime)
      ? video.currentTime
      : requestedStartRef.current;
    requestedStartRef.current = currentTime;
    recoveryBaselineRef.current = currentTime;
    resumeAfterLoadRef.current = resumeAfterLoadRef.current
      || Boolean(video && !video.paused && !video.ended);
    clearStallTimer();

    if (!browserIsOnline()) {
      recoveringRef.current = true;
      waitingForOnlineRef.current = true;
      setRecoveryDetail(bi(
        "인터넷 연결을 기다리고 있습니다. 연결되면 현재 위치에서 자동으로 이어집니다.",
        "Waiting for the network. Playback will resume from the current position when it returns.",
      ));
      setPhase("recovering");
      return;
    }

    if (!canAutomaticallyRecoverProductTour(recoveryCountRef.current, true)) {
      failPlayback();
      return;
    }

    recoveryCountRef.current += 1;
    recoveringRef.current = true;
    waitingForOnlineRef.current = false;
    setRecoveryDetail(`${productTourRecoveryLabel(reason, locale)} ${recoveryCountRef.current}/${PRODUCT_TOUR_MAX_AUTOMATIC_RECOVERIES}`);
    setPhase("recovering");
    setSourceAttempt((attempt) => attempt + 1);
  }, [bi, clearStallTimer, failPlayback, locale]);

  const playFrom = useCallback((video: HTMLVideoElement, seconds: number, autoplay: boolean) => {
    const requestVersion = ++playRequestVersionRef.current;
    requestedStartRef.current = seconds;
    resumeAfterLoadRef.current = autoplay;
    if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
      setPhase("loading");
      // 최신 목표만 보관한다. load()를 반복하면 앞선 메타데이터 요청이 계속 중단된다.
      return;
    }

    try {
      video.currentTime = clampCreatorFilmTime(seconds, video.duration || PRODUCT_TOUR.duration);
    } catch {
      recoveringRef.current = false;
      recoverPlayback("decode");
      return;
    }

    if (!autoplay) {
      video.pause();
      setPhase("ready");
      return;
    }

    setPhase(video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ? "loading" : "ready");
    void Promise.resolve(video.play()).catch((reason: unknown) => {
      if (!mountedRef.current || requestVersion !== playRequestVersionRef.current || videoRef.current !== video) return;
      if (isExpectedMediaPlayRejection(reason)) {
        setPhase("ready");
        return;
      }
      recoveringRef.current = false;
      recoverPlayback("decode");
    });
  }, [recoverPlayback]);

  useEffect(() => {
    mountedRef.current = mounted;
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;
    recoveringRef.current = false;
  }, [mounted, sourceAttempt]);

  useEffect(() => {
    const handleOnline = () => {
      if (!waitingForOnlineRef.current) return;
      waitingForOnlineRef.current = false;
      recoveringRef.current = false;
      recoverPlayback("online");
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [recoverPlayback]);

  useEffect(() => () => {
    playRequestVersionRef.current += 1;
    mountedRef.current = false;
    clearStallTimer();
    videoRef.current?.pause();
    releaseSiteMusic();
  }, [clearStallTimer, releaseSiteMusic]);

  const armStallRecovery = useCallback((video: HTMLVideoElement) => {
    if (video.paused || video.ended || recoveringRef.current) return;
    clearStallTimer();
    setPhase("loading");
    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = null;
      if (videoRef.current !== video || video.paused || video.ended) return;
      if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
      recoverPlayback("stall");
    }, PRODUCT_TOUR_STALL_TIMEOUT_MS);
  }, [clearStallTimer, recoverPlayback]);

  /** 챕터 진행률은 렌더 없이 CSS 변수로만 갱신한다. */
  const paintProgress = (seconds: number) => {
    sectionRef.current?.style.setProperty(
      "--pt-chapter-progress",
      productTourChapterProgress(seconds, creatorFilmChapterAt(seconds, chapterStarts)).toFixed(3),
    );
  };

  const seekTo = (requested: number, autoplay = true) => {
    const seconds = clampCreatorFilmTime(requested, PRODUCT_TOUR.duration);
    playRequestVersionRef.current += 1;
    clearStallTimer();
    stopVoiceGuide();
    updateProductTourLocation(seconds);
    requestedStartRef.current = seconds;
    resumeAfterLoadRef.current = autoplay;
    recoveryCountRef.current = 0;
    recoveryBaselineRef.current = seconds;
    waitingForOnlineRef.current = false;
    recoveringRef.current = false;
    setRecoveryDetail("");
    setActiveChapter(creatorFilmChapterAt(seconds, chapterStarts));
    paintProgress(seconds);

    if (!mounted) {
      mountedRef.current = true;
      setPhase("loading");
      setMounted(true);
      return;
    }

    if (phase === "failed") {
      recoveringRef.current = true;
      setRecoveryDetail(productTourRecoveryLabel("manual", locale));
      setPhase("recovering");
      setSourceAttempt((attempt) => attempt + 1);
      return;
    }

    const video = videoRef.current;
    if (video) playFrom(video, seconds, autoplay);
  };

  const retry = () => {
    playRequestVersionRef.current += 1;
    const video = videoRef.current;
    requestedStartRef.current = video && video.readyState >= HTMLMediaElement.HAVE_METADATA && Number.isFinite(video.currentTime)
      ? video.currentTime
      : requestedStartRef.current;
    resumeAfterLoadRef.current = true;
    recoveryCountRef.current = 0;
    recoveryBaselineRef.current = requestedStartRef.current;
    waitingForOnlineRef.current = false;
    recoveringRef.current = true;
    setRecoveryDetail(productTourRecoveryLabel("manual", locale));
    setPhase("recovering");
    if (!mounted) {
      mountedRef.current = true;
      setMounted(true);
    } else {
      setSourceAttempt((attempt) => attempt + 1);
    }
  };

  useEffect(() => {
    if (!preparedMedia.error) return;
    failPlayback();
  }, [preparedMedia.error, failPlayback]);

  const handleLoadedMetadata = (video: HTMLVideoElement) => {
    recoveringRef.current = false;
    clearStallTimer();
    playFrom(video, requestedStartRef.current, resumeAfterLoadRef.current);
  };

  const handleTimeUpdate = (video: HTMLVideoElement) => {
    if (video.readyState < HTMLMediaElement.HAVE_METADATA || video.seeking) return;
    const currentTime = video.currentTime;
    if (video.duration > PRODUCT_TOUR.duration && currentTime >= PRODUCT_TOUR.duration) {
      // 호환 MP4 본편(558초)은 페이지 타임라인(292초)보다 길다. 챕터·대본·진행률이
      // 모두 292초 기준이므로 292초에서 멈춰 투어 종료 상태로 만든다. 292초 뒤
      // 구간은 558초 원본의 뒷부분이라 페이지 대본·챕터와 맞지 않는다.
      requestedStartRef.current = PRODUCT_TOUR.duration;
      setActiveChapter(creatorFilmChapterAt(PRODUCT_TOUR.duration, chapterStarts));
      paintProgress(PRODUCT_TOUR.duration);
      video.pause();
      return;
    }
    requestedStartRef.current = currentTime;
    setActiveChapter(creatorFilmChapterAt(currentTime, chapterStarts));
    paintProgress(currentTime);
    if (currentTime > lastPlaybackTimeRef.current + 0.05) clearStallTimer();
    lastPlaybackTimeRef.current = currentTime;
    if (
      recoveryCountRef.current > 0
      && currentTime >= recoveryBaselineRef.current + 30
    ) {
      recoveryCountRef.current = 0;
    }
  };

  useImperativeHandle(controllerRef, () => ({ playFrom: (seconds: number) => seekTo(seconds) }));

  /** Space 토글: 마운트 전이면 현재 위치에서 시작하고, 이후에는 영상 요소의 실제 상태로 토글한다. */
  const togglePlayPause = () => {
    const video = videoRef.current;
    if (!mounted || !video) {
      seekTo(requestedStartRef.current);
      return;
    }
    if (video.paused || video.ended) {
      const current = Number.isFinite(video.currentTime) ? video.currentTime : requestedStartRef.current;
      playFrom(video, video.ended ? 0 : current, true);
    } else {
      video.pause();
    }
  };

  useProductTourSpaceToggle({ sectionRef, togglePlayPause, active: mounted });

  const toggleCaptions = () => {
    const tracks = videoRef.current?.textTracks;
    if (!tracks) return;
    const showing = Array.from(tracks).some((track) => track.mode === "showing");
    for (const track of Array.from(tracks)) {
      track.mode = !showing && track.language === locale ? "showing" : "disabled";
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const shortcut = productTourShortcut(event);
    if (!shortcut) return;
    if (shortcut === "previous" || shortcut === "next") {
      const index = clampProductTourChapter(activeChapter + (shortcut === "next" ? 1 : -1));
      const chapter = PRODUCT_TOUR.chapters[index];
      if (!chapter || index === activeChapter) return;
      seekTo(chapter.start);
    } else if (shortcut === "fullscreen") {
      const video = videoRef.current;
      if (!video) return;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      else void video.requestFullscreen().catch(() => undefined);
    } else {
      toggleCaptions();
    }
    event.preventDefault();
  };

  const loading = preparedMedia.loading || phase === "loading" || phase === "recovering";
  const loadingMessage = phase === "recovering"
    ? recoveryDetail
    : bi("중간 탐색이 가능한 영상으로 준비 중 · 첫 재생 시 본편 파일을 준비합니다", "Preparing a seekable video · The film is prepared on first playback");
  const downloadSize = formatMegabytes(PRODUCT_TOUR.bytes);

  return (
    <section
      ref={sectionRef}
      className="product-tour-player mk-shell"
      id="product-tour-video"
      aria-labelledby="product-tour-video-title"
      data-player-engine="mp4"
      data-player-phase={preparedMedia.loading ? "loading" : phase}
      data-current-time={requestedStartRef.current}
    >
      <div className="mk-key-scope" role="presentation" onKeyDown={handleKeyDown}>
        <ProductTourPlayerHeading />

        <div className="product-tour-player__layout">
          <div className="product-tour-player__main">
            <div className="product-tour-player__screen" role="group" aria-label={copy.videoTitle} tabIndex={-1} aria-busy={loading || undefined}>
              {fallbackNotice ? (
                <div className="product-tour-player__fallback-notice" role="status">
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>{bi("Remotion 대신 호환 MP4로 이어서 재생합니다.", "Continuing with compatible MP4 playback instead of Remotion.")}</span>
                </div>
              ) : null}
              {mounted ? (
                <video
                  key={source}
                  ref={videoRef}
                  src={preparedMedia.url ?? undefined}
                  poster={PRODUCT_TOUR.poster}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label={copy.videoTitle}
                  onLoadedMetadata={(event) => handleLoadedMetadata(event.currentTarget)}
                  onPlay={(event) => {
                    stopVoiceGuide();
                    resumeAfterLoadRef.current = true;
                    suspendBgmForContext(TOUR_AUDIO_CONTEXT);
                    setPhase(event.currentTarget.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ? "loading" : "ready");
                  }}
                  onPlaying={() => {
                    clearStallTimer();
                    recoveringRef.current = false;
                    waitingForOnlineRef.current = false;
                    setRecoveryDetail("");
                    setPhase("ready");
                    suspendBgmForContext(TOUR_AUDIO_CONTEXT);
                  }}
                  onPause={(event) => {
                    if (recoveringRef.current || waitingForOnlineRef.current || event.currentTarget.readyState < HTMLMediaElement.HAVE_METADATA) return;
                    playRequestVersionRef.current += 1;
                    resumeAfterLoadRef.current = false;
                    clearStallTimer();
                    releaseSiteMusic();
                    if (phase !== "failed") setPhase("ready");
                  }}
                  onEnded={() => {
                    resumeAfterLoadRef.current = false;
                    recoveryCountRef.current = 0;
                    clearStallTimer();
                    releaseSiteMusic();
                    setPhase("ready");
                  }}
                  onCanPlay={() => {
                    clearStallTimer();
                    if (phase === "loading") setPhase("ready");
                  }}
                  onSeeked={(event) => {
                    requestedStartRef.current = event.currentTarget.currentTime;
                    setActiveChapter(creatorFilmChapterAt(event.currentTarget.currentTime, chapterStarts));
                    paintProgress(event.currentTarget.currentTime);
                    clearStallTimer();
                    if (phase === "loading") setPhase("ready");
                  }}
                  onWaiting={(event) => armStallRecovery(event.currentTarget)}
                  onStalled={(event) => armStallRecovery(event.currentTarget)}
                  onError={(event) => {
                    recoveringRef.current = false;
                    recoverPlayback(event.currentTarget.error?.code === 2 ? "network" : "decode");
                  }}
                  onTimeUpdate={(event) => handleTimeUpdate(event.currentTarget)}
                >
                  <track kind="captions" src={PRODUCT_TOUR.captionsKo} srcLang="ko" label="한국어" default={locale === "ko"} />
                  <track kind="captions" src={PRODUCT_TOUR.captionsEn} srcLang="en" label="English" default={locale === "en"} />
                </video>
              ) : (
                <button type="button" className="product-tour-player__poster" onClick={() => seekTo(initialPosition)} aria-label={copy.watch}>
                  <img src={PRODUCT_TOUR.poster} width={1280} height={720} alt="" decoding="async" />
                  <span className="product-tour-player__poster-disc"><Play size={26} fill="currentColor" aria-hidden="true" /></span>
                  <strong>{copy.watch}</strong>
                  <small>{bi(
                    `재생할 때만 약 ${downloadSize}의 내레이션·BGM 포함 본편을 불러옵니다`,
                    `The ${downloadSize} narrated film loads only after you press play`,
                  )}</small>
                </button>
              )}
              {loading && (
                <div className="product-tour-player__status" role="status" aria-live="polite">
                  <LoaderCircle size={22} aria-hidden="true" />{loadingMessage}
                </div>
              )}
              {phase === "failed" && (
                <div className="product-tour-player__error" role="alert">
                  <strong>{bi("영상을 안정적으로 이어 재생하지 못했습니다.", "Playback could not be recovered reliably.")}</strong>
                  <p>{bi(
                    "파일 준비 또는 재생 복구에 실패했습니다. 현재 위치에서 다시 시도하거나 아래 대본·제품 화면으로 이어갈 수 있습니다.",
                    "Media preparation or playback recovery failed. Retry from the current position, or continue with the transcript and product screens below.",
                  )}</p>
                  <button type="button" onClick={retry}><RotateCcw size={15} aria-hidden="true" />{bi("현재 위치에서 다시 시도", "Retry from here")}</button>
                </div>
              )}
            </div>

            <div className="product-tour-player__mix" role="group" aria-label={bi("제품 투어 음성 안내", "Product tour voice guide")}>
              <p className="product-tour-player__mix-note">{bi("호환 MP4는 내레이션과 BGM이 합쳐진 영상입니다. 음량·자막·중간 이동은 영상 컨트롤로 조작하세요.", "The compatible MP4 combines narration and music. Use the video controls for volume, captions and seeking.")}</p>
              <button
                type="button"
                className="product-tour-player__mix-button"
                aria-pressed={voiceGuideSpeaking}
                disabled={!voiceGuideSupported}
                onClick={() => {
                  videoRef.current?.pause();
                  toggleVoiceGuide();
                }}
              >
                <AudioLines size={15} aria-hidden="true" />
                {voiceGuideSpeaking ? bi("챕터 안내 정지", "Stop chapter guide") : bi("현재 챕터 음성 안내", "Read current chapter")}
              </button>
            </div>
            {voiceGuideError ? <p className="product-tour-player__voice-guide-status" role="alert">{voiceGuideError}</p> : null}
            <ProductTourKeyboardHint />
            <ProductTourNowPanel activeChapter={activeChapter} onSeek={(seconds) => seekTo(seconds)} />
          </div>

          <ProductTourChapterRail activeChapter={activeChapter} onSeek={(seconds) => seekTo(seconds)} />
        </div>

        <ProductTourTranscript onSeek={(seconds) => seekTo(seconds)} />
      </div>
    </section>
  );
}
