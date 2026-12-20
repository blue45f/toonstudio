import { useEffect, useRef, useState } from "react";
import { useInRouterContext, useLocation } from "react-router-dom";

import { useAtelierMotion } from "./use-atelier-motion";

import { resolveSiteRouteVisual, type SiteRouteVisualBackdrop, type SiteRouteVisualKind } from "@/shared/lib/site-route-visual";

const PORTRAIT_MEDIA_QUERY = "(max-width: 767px) and (orientation: portrait)";

function usePortraitViewport(): boolean {
  const [portrait, setPortrait] = useState(() => (
    typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia(PORTRAIT_MEDIA_QUERY).matches
  ));
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(PORTRAIT_MEDIA_QUERY);
    const onChange = () => setPortrait(media.matches);
    onChange();
    if (typeof media.addEventListener === "function") media.addEventListener("change", onChange);
    else media.addListener?.(onChange);
    return () => {
      if (typeof media.removeEventListener === "function") media.removeEventListener("change", onChange);
      else media.removeListener?.(onChange);
    };
  }, []);
  return portrait;
}

function RouteAmbientBackdropLayer({
  backdrop,
  visualKind,
}: {
  backdrop?: SiteRouteVisualBackdrop;
  visualKind: SiteRouteVisualKind;
}) {
  const { hostRef, motionAllowed, running } = useAtelierMotion();
  const isPortrait = usePortraitViewport();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  const activeSrc = backdrop ? (isPortrait && backdrop.portraitSrc ? backdrop.portraitSrc : backdrop.src) : undefined;
  const activePoster = backdrop ? (isPortrait && backdrop.portraitPoster ? backdrop.portraitPoster : backdrop.poster) : undefined;

  useEffect(() => {
    setVideoReady(false);
    setVideoFailed(false);
    setPosterFailed(false);
  }, [activeSrc, activePoster]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !motionAllowed || videoFailed || !activeSrc) return;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      setVideoReady(true);
    }
    if (!running) {
      video.pause();
      return;
    }
    void video.play().catch(() => setVideoFailed(true));
    return () => {
      video.pause();
    };
  }, [activeSrc, motionAllowed, running, videoFailed]);

  if (!backdrop) return null;

  const showVideo = motionAllowed && !videoFailed;

  return (
    <div
      ref={hostRef}
      className="site-route-ambient"
      data-route-ambient={visualKind}
      data-orientation={isPortrait ? "portrait" : "landscape"}
      data-motion={showVideo ? "active" : "static"}
      data-running={running ? "true" : "false"}
      aria-hidden="true"
    >
      {activePoster && !posterFailed ? (
        <img
          className="site-route-ambient__poster"
          src={activePoster}
          alt=""
          width={isPortrait ? 720 : 1280}
          height={isPortrait ? 1280 : 720}
          decoding="async"
          draggable={false}
          onError={() => setPosterFailed(true)}
        />
      ) : null}
      {showVideo && activeSrc ? (
        <video
          ref={videoRef}
          className="site-route-ambient__video"
          src={activeSrc}
          poster={activePoster}
          muted
          loop
          playsInline
          preload="none"
          tabIndex={-1}
          aria-hidden="true"
          data-ready={videoReady ? "true" : "false"}
          onCanPlay={() => setVideoReady(true)}
          onError={() => setVideoFailed(true)}
        />
      ) : null}
      <span className="site-route-ambient__scrim" aria-hidden="true" />
    </div>
  );
}

function ActiveRouteAmbientVideo() {
  const { pathname } = useLocation();
  const profile = resolveSiteRouteVisual(pathname);
  return <RouteAmbientBackdropLayer backdrop={profile.backdrop} visualKind={profile.kind} />;
}

export default function SiteRouteAmbientVideo() {
  const inRouter = useInRouterContext();
  return inRouter ? <ActiveRouteAmbientVideo /> : null;
}
