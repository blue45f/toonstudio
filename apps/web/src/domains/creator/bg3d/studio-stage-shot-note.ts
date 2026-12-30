import type { StageShotIntentId } from "./studio-stage-shot-intents";

const cues: readonly [StageShotIntentId, RegExp][] = [
  ["surprise", /깜짝|화들짝|깜놀|놀(?:란|라|랐다|란다|람|랐)|기겁|움찔|헉|뭐라고|말도 안 돼|\b(?:shock(?:ed)?|gasp(?:s|ed)?|startl(?:e[ds]?|ing)|surpris(?:e[ds]?|ing)|no way|what happened)\b/u],
  ["showObject", /내밀|내민|내밉|건네|건넨|꺼내|꺼낸|펼쳐 보|보여 ?(?:주|줘|준|드)|들어 ?(?:올|보|봐)|이것? ?봐|\b(?:hand(?:s|ed)? over|show(?:s|ed)?|hold(?:s)? up|held up|offer(?:s|ed)?|look at this|reveal(?:s|ed)?)\b/u],
  ["resolve", /결심|다짐|각오|해내|해낼|포기하지|물러서지|주먹을? (?:꽉|불끈|쥐)|내가 (?:할게|하겠)|이번엔 꼭|반드시|\b(?:resolv(?:e[ds]?|ing)|determin(?:ed|ation)|won't give up|i will|i'll do (?:it|this)|clench(?:es|ed)?)\b/u],
  ["conversation", /대화|인사|안녕|말(?:을 ?걸|해|하|한다)|얘기|이야기|물어|묻는|묻다|속삭|마주 ?보|오랜만|\b(?:greet(?:s|ed)?|hello|hi|ask(?:s|ed)?|talk(?:s|ed|ing)?|discuss(?:es|ed)?|whisper(?:s|ed)?|chat(?:s|ted|ting)?|says?)\b/u],
];

// 지문에 여러 행동이 있으면 구도를 결정하는 구체적인 단서부터 제안한다.
// 원고·기록에는 문장이나 추천 결과를 쓰지 않는다.
export function suggestStageShotIntent(note: string): StageShotIntentId | undefined {
  const text = note.slice(0, 160).normalize("NFKC").toLowerCase().replaceAll("’", "'").replace(/\s+/gu, " ").trim();
  if (!text || /(?:놀라|건네|꺼내|내밀|보여 ?주|말하|결심하)지 (?:않|마)|안 (?:놀라|보여|꺼내)|\b(?:not |don't |doesn't )(?:surpris|gas[p]|show|hold|talk|startl|shock)/u.test(text)) return;
  return cues.find(([, cue]) => cue.test(text))?.[0];
}
