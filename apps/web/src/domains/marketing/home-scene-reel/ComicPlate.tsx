import { useState } from "react";
import type { ReactNode } from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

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
        {printed === scene && scene !== "draw" ? <ManuscriptMarks key={scene} scene={scene} /> : null}
        <svg className="comic-plate__trim" aria-hidden="true" focusable="false" viewBox="0 0 300 200" preserveAspectRatio="none">
          <path d="M0-6V-1M-6 0H-1M301 0H306M300-1V-6M300 201V206M301 200H306M-6 200H-1M0 201V206" />
        </svg>
      </div>
    </div>
  );
}

/** 원화의 768 × 512 좌표에 맞춘 말풍선, 교정선, 마감 수첩. 같은 내용은 각 장면 버튼의 설명으로도 읽힌다. */
function ManuscriptMarks({ scene }: { readonly scene: Exclude<Scene, "draw"> }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeSceneReelHero");
  return (
    <svg
      className="comic-plate__marks"
      data-marks={scene}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 768 512"
    >
      {scene === "panel" ? (
        <g className="plate-balloon">
          <path
            d="M32 38L67 45L79 20L105 39L148 19L153 40L209 27L198 54L253 69L215 86L233 120L178 111L161 136L135 120L110 175L110 122L62 137L68 113L20 110L40 83L12 64L50 57Z"
            fill="var(--folio-sheet)" stroke="var(--folio-print)" strokeWidth="5" strokeLinejoin="round"
          />
          <text x="128" y="93" fontSize="33" textAnchor="middle">{bi("내 원고!", "My pages!")}</text>
        </g>
      ) : scene === "story" ? (
        <g className="plate-proof">
          <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
            <path className="plate-proof__circle" pathLength="1" d="M702 106C617 55 538 156 605 205C686 257 784 148 699 102Q677 89 647 88" />
            <path d="M560 275Q599 268 624 220M606 223L625 217L627 237" />
          </g>
          <g transform="rotate(-5 570 318)">
            <path d="M459 293L709 290L703 350L453 355Z" fill="var(--folio-sheet)" />
            <text x="580" y="333" fontSize="33" textAnchor="middle">{bi("조금 더 크게!", "A bit bigger!")}</text>
          </g>
        </g>
      ) : (
        <g className="plate-plan">
          <g transform="rotate(-5 147 404)">
            <path d="M20 338L278 333L275 482L17 485Z" fill="var(--folio-print)" />
            <path d="M16 332L272 327L269 476L13 479Z" fill="var(--folio-sheet)" />
            <path d="M82 316L202 312L198 340L85 345Z" fill="var(--folio-signal)" />
            <path d="M32 407L250 403" stroke="var(--folio-print)" opacity=".36" strokeWidth="2" />
            <path d="M33 452L244 448" stroke="var(--folio-signal)" opacity=".45" strokeWidth="18" />
            <text x="33" y="389" fontSize="29">{bi("1화   검수 완료", "Ep 1   Reviewed")}</text>
            <text x="33" y="451" fontSize="30">{bi("2화   금요일 마감", "Ep 2   Due Fri")}</text>
          </g>
        </g>
      )}
    </svg>
  );
}
