// 챌린지 주제를 장면 한 장으로 보여 주기 위한 짝. 주제 문장을 읽지 않아도 무엇을 그리는 자리인지 짐작하게 한다.
import type { SceneId } from "@/shared/components/scene/scene-media";

/** 먼저 맞은 짝을 쓴다. 좁은 말(야식·첫 만남)을 넓은 말(밤)보다 앞에 둔다. */
const THEME_SCENES: readonly (readonly [RegExp, SceneId])[] = [
  [/야식|먹방|먹는|음식|요리|snack|food|cook/iu, "cafe"],
  [/첫 만남|만남|인연|고백|meet|crush/iu, "pair"],
  [/리메이크|명장면|최애|remake|favou?rite/iu, "film"],
  [/비 오는|빗소리|장마|우산|rain|umbrella/iu, "umbrella"],
  [/눈 오는|눈꽃|첫눈|겨울|snow|winter/iu, "snowpath"],
  [/봄|꽃|spring|blossom/iu, "peony"],
  [/여름|바다|항구|summer|\bsea\b|beach/iu, "harbor"],
  [/가을|단풍|노을|autumn|sunset/iu, "sunset"],
  [/공포|괴담|폭풍|horror|storm/iu, "storm"],
  [/액션|대결|추격|action|chase/iu, "leap"],
  [/편지|엽서|letter/iu, "letters"],
  [/밤|달빛|별|night|moon|star/iu, "moon"],
];

/** 짝이 없을 때 돌려 쓰는 장면. 같은 챌린지는 언제나 같은 그림이 나온다. */
const SPARE_SCENES: readonly SceneId[] = ["draw", "story", "fest", "pinboard"];

export function challengeScene({ slug, title, theme }: {
  readonly slug: string;
  readonly title: string;
  readonly theme?: string | null;
}): SceneId {
  for (const text of [title, theme ?? "", slug]) {
    const match = THEME_SCENES.find(([pattern]) => pattern.test(text));
    if (match) return match[1];
  }
  const seed = [...slug].reduce((sum, letter) => sum + (letter.codePointAt(0) ?? 0), 0);
  return SPARE_SCENES[seed % SPARE_SCENES.length] ?? "draw";
}
