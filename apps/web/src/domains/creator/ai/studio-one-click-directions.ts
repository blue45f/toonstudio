import {
  runAssistCollarTieLapelNecklineLockDirector,
  runAssistCompanionFamiliarScaleLockDirector,
  runAssistInteriorRoomGeographyLockDirector,
  runAssistScrollPaceSilentBeatRhythmDirector,
  runAssistSubsurfaceScatteringTearSpecularLockDirector,
  runAssistTattooStigmaUvTopologyLockDirector,
  type Phase6EcosystemEnvelope,
} from "./assist/assist-ecosystem-suite";
import type {
  RunWebtoonProductionAssistOptions,
  WebtoonProductionAssistInput,
} from "./assist/assist-webtoon-production-schemas";

export interface OneClickDirection {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  /** AI가 쓴 한 줄을 돌려준다. AI 결과를 받지 못하면 던진다. */
  readonly write: (input: WebtoonProductionAssistInput) => Promise<string>;
}

/** 버튼 막대 하나의 문구와 버튼. */
export interface OneClickDirectionGroup {
  readonly testId: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly directions: readonly OneClickDirection[];
}

// 실패했을 때 기본 템플릿을 받으면 예시 문장이 작가의 대본에 들어가므로, 템플릿 대신 오류를 받는다.
const LIVE_ONLY = { fallbackOnError: false } as const;

function sceneDirection<TReport>(
  id: string,
  ko: string,
  en: string,
  run: (
    input: WebtoonProductionAssistInput,
    options: RunWebtoonProductionAssistOptions,
  ) => Promise<Phase6EcosystemEnvelope<TReport>>,
  pick: (report: TReport) => string,
): OneClickDirection {
  return {
    id,
    ko,
    en,
    write: async (input) => {
      const envelope = await run(input, LIVE_ONLY);
      if (envelope.source !== "claude-live") throw new Error(envelope.fallbackReason ?? "");
      return pick(envelope.report);
    },
  };
}

export const SCENE_DIRECTION_GROUP: OneClickDirectionGroup = {
  testId: "wave15-17-consistency-quick-bar",
  titleKo: "연출 지시 한 줄 쓰기",
  titleEn: "Write one direction line",
  descriptionKo: "누르면 AI가 대본을 읽고, 컷마다 달라지기 쉬운 부분을 한 줄로 적어 대본 끝에 넣어요.",
  descriptionEn: "AI reads your script and adds one line at the end about a detail that tends to drift between panels.",
  directions: [
    sceneDirection("wave15-collar-tie-lock-btn", "옷깃·단추·넥타이", "Collar, buttons, tie", runAssistCollarTieLapelNecklineLockDirector, (report) => report.readyNecklineGuardLine),
    sceneDirection("wave15-tattoo-stigma-uv-btn", "문신·표식 위치", "Tattoos and marks", runAssistTattooStigmaUvTopologyLockDirector, (report) => report.readyStigmaUvGuardLine),
    sceneDirection("wave15-companion-scale-btn", "동물·소환수 크기", "Pet and creature size", runAssistCompanionFamiliarScaleLockDirector, (report) => report.readyCompanionGuardLine),
    sceneDirection("wave15-interior-geography-btn", "실내 배치·문 방향", "Room layout and doors", runAssistInteriorRoomGeographyLockDirector, (report) => report.readyRoomGeographyGuardLine),
    sceneDirection("wave15-silent-beat-rhythm-btn", "대사 없는 여운", "Silent beat", runAssistScrollPaceSilentBeatRhythmDirector, (report) => report.readySilentBeatGuardLine),
    sceneDirection("wave15-sss-tear-specular-btn", "역광·눈물 빛", "Backlight and tears", runAssistSubsurfaceScatteringTearSpecularLockDirector, (report) => report.readySssTearGuardLine),
  ],
};
