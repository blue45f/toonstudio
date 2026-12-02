import { useEffect, useRef, useState } from "react";
import { useInRouterContext, useLocation } from "react-router-dom";

import { useAtelierMotion } from "./use-atelier-motion";

import { resolveSiteRouteVisual, type SiteRouteVisualBackdrop, type SiteRouteVisualKind } from "@/shared/lib/site-route-visual";

function RouteAmbientBackdropLayer({
  backdrop,
  visualKind,
}: {
  backdrop?: SiteRouteVisualBackdrop;
  visualKind: SiteRouteVisualKind;
}) {
  const { hostRef, motionAllowed, running } = useAtelierMotion();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  useEffect(() => {
    setVideoReady(false);
    setVideoFailed(false);
    setPosterFailed(false);
  }, [backdrop?.src, backdrop?.poster]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !motionAllowed || videoFailed || !backdrop) return;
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
  }, [backdrop, motionAllowed, running, videoFailed]);

  if (!backdrop) return null;

  const showVideo = motionAllowed && !videoFailed;

  return (
    <div
      ref={hostRef}
      className="site-route-ambient"
      data-route-ambient={visualKind}
      data-motion={showVideo ? "active" : "static"}
      data-running={running ? "true" : "false"}
      aria-hidden="true"
    >
      {backdrop.poster && !posterFailed ? (
        <img
          className="site-route-ambient__poster"
          src={backdrop.poster}
          alt=""
          width={1280}
          height={720}
          decoding="async"
          draggable={false}
          onError={() => setPosterFailed(true)}
        />
      ) : null}
      {showVideo ? (
        <video
          ref={videoRef}
          className="site-route-ambient__video"
          src={backdrop.src}
          poster={backdrop.poster}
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
