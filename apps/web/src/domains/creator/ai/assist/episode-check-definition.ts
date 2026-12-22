/** 연재 점검 항목을 만드는 틀. 모든 항목이 같은 규칙으로 대본을 읽고 답한다. */
import { z } from "zod";

import { SCRIPT_ONLY_RULE } from "./assist-script-context";
import { episodeTaskFactory } from "./episode-ai-task";

export type EpisodeCheckId =
  | "reading-flow"
  | "character-voice"
  | "ending"
  | "foreshadow"
  | "story-facts"
  | "shots"
  | "frame-gutter"
  | "acting"
  | "color-light"
  | "background-camera"
  | "sfx-lettering"
  | "music-sound"
  | "cut-continuity"
  | "weather-time"
  | "outfits"
  | "real-details"
  | "shoes-ground"
  | "crowd-depth";

const REPLY_RULE = [
  "- items에는 가장 손볼 필요가 큰 컷부터 최대 4개만 적으세요. 해당하는 컷이 없으면 비우고 summaryKo에 이유를 적으세요.",
  "- summaryKo는 대본 전체를 읽은 결론 한 문장입니다.",
  "- stageLineKo는 작업하는 사람이 그 컷에서 할 일 한 문장입니다. 컷 번호는 앱이 붙이니 적지 마세요.",
].join("\n");

export const defineCheck = episodeTaskFactory<EpisodeCheckId>(`${REPLY_RULE}\n${SCRIPT_ONLY_RULE}`);

export const keysOf = <K extends string>(labels: Readonly<Record<K, unknown>>) => Object.keys(labels) as [K, ...K[]];

export const CUT_FIELDS = { cutNumber: z.number(), stageLineKo: z.string() };
