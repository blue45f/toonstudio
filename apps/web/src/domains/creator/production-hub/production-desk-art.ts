import type { ProductionRoleType } from "@toonstudio/contracts/production";

const ART = "/brand/ink-tide";

/** 하는 일마다 정해 둔 그림. 같은 일은 어느 화면에서나 같은 그림이다. */
export const DESK_ART = Object.freeze({
  story: `${ART}/jobs/story.webp`,
  storyboard: `${ART}/jobs/storyboard.webp`,
  line: `${ART}/jobs/line.webp`,
  color: `${ART}/jobs/flat.webp`,
  shade: `${ART}/jobs/shade.webp`,
  background: `${ART}/jobs/background.webp`,
  effect: `${ART}/jobs/effect.webp`,
  letter: `${ART}/jobs/letter.webp`,
  review: `${ART}/jobs/review.webp`,
  manage: `${ART}/jobs/manage.webp`,
  model: `${ART}/jobs/model.webp`,
  assist: `${ART}/jobs/assist.webp`,
  translate: `${ART}/jobs/translate.webp`,
  publish: `${ART}/tools/publish.webp`,
  panels: `${ART}/tools/panels.webp`,
  layers: `${ART}/tools/layers.webp`,
  question: `${ART}/tools/balloon.webp`,
  stamp: `${ART}/states/stamp.webp`,
  key: `${ART}/states/key.webp`,
  send: `${ART}/states/send.webp`,
  mail: `${ART}/states/mailbox.webp`,
  contract: `${ART}/states/private.webp`,
  wait: `${ART}/states/wait.webp`,
  search: `${ART}/states/search.webp`,
  blank: `${ART}/states/blank.webp`,
  shelf: `${ART}/states/shelf.webp`,
  table: `${ART}/states/table.webp`,
  coins: `${ART}/objects/coins.webp`,
  bell: `${ART}/objects/bell.webp`,
  drawer: `${ART}/objects/drawer.webp`,
  glasses: `${ART}/objects/glasses.webp`,
  talk: `${ART}/objects/language.webp`,
  mirror: `${ART}/objects/mirror.webp`,
  suitcase: `${ART}/objects/suitcase.webp`,
  umbrella: `${ART}/objects/umbrella.webp`,
  rewind: `${ART}/tools/rewind.webp`,
});

const ROLE_ART: Readonly<Partial<Record<ProductionRoleType, string>>> = {
  "story-lead": DESK_ART.story, writer: DESK_ART.story, "adaptation-writer": DESK_ART.story, "associate-writer": DESK_ART.story,
  "storyboard-artist": DESK_ART.storyboard, "art-lead": DESK_ART.line, "associate-artist": DESK_ART.line,
  "line-artist": DESK_ART.line, "line-assistant": DESK_ART.line, colorist: DESK_ART.color, "flat-color-assistant": DESK_ART.color,
  "shading-assistant": DESK_ART.shade, "background-artist": DESK_ART.background, "background-assistant": DESK_ART.background,
  "effect-assistant": DESK_ART.effect, letterer: DESK_ART.letter, "lettering-assistant": DESK_ART.letter,
  localizer: DESK_ART.translate, editor: DESK_ART.review, producer: DESK_ART.manage, "rights-reviewer": DESK_ART.stamp,
};

export function roleArt(role: ProductionRoleType | null | undefined): string {
  return (role && ROLE_ART[role]) || DESK_ART.assist;
}

const PROCESS_ART: readonly (readonly [RegExp, string])[] = [
  [/board|thumbnail|conti/u, DESK_ART.storyboard],
  [/story|script|plan/u, DESK_ART.story],
  [/line|sketch|ink|draw|rough|art/u, DESK_ART.line],
  [/background|location/u, DESK_ART.background],
  [/3d|model|block/u, DESK_ART.model],
  [/shad|light|tone/u, DESK_ART.shade],
  [/colou?r|flat|paint/u, DESK_ART.color],
  [/effect|fx|post/u, DESK_ART.effect],
  [/letter|balloon|dialogue/u, DESK_ART.letter],
  [/transl|locali/u, DESK_ART.translate],
  [/rights|credit/u, DESK_ART.stamp],
  [/proof|review|qc|edit/u, DESK_ART.review],
  [/publi|release|deliver/u, DESK_ART.publish],
];

export function processArt(processKey: string): string {
  return PROCESS_ART.find(([pattern]) => pattern.test(processKey))?.[1] ?? DESK_ART.manage;
}
