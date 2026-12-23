/**
 * 구인 광장 8종 직군 아키타입 ↔ 가상 스튜디오 투명 배경 전신 크리에이터 일러스트(대기/작업 포즈) 단일 매핑.
 * - `PlazaAvatarFigure`는 CSS background-image(`[forced-colors:hidden]`)로 그려 무대 DOM에 `<img>`를 두지 않는다.
 * - `PlazaCastPortrait`·`PlazaStageTopBar`도 같은 정본 경로를 공유한다.
 */

import type { PlazaAvatarArchetypeId } from "../plaza-types";

export const PLAZA_CAST_IDLE_URL: Readonly<Record<PlazaAvatarArchetypeId, string>> = Object.freeze({
  "line-artist": "/assets/virtual-studio/studio-art-v11/cast/line-artist-idle.webp",
  "cgi-director": "/assets/virtual-studio/studio-art-v11/cast/cgi-director-idle.webp",
  colorist: "/assets/virtual-studio/studio-art-v11/cast/colorist-idle.webp",
  "chief-pd": "/assets/virtual-studio/studio-art-v11/cast/chief-pd-idle.webp",
  "story-writer": "/assets/virtual-studio/studio-art-v12/cast/story-writer-idle.webp",
  "action-mocap": "/assets/virtual-studio/studio-art-v12/cast/action-mocap-actor-idle.webp",
  "sound-letterer": "/assets/virtual-studio/studio-art-v12/cast/sound-letterer-idle.webp",
  "cat-mascot": "/assets/virtual-studio/studio-art-v12/cast/studio-cat-mascot-idle.webp",
});

export const PLAZA_CAST_WORK_URL: Readonly<Record<PlazaAvatarArchetypeId, string>> = Object.freeze({
  "line-artist": "/assets/virtual-studio/studio-art-v11/cast/line-artist-work.webp",
  "cgi-director": "/assets/virtual-studio/studio-art-v11/cast/cgi-director-work.webp",
  colorist: "/assets/virtual-studio/studio-art-v11/cast/colorist-work.webp",
  "chief-pd": "/assets/virtual-studio/studio-art-v11/cast/chief-pd-work.webp",
  "story-writer": "/assets/virtual-studio/studio-art-v12/cast/story-writer-work.webp",
  "action-mocap": "/assets/virtual-studio/studio-art-v12/cast/action-mocap-actor-work.webp",
  "sound-letterer": "/assets/virtual-studio/studio-art-v12/cast/sound-letterer-work.webp",
  "cat-mascot": "/assets/virtual-studio/studio-art-v12/cast/studio-cat-mascot-work.webp",
});
