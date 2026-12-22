import { Compass } from "lucide-react";
import type { ReactElement } from "react";

import { EPISODE_CHECKS } from "./assist/assist-webtoon-episodic-doctor";
import { StudioEpisodeAiPanel, type EpisodeAiPanelActions, type EpisodeAiPanelCopy } from "./StudioEpisodeAiPanel";

const COPY: EpisodeAiPanelCopy = {
  title: ["연재 점검", "Episode check"],
  intro: [
    "대본 글을 읽고 손볼 필요가 큰 곳부터 최대 네 곳을 알려 드려요. 그림과 독자 반응은 보지 않아요.",
    "Reads your script and points out up to four places, starting with the ones that need work most. It does not look at artwork or reader data.",
  ],
  choose: ["연재 점검 고르기", "Choose an episode check"],
  run: ["AI로 이 항목 점검하기", "Check this with AI"],
  runAgain: ["AI로 다시 점검하기", "Check this again with AI"],
  stop: ["점검 멈추기", "Stop checking"],
  running: ["‘{item}’ 점검 중이에요…", "Checking “{item}”…"],
  stopped: ["‘{item}’ 점검을 멈췄어요.", "Stopped checking “{item}”."],
  failed: ["‘{item}’ 점검을 마치지 못했어요.", "Could not finish checking “{item}”."],
  finished: ["‘{item}’ 점검을 마쳤어요.", "Finished checking “{item}”."],
  signIn: [
    "로그인하면 무료 AI로 점검할 수 있어요. 로그인하면서 화면이 새로 열리면 콘티 대본이 사라지니, 대본을 먼저 복사해 두세요.",
    "Sign in to run this check with the free AI. Signing in can reload the page and clear this script, so copy it first.",
  ],
  noCards: ["AI 답에 손볼 컷이 없어요.", "The AI reply picked no cuts."],
};

export interface StudioWebtoonEpisodicDoctorPanelProps extends EpisodeAiPanelActions {
  /** 대본 끝에 새 컷 한 줄을 붙인다. */
  readonly onAppendScriptCut: (cut: string) => void;
  /** 고른 컷의 대사를 새 대사로 바꾼다. */
  readonly onReplaceCutDialogue: (cutNumber: number, line: string) => void;
}

/** 연재 점검. 고른 항목 하나를 AI로 점검하고, 찾은 컷과 할 일을 보여 준다. */
export function StudioWebtoonEpisodicDoctorPanel(props: StudioWebtoonEpisodicDoctorPanelProps): ReactElement {
  return (
    <StudioEpisodeAiPanel
      {...props}
      tasks={EPISODE_CHECKS}
      copy={COPY}
      icon={Compass}
      panelTestId="studio-webtoon-episodic-doctor-panel"
      itemTestId="episode-check"
    />
  );
}
