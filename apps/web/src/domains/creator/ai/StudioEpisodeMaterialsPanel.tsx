import { NotebookPen } from "lucide-react";
import type { ReactElement } from "react";

import { EPISODE_MATERIALS } from "./assist/assist-episode-materials";
import { StudioEpisodeAiPanel, type EpisodeAiPanelActions, type EpisodeAiPanelCopy } from "./StudioEpisodeAiPanel";

const COPY: EpisodeAiPanelCopy = {
  title: ["이 화로 만들기", "Make from this episode"],
  intro: [
    "대본 글을 읽고 작품을 알리는 글이나 그림, 3D, 음악, 영상 AI에 붙여 넣을 설명을 써요. 복사한 글은 쓰기 전에 한 번 읽어 보세요. 그림이나 음악을 직접 만들지는 않아요.",
    "Reads your script and writes text to promote it, or prompts to paste into an image, 3D, music or video AI. Copy what you need and read it over before you use it. It does not make the pictures or music.",
  ],
  run: ["AI로 이 글 만들기", "Make this with AI"],
  runAgain: ["AI로 다시 만들기", "Make this again with AI"],
  stop: ["만들기 멈추기", "Stop"],
  running: ["‘{item}’ 쓰는 중이에요…", "Writing “{item}”…"],
  stopped: ["‘{item}’ 쓰기를 멈췄어요.", "Stopped writing “{item}”."],
  failed: ["‘{item}’ 쓰기를 마치지 못했어요.", "Could not finish “{item}”."],
  finished: ["‘{item}’ 쓰기를 마쳤어요.", "Finished “{item}”."],
  signIn: [
    "로그인하면 무료 AI로 만들 수 있어요. 로그인하면서 화면이 새로 열리면 콘티 대본이 사라지니, 대본을 먼저 복사해 두세요.",
    "Sign in to make this with the free AI. Signing in can reload the page and clear this script, so copy it first.",
  ],
  noCards: ["AI 답에 만든 글이 없어요.", "The AI reply had no text to use."],
};

const GROUPS = [{ label: ["만들 글 고르기", "Choose what to write"], tasks: EPISODE_MATERIALS }] as const;

/** 이 화로 만들기. 대본에서 소개 글, 퀴즈, 다른 도구에 넣을 설명을 만들어 복사해 쓰게 한다. */
export function StudioEpisodeMaterialsPanel(props: EpisodeAiPanelActions): ReactElement {
  return (
    <StudioEpisodeAiPanel
      {...props}
      groups={GROUPS}
      copy={COPY}
      icon={NotebookPen}
      panelTestId="studio-episode-materials-panel"
      itemTestId="episode-material"
    />
  );
}
