import { ArrowRight, Pause, Play } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";

import { useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { useAtelierMotion } from "@/shared/components/site-experience/use-atelier-motion";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { HomeQuickDrawBlockedNotice } from "../home-quick-draw/HomeQuickDrawBlockedNotice";
import { HOME_SCENE_REEL_SCENE_MS, HOME_SCENE_REEL_SCENES } from "./home-scene-reel-content";
import { HomeSceneStage } from "./HomeSceneStage";
import "./home-scene-reel.css";

const REEL_STYLE: CSSProperties & Record<`--${string}`, string> = {
  "--home-reel-scene-ms": `${HOME_SCENE_REEL_SCENE_MS}ms`,
};

/** 스크립트가 늦게 뜨거나 새 탭으로 열 때 주 행동이 가는 곳. */
const START_FALLBACK_HREF = "/create";

/**
 * 홈 첫 화면. 배경에는 직접 설계한 만화 원고 무대(잉크 획·컷·말풍선·집중선)가 장면 넷을 차례로
 * 그리고, 그 위에는 헤드라인 하나와 주 행동 하나만 둔다. 모션 감소·직접 고른 '차분히'에서는
 * 무대가 끝 그림으로 서 있고, 장면은 진행 막대를 눌러 직접 넘긴다.
 */
export function HomeSceneReelHero() {
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  // 주 행동은 탭 한 번에 새 웹툰 원고를 만들어 캔버스로 간다(마법사를 거치지 않는다).
  const quickDraw = useStudioQuickStartLink("webtoon");
  const quickDrawNoticeId = useId();
  // 첫 화면의 주 내용이라, 방문자가 고른 적 없는 기본 calm에서는 재생한다. 직접 고른 calm은 따른다.
  const { hostRef, running, motionAllowed, paused, setPaused } = useAtelierMotion({ honorDefaultCalm: false });
  const [index, setIndex] = useState(0);
  // 첫 마운트의 첫 장면만 반쯤 그려진 상태에서 시작한다(첫 화면이 비어 보이지 않게). 한 번 넘기면 끝.
  const [first, setFirst] = useState(true);
  const scenesRef = useRef<HTMLDivElement | null>(null);
  // 장면 막대 네 칸은 Tab 한 번에 지나가고 안에서는 방향키로 옮긴다. 초점이 밖에 있을 때는 지금 장면이 정지점이다.
  const [sceneFocusIndex, setSceneFocusIndex] = useState<number | null>(null);
  const sceneCount = HOME_SCENE_REEL_SCENES.length;
  const scene = HOME_SCENE_REEL_SCENES[index] ?? HOME_SCENE_REEL_SCENES[0];

  const goToScene = (nextIndex: number) => {
    if (nextIndex === index) return;
    setFirst(false);
    setIndex(nextIndex);
  };

  const moveSceneFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = sceneFocusIndex ?? index;
    const to = event.key === "ArrowRight" || event.key === "ArrowDown" ? (from + 1) % sceneCount
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (from - 1 + sceneCount) % sceneCount
        : event.key === "Home" ? 0
          : event.key === "End" ? sceneCount - 1
            : null;
    if (to === null) return;
    event.preventDefault();
    setSceneFocusIndex(to);
    scenesRef.current?.querySelectorAll<HTMLButtonElement>("button")[to]?.focus();
  };

  return (
    <div ref={hostRef} data-hero-motion="true" data-motion={running ? "playing" : "paused"}>
      <section
        className="home-reel"
        aria-labelledby="creator-hero-title"
        data-reel-running={running ? "true" : "false"}
        data-reel-auto={motionAllowed ? "true" : "false"}
        data-reel-scene={scene.id}
        data-reel-first={first && index === 0 ? "true" : "false"}
        style={REEL_STYLE}
      >
        <div className="home-reel__stage" aria-hidden="true">
          <HomeSceneStage sceneId={scene.id} />
        </div>

        <div className="home-reel__rail">
          <div
            ref={scenesRef}
            className="home-reel__scenes"
            role="toolbar"
            aria-orientation="horizontal"
            aria-label={bi("작업 장면", "Scenes")}
            onKeyDown={moveSceneFocus}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setSceneFocusIndex(null);
            }}
          >
            {HOME_SCENE_REEL_SCENES.map((item, itemIndex) => {
              const state = itemIndex < index ? "done" : itemIndex === index ? "active" : "todo";
              return (
                <button
                  key={item.id}
                  type="button"
                  className="home-reel__scene min-h-11"
                  data-state={state}
                  aria-current={state === "active" ? "true" : undefined}
                  tabIndex={itemIndex === (sceneFocusIndex ?? index) ? 0 : -1}
                  onFocus={() => setSceneFocusIndex(itemIndex)}
                  onClick={() => goToScene(itemIndex)}
                >
                  <span className="home-reel__bar" aria-hidden="true">
                    <span
                      className="home-reel__fill"
                      onAnimationEnd={state === "active" ? () => goToScene((index + 1) % sceneCount) : undefined}
                    />
                  </span>
                  <span className="home-reel__label">{bi(item.label.ko, item.label.en)}</span>
                </button>
              );
            })}
          </div>
          {motionAllowed && (
            <button
              type="button"
              className="home-reel__pause min-h-11 min-w-11"
              aria-pressed={paused}
              aria-label={bi("움직임 멈추기", "Pause motion")}
              onClick={() => setPaused((value) => !value)}
            >
              {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
            </button>
          )}
        </div>

        <div className="home-reel__copy">
          <h1 id="creator-hero-title" className="home-reel__title">
            <span className="home-reel__line"><span>{bi("웹툰의 첫 컷부터,", "Make your webtoon,")}</span></span>
            <span className="home-reel__line home-reel__line--accent"><span>{bi("내보내기까지.", "from sketch to export.")}</span></span>
          </h1>
          <p key={scene.id} className="home-reel__promise">{bi(scene.promise.ko, scene.promise.en)}</p>
          <div className="home-reel__actions">
            <Link
              className="home-reel__start min-h-11"
              href={START_FALLBACK_HREF}
              prefetch={false}
              aria-busy={quickDraw.state === "starting" ? true : undefined}
              aria-describedby={quickDraw.state === "blocked" ? quickDrawNoticeId : undefined}
              onClick={quickDraw.onClick}
              onMouseEnter={quickDraw.warm}
              onFocus={quickDraw.warm}
              onTouchStart={quickDraw.warm}
            >
              {bi("바로 그리기", "Start drawing")}
              <ArrowRight size={20} strokeWidth={2.4} aria-hidden="true" />
            </Link>
            <Link className="home-reel__browse min-h-11" href="/discover">
              {bi("작품 둘러보기", "Browse webtoons")}
            </Link>
          </div>
          {quickDraw.state === "blocked" && (
            <HomeQuickDrawBlockedNotice id={quickDrawNoticeId} className="home-reel__notice" />
          )}
        </div>

      </section>
    </div>
  );
}
