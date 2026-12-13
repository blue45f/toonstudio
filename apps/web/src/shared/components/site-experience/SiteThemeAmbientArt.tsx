import { Suspense, useEffect, useRef, useState } from "react";

import { illustratedArtworkSource } from "./site-illustrated-art";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useTheme } from "@/shared/lib/theme";
import { getThemeSceneAsset } from "@/shared/lib/theme-scene-assets";

import "./site-theme-choreography.css";

const THEME_MOTIF_PANELS = [1, 2, 3] as const;

const SiteRouteAmbientVideo = lazyRetry(
  () => import("./RouteAmbientBackdropLayer").catch(() => ({ default: () => null })),
  "SiteRouteAmbientVideo",
);

export default function SiteThemeAmbientArt() {
  const resolvedTheme = useTheme((state) => state.resolvedTheme);
  const scene = getThemeSceneAsset(resolvedTheme);
  const [illustratedFailed, setIllustratedFailed] = useState(false);
  const [sceneFailedSrc, setSceneFailedSrc] = useState<string | null>(null);
  const [motifFailedSrc, setMotifFailedSrc] = useState<string | null>(null);
  const illustrated = resolvedTheme === "starlight" && !illustratedFailed;
  const sceneSource = illustrated ? illustratedArtworkSource("hero") : scene.src;

  const [displayedSceneSrc, setDisplayedSceneSrc] = useState(sceneSource);
  const [outgoingSceneSrc, setOutgoingSceneSrc] = useState<string | null>(null);
  const activeSceneSrcRef = useRef(sceneSource);

  useEffect(() => {
    if (sceneSource === activeSceneSrcRef.current) return;
    let cancelled = false;
    let clearTimer: number | undefined;
    const commit = () => {
      if (cancelled) return;
      const previous = activeSceneSrcRef.current;
      activeSceneSrcRef.current = sceneSource;
      setOutgoingSceneSrc(previous);
      setDisplayedSceneSrc(sceneSource);
      clearTimer = window.setTimeout(() => {
        setOutgoingSceneSrc((current) => (current === previous ? null : current));
      }, 240);
    };

    if (typeof Image === "undefined") {
      commit();
      return () => {
        cancelled = true;
        if (clearTimer !== undefined) window.clearTimeout(clearTimer);
      };
    }

    const preload = new Image();
    preload.src = sceneSource;
    if (typeof preload.decode === "function") {
      void preload.decode().catch(() => undefined).then(commit);
    } else {
      commit();
    }

    return () => {
      cancelled = true;
      if (clearTimer !== undefined) window.clearTimeout(clearTimer);
    };
  }, [sceneSource]);

  if (resolvedTheme === "contrast") return null;

  return (
    <div
      className="site-experience-ambient"
      aria-hidden="true"
      data-theme-scene={scene.id}
      data-theme-motion={scene.motion}
      data-artwork-collection={illustrated ? "illustrated-20260928" : "theme-scenes"}
    >
      <Suspense fallback={null}>
        <SiteRouteAmbientVideo />
      </Suspense>
      {outgoingSceneSrc && sceneFailedSrc !== outgoingSceneSrc ? (
        <img
          className="site-theme-scene-outgoing"
          src={outgoingSceneSrc}
          width={1200}
          height={800}
          decoding="async"
          alt=""
          data-theme-scene={scene.id}
          draggable={false}
          onError={() => setOutgoingSceneSrc(null)}
        />
      ) : null}
      {displayedSceneSrc && sceneFailedSrc !== displayedSceneSrc ? (
        <img
          className="site-theme-scene"
          src={displayedSceneSrc}
          onError={() => {
            if (illustrated) setIllustratedFailed(true);
            else setSceneFailedSrc(displayedSceneSrc);
          }}
          width={1200}
          height={800}
          decoding="async"
          alt=""
          data-theme-scene={scene.id}
          draggable={false}
        />
      ) : null}
      {scene.motifSrc && motifFailedSrc !== scene.motifSrc ? (
        <div className="site-theme-mosaic" data-theme-mosaic={scene.id}>
          {THEME_MOTIF_PANELS.map((panel) => (
            <span className="site-theme-mosaic__panel" data-panel={panel} key={panel}>
              <img
                className="site-theme-mosaic__strip"
                src={scene.motifSrc}
                width={1200}
                height={400}
                decoding="async"
                alt=""
                draggable={false}
                onError={() => setMotifFailedSrc(scene.motifSrc)}
              />
            </span>
          ))}
        </div>
      ) : null}
      <span className="site-theme-art site-theme-art--ribbon"><i /><i /><i /></span>
      <span className="site-theme-art site-theme-art--petals"><i /><i /><i /><i /><i /><i /></span>
      <span className="site-theme-art site-theme-art--orbit"><i /><i /><i /></span>
      <span className="site-theme-art site-theme-art--paper"><i /><i /><i /></span>
      <span className="site-theme-art site-theme-art--ink"><i /><i /></span>
      <svg className="site-theme-art site-theme-art--constellation" viewBox="0 0 520 300" preserveAspectRatio="none">
        <path d="M38 206 126 92l91 73 84-121 85 109 96-76" />
        <path d="m126 92 51-49 40 122 93 69 76-81" />
        <g><circle cx="38" cy="206" r="3" /><circle cx="126" cy="92" r="4" /><circle cx="177" cy="43" r="3" /><circle cx="217" cy="165" r="5" /><circle cx="301" cy="44" r="4" /><circle cx="310" cy="234" r="3" /><circle cx="386" cy="153" r="5" /><circle cx="482" cy="77" r="3" /></g>
      </svg>
    </div>
  );
}
