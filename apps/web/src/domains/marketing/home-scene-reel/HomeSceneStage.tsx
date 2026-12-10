import { useEffect, useState } from "react";

import type { HomeSceneReelScene } from "./home-scene-reel-content";
import { HOME_STAGE_DESK_INNER, HOME_STAGE_DRAW_INNER } from "./stage/home-scene-stage-first.generated";
import "./home-scene-stage.css";

type StageSceneId = HomeSceneReelScene["id"];
type LateSceneId = Exclude<StageSceneId, "draw">;
type LateSceneMarkup = Readonly<Record<LateSceneId, string>>;

/**
 * 2~4장면은 방문자가 장면을 고르거나 재생을 누를 때 따로 받는다(홈 첫 화면 청크에는 책상과 1장면만 싣는다).
 * 받지 못하면 무대는 1장면 끝 그림에 머문다. 장식이라 페이지를 다시 불러오지는 않는다.
 */
function useLateSceneMarkup(needed: boolean): LateSceneMarkup | null {
  const [markup, setMarkup] = useState<LateSceneMarkup | null>(null);
  useEffect(() => {
    if (!needed) return;
    let alive = true;
    import("./stage/home-scene-stage-late.generated")
      .then((module) => { if (alive) setMarkup(module.HOME_STAGE_LATE_INNER); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [needed]);
  return markup;
}

function StageSvg({ id, state, markup, dialogue }: {
  readonly id: StageSceneId;
  readonly state: "active" | "backdrop" | "leaving";
  readonly markup: string;
  readonly dialogue?: StageDialogue;
}) {
  return (
    <svg
      className="home-reel-scene"
      data-scene={id}
      data-state={state}
      viewBox="0 0 1000 1000"
      overflow="visible"
      focusable="false"
      aria-hidden="true"
      // 생성기(scripts/generate-home-scene-stage.mjs)가 만든 고정 마크업이다. 사용자 입력은 들어가지 않는다.
      dangerouslySetInnerHTML={{ __html: localizeDialogue(markup, dialogue) }}
    />
  );
}

/** 무대 원고 속 대사(생성기는 한국어로 굽는다). 영어 화면에서는 같은 자리에 영어 대사를 넣는다. */
export interface StageDialogue {
  readonly go: string;
  readonly here: string;
}

function localizeDialogue(markup: string, dialogue: StageDialogue | undefined) {
  if (!dialogue) return markup;
  return markup.replace(">좋아, 간다!<", `>${dialogue.go}<`).replaceAll(">여기야!<", `>${dialogue.here}<`);
}

/** 나가는 장면이 사라지는 시간(CSS의 home-reel-scene-out과 같다). */
const LEAVING_MS = 160;

/**
 * 포인터로 장면을 바꾸면 나가는 장면을 끝 그림으로 잠깐 남겨 겹쳐 바꾼다. 키보드로 바꾸면 남기지 않는다.
 * 바뀐 그 렌더에서 바로 알아야 빈 프레임이 없으므로 이전 장면을 상태로 들고 렌더 중에 비교한다.
 */
function useLeavingScene(sceneId: StageSceneId, fade: boolean): StageSceneId | null {
  const [previous, setPrevious] = useState(sceneId);
  const [leaving, setLeaving] = useState<StageSceneId | null>(null);
  if (previous !== sceneId) {
    setPrevious(sceneId);
    setLeaving(fade ? previous : null);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), LEAVING_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  return leaving;
}

/**
 * 홈 히어로 배경의 원고 무대. 책상 위 원고 더미와 지금 장면 하나를 그린다(장식, 낭독하지 않음).
 * 움직임·멈춤·끝 프레임은 섹션의 data 속성을 CSS가 읽어 정하므로 여기서는 다시 렌더할 일이 없다.
 * 장면이 바뀌면 key로 SVG를 새로 마운트해 그리기가 처음부터 돈다.
 */
export function HomeSceneStage({ sceneId, preload, swap = "cut", dialogue }: {
  readonly sceneId: StageSceneId;
  readonly preload: boolean;
  readonly swap?: "fade" | "cut";
  readonly dialogue?: StageDialogue;
}) {
  const late = useLateSceneMarkup(preload || sceneId !== "draw");
  const lateMarkup = sceneId === "draw" ? null : late?.[sceneId] ?? null;
  const leaving = useLeavingScene(sceneId, swap === "fade");
  const leavingMarkup = leaving === "draw" ? HOME_STAGE_DRAW_INNER : leaving ? late?.[leaving] ?? null : null;

  return (
    <div className="home-reel-sheet" aria-hidden="true">
      <svg
        className="home-reel-desk"
        viewBox="0 0 1000 1000"
        overflow="visible"
        focusable="false"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: HOME_STAGE_DESK_INNER }}
      />
      {leaving && leavingMarkup && <StageSvg key={`leaving-${leaving}`} id={leaving} state="leaving" markup={leavingMarkup} dialogue={dialogue} />}
      {sceneId === "finish" && late && <StageSvg id="panel" state="backdrop" markup={late.panel} dialogue={dialogue} />}
      {lateMarkup
        ? <StageSvg key={sceneId} id={sceneId} state="active" markup={lateMarkup} dialogue={dialogue} />
        : sceneId === "draw"
          ? <StageSvg key="draw" id="draw" state="active" markup={HOME_STAGE_DRAW_INNER} dialogue={dialogue} />
          // 뒤 장면을 아직(또는 끝내) 받지 못했다: 1장면 끝 그림을 멈춘 채로 둔다.
          : <StageSvg key="draw-still" id="draw" state="backdrop" markup={HOME_STAGE_DRAW_INNER} dialogue={dialogue} />}
    </div>
  );
}
