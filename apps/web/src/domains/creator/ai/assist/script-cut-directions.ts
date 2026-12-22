/**
 * 콘티 대본의 한 컷에 샷 크기와 카메라 앵글, 효과음을 적고 읽는다.
 *
 * 샷과 앵글은 [ ] 안에 적은 낱말로 정한다. 읽는 말과 쓰는 말이 따로 있으면 적은 연출을 콘티가 모르고 지나치므로 한곳에 둔다.
 */
import { CUT_CAMERA_ANGLE_LABELS, CUT_SHOT_SCALE_LABELS } from "../../assistant/webtoon-cut-vocabulary";
import { mapScriptCut, readScriptCuts } from "./script-cut-lines";
import { readScriptCut, scanScriptCut } from "./script-cut-notation";

import type { StoryboardCameraAngle, StoryboardShotScale } from "../studio-ai-storyboard-director";

export interface ShotDirection {
  readonly shotScale: StoryboardShotScale;
  readonly cameraAngle: StoryboardCameraAngle;
}

export type CutDirection =
  | (ShotDirection & { readonly kind: "shot" })
  | { readonly kind: "sound"; readonly text: string };

/** 영문 약어는 낱말로 쓰였을 때만 읽는다. 's-curve'나 'focus' 속 cu는 클로즈업이 아니다. */
const words = (pattern: string, abbreviation = "(?!)") => new RegExp(`${pattern}|(?<![A-Za-z])(?:${abbreviation})(?![A-Za-z])`, "iu");

// 위에서부터 먼저 맞는 것을 고른다. MCU와 BCU는 클로즈업, MLS는 롱 샷으로 본다.
const SHOT_WORDS: readonly (readonly [StoryboardShotScale, RegExp])[] = [
  ["extreme-close-up", words("익스트림\\s*클로즈업|초근접|extreme\\s+close[\\s-]*up", "[EX]CU")],
  ["close-up", words("클로즈업|close[\\s-]*up", "[MB]?CU")],
  ["medium-shot", words("미디엄|바스트|medium[\\s-]*shot", "MS")],
  ["full-shot", words("풀\\s*샷|전신|full[\\s-]*(?:body[\\s-]*)?shot", "FS")],
  ["long-shot", words("롱\\s*샷|와이드|원경|(?:long|wide)[\\s-]*shot", "[EXM]?LS")],
  ["birds-eye", words("버즈\\s*아이|부감|조감|bird['’]?s[\\s-]*eye")],
  ["worms-eye", words("웜즈\\s*아이|앙각|worm['’]?s[\\s-]*eye")],
];
const ANGLE_WORDS: readonly (readonly [StoryboardCameraAngle, RegExp])[] = [
  ["low-angle", words("로우\\s*앵글|앙각|low[\\s-]*angle")],
  ["high-angle", words("하이\\s*앵글|부감|high[\\s-]*angle")],
  ["dutch-tilt", words("더치|사선|기울림|dutch[\\s-]*(?:tilt|angle)")],
  ["eye-level", words("아이\\s*레벨|눈높이|eye[\\s-]*level")],
];

const findWord = <T>(table: readonly (readonly [T, RegExp])[], text: string) => table.find(([, pattern]) => pattern.test(text))?.[0];

/** 줄 안의 [ ]에 적은 샷 크기와 카메라 앵글. 적지 않은 것은 undefined다. */
export function readShotDirection(line: string): Partial<ShotDirection> {
  const text = [...line.matchAll(/\[([^\]]+)\]/gu)].map((match) => match[1]).join(" ");
  // '얼굴'은 샷을 따로 적지 않았을 때만 클로즈업으로 본다. '풀 샷, 얼굴을 들어'의 얼굴은 동작이다.
  const shotScale = findWord(SHOT_WORDS, text) ?? (/얼굴/u.test(text) ? "close-up" : undefined);
  return { shotScale, cameraAngle: findWord(ANGLE_WORDS, text) };
}

/** [ ]에서 샷과 앵글을 적은 부분만 뺀다. 남는 글이 없으면 빈 글이다. */
function dropShotWords(directive: string): string {
  const kept = directive.slice(1, -1).split(",").map((piece) => piece.trim())
    .filter((piece) => piece && !findWord(SHOT_WORDS, piece) && !findWord(ANGLE_WORDS, piece));
  return kept.length > 0 ? `[${kept.join(", ")}]` : "";
}

function describeDirection(direction: CutDirection, lang: "ko" | "en"): string {
  if (direction.kind === "sound") return `[${lang === "ko" ? "효과음" : "SFX"}: ${direction.text}]`;
  return `[${CUT_SHOT_SCALE_LABELS[direction.shotScale][lang]}, ${CUT_CAMERA_ANGLE_LABELS[direction.cameraAngle][lang]}]`;
}

function isDirected(cut: string, direction: CutDirection): boolean {
  if (direction.kind === "sound") return readScriptCut(cut).sound === direction.text;
  const { shotScale, cameraAngle } = readShotDirection(cut);
  return shotScale === direction.shotScale && cameraAngle === direction.cameraAngle;
}

/** 고른 컷에 이 연출이 이미 적혀 있는지. */
export function hasCutDirection(script: string, cutNumber: number, direction: CutDirection): boolean {
  const cut = readScriptCuts(script)[cutNumber - 1];
  return cut !== undefined && isDirected(cut, direction);
}

/** 고른 컷의 끝에 연출을 적는다. 그 컷에 적혀 있던 같은 종류의 연출은 새것으로 바꾼다. 그 컷이 없으면 대본을 그대로 돌려준다. */
export function writeCutDirection(script: string, cutNumber: number, direction: CutDirection, lang: "ko" | "en"): string {
  return mapScriptCut(script, cutNumber, (cut) => {
    if (isDirected(cut, direction)) return cut;
    const rest = scanScriptCut(cut).map(({ kind, raw }) =>
      direction.kind === "sound" ? (kind === "sound" ? " " : raw)
        : kind === "directive" ? dropShotWords(raw) : raw).join("");
    return `${rest} ${describeDirection(direction, lang)}`;
  });
}

/** 연출을 뺀 컷의 글. AI가 답하는 동안 앞에 컷이 늘어도 같은 컷을 찾는 데 쓴다. */
export function cutSceneId(cut: string): string {
  return scanScriptCut(cut)
    .filter(({ kind }) => kind !== "directive" && kind !== "sound")
    .map(({ raw }) => raw).join(" ").replace(/\s+/gu, " ").trim();
}

/** 그 글이 적힌 컷 번호. AI가 알려 준 번호의 컷이 아니면 같은 글이 단 한 컷일 때만 고른다. */
export function findSceneCut(script: string, sceneId: string, expectedCut: number): number | null {
  const scenes = readScriptCuts(script).map(cutSceneId);
  if (scenes[expectedCut - 1] === sceneId) return expectedCut;
  const found = scenes.flatMap((scene, index) => (scene === sceneId ? [index + 1] : []));
  return found.length === 1 ? found[0]! : null;
}
