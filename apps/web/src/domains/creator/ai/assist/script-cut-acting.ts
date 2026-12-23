/**
 * 대본 한 컷에 적힌 낱말로 감정과 화면을 정한다.
 *
 * 그림은 지문을 따르므로 동작, 가까이 볼 곳, 장소는 지문과 [ ] 지시, 효과음에서만 찾는다. '때리지 마!'라는 대사로 싸우는
 * 그림을 정하지 않는다. 감정은 지문에 없을 때만 대사와 나레이션에서 찾는다. 적힌 말이 없으면 평온한 보통 컷으로 둔다.
 */
import { hasScriptCue, type ScriptCueId } from "../../planning/script-word-cues";
import { scanScriptCut } from "./script-cut-notation";

import type { CharacterEmotionalTone, StoryboardCameraAngle, StoryboardShotScale } from "../studio-ai-storyboard-director";

export interface CutActing {
  readonly emotion: CharacterEmotionalTone;
  readonly shotScale: StoryboardShotScale;
  readonly cameraAngle: StoryboardCameraAngle;
  /** 낱말이 정한 높이 비율. 없으면 컷의 자리에 따라 정한다. */
  readonly heightRatio?: number;
  readonly sound?: string;
  /** 크게 움직이거나 터지는 컷. */
  readonly isAction: boolean;
  /** 시간이나 장소가 바뀌는 컷. */
  readonly isShift: boolean;
  /** 장소를 먼저 보여 주는 컷. */
  readonly isEstablishing: boolean;
}

interface Staging {
  readonly cue: ScriptCueId;
  readonly emotion: CharacterEmotionalTone;
  readonly shotScale: StoryboardShotScale;
  readonly cameraAngle: StoryboardCameraAngle;
  readonly heightRatio?: number;
  readonly sound?: readonly [ko: string, en: string];
}

// 위에서부터 먼저 맞는 것을 고른다. 감정을 따로 적은 동작은 그 감정을 따른다.
const ACTIONS: readonly Staging[] = [
  { cue: "shoot", emotion: "shock", shotScale: "full-shot", cameraAngle: "low-angle", heightRatio: 1.5, sound: ["탕", "BANG"] },
  { cue: "blade", emotion: "rage", shotScale: "full-shot", cameraAngle: "low-angle", heightRatio: 1.5, sound: ["챙", "CLANG"] },
  { cue: "fight", emotion: "rage", shotScale: "full-shot", cameraAngle: "low-angle", heightRatio: 1.5, sound: ["퍽", "WHAM"] },
  { cue: "blast", emotion: "shock", shotScale: "full-shot", cameraAngle: "low-angle", heightRatio: 1.5, sound: ["콰앙", "BOOM"] },
  { cue: "run", emotion: "calm", shotScale: "full-shot", cameraAngle: "eye-level", heightRatio: 1.2, sound: ["타다닥", "DASH"] },
];
const FEELINGS: readonly Staging[] = [
  { cue: "aim", emotion: "shock", shotScale: "medium-shot", cameraAngle: "low-angle" },
  { cue: "startle", emotion: "shock", shotScale: "extreme-close-up", cameraAngle: "eye-level", heightRatio: 0.9, sound: ["두근", "GASP"] },
  { cue: "fear", emotion: "shock", shotScale: "close-up", cameraAngle: "eye-level" },
  { cue: "anger", emotion: "rage", shotScale: "close-up", cameraAngle: "eye-level" },
  { cue: "cry", emotion: "sorrow", shotScale: "close-up", cameraAngle: "high-angle", heightRatio: 1.2, sound: ["주룩주룩", "SOB"] },
  { cue: "grief", emotion: "sorrow", shotScale: "close-up", cameraAngle: "high-angle", heightRatio: 1.2 },
  { cue: "smile", emotion: "joy", shotScale: "medium-shot", cameraAngle: "eye-level" },
  { cue: "resolve", emotion: "determination", shotScale: "medium-shot", cameraAngle: "eye-level" },
];

/** '주먹을 휘두른다!'처럼 지문의 말투로 끝난 글. 이름표 뒤에 지문을 적는 작가도 있다. 받침 ㄴ 뒤의 '다'로 알아본다. */
function readsAsDirection(text: string): boolean {
  const last = /([가-힣])다[\s.!?…~]*$/u.exec(text)?.[1];
  return last !== undefined && (last.charCodeAt(0) - 0xac00) % 28 === 4;
}

const findStaging = (table: readonly Staging[], text: string) => table.find(({ cue }) => hasScriptCue(text, cue));

/** 컷 한 줄의 감정과 화면. isOpening은 대본의 첫 컷이라는 뜻이다. */
export function readCutActing(line: string, isOpening: boolean): CutActing {
  let shown = "";
  let spoken = "";
  let narrated = "";
  for (const { kind, text, note = "" } of scanScriptCut(line)) {
    const isSpoken = kind === "dialogue" || kind === "reply";
    const isShown = kind === "scene" || kind === "directive" || kind === "sound" || (isSpoken && readsAsDirection(text));
    shown += ` ${note} ${isShown ? text : ""}`;
    if (isSpoken) spoken += ` ${text}`;
    if (kind === "narration") narrated += ` ${text}`;
  }
  const action = findStaging(ACTIONS, shown);
  const shownFeeling = findStaging(FEELINGS, shown);
  const feeling = shownFeeling ?? findStaging(FEELINGS, `${spoken} ${narrated}`);
  const isDetail = !action && hasScriptCue(shown, "detail");
  const isShift = hasScriptCue(shown, "shift") || hasScriptCue(narrated, "shift");
  const isEstablishing = (isOpening || isShift) && !action && !feeling && !isDetail && hasScriptCue(shown, "place");
  const sound = (action ?? shownFeeling)?.sound;
  return {
    emotion: feeling?.emotion ?? action?.emotion ?? "calm",
    shotScale: isDetail ? "extreme-close-up"
      : (action ?? feeling)?.shotScale ?? (isEstablishing ? "long-shot" : "medium-shot"),
    cameraAngle: (action ?? feeling)?.cameraAngle ?? "eye-level",
    heightRatio: isDetail ? 0.9 : (action ?? feeling)?.heightRatio,
    sound: sound?.[/[가-힣]/u.test(line) ? 0 : 1],
    isAction: action !== undefined,
    isShift,
    isEstablishing,
  };
}
