import { useState } from "react";
import type { ReactNode } from "react";

import type { HomeSceneReelScene } from "./home-scene-reel-content";

type Scene = HomeSceneReelScene["id"];

const PRINTS: Readonly<Record<Scene, string>> = {
  draw: "courier",
  panel: "chase",
  story: "storyboard",
  finish: "sunset",
};

/**
 * 한 장만 요청한다. 같은 img의 원본을 교체하면 다음 컷이 디코딩될 때까지
 * 브라우저가 이전 컷을 유지한다. 통신을 아끼는 환경에서는 인라인 원고만 쓴다.
 */
export function ComicPlate({ scene, compact, onUnavailable, children }: {
  readonly scene: Scene;
  readonly compact: boolean;
  readonly onUnavailable: (id: Scene) => void;
  readonly children: ReactNode;
}) {
  const [printed, setPrinted] = useState<Scene | null>(null);
  if (compact) return children;
  const path = `/brand/ink-tide/${PRINTS[scene]}`;
  return (
    <div className="comic-plate" data-plate={scene} data-printed={printed === scene}>
      <div className="comic-plate__paper">
        <picture>
          <source media="(max-width: 480px)" srcSet={`${path}-small.jpg`} />
          <img
            className="comic-plate__art"
            src={`${path}.jpg`}
            srcSet={`${path}-small.jpg 768w, ${path}.jpg 1536w`}
            sizes="(max-width: 767px) 94vw, (max-width: 1536px) 55vw, 810px"
            width={1536}
            height={1024}
            alt=""
            draggable={false}
            decoding="async"
            fetchPriority={scene === "draw" ? "high" : "auto"}
            onLoad={() => setPrinted(scene)}
            onError={() => onUnavailable(scene)}
          />
        </picture>
        <svg className="comic-plate__trim" aria-hidden="true" focusable="false" viewBox="0 0 300 200" preserveAspectRatio="none">
          <path d="M0-6V-1M-6 0H-1M301 0H306M300-1V-6M300 201V206M301 200H306M-6 200H-1M0 201V206" />
        </svg>
      </div>
    </div>
  );
}
