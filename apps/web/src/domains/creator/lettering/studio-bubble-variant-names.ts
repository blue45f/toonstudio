/** 말풍선 종류 이름과 쓰임의 영어 짝. 한국어는 `BUBBLE_VARIANTS`에서 온다. */
import { BUBBLE_VARIANTS } from "../studio-assets";

import type { BubbleVariant } from "../studio-assets";

type Bilingual = (ko: string, en: string) => string;

const NAMES_EN: Readonly<Record<BubbleVariant, { readonly name: string; readonly hint: string }>> = {
  speech: { name: "Speech", hint: "Everyday lines" },
  double: { name: "Continued speech", hint: "Long lines · pauses" },
  thought: { name: "Thought", hint: "Inner voice" },
  shout: { name: "Shout", hint: "Loud · shock" },
  whisper: { name: "Whisper", hint: "Quiet voice" },
  scared: { name: "Timid · scared", hint: "Shaky · uneasy" },
  system: { name: "System window", hint: "Quests · alerts" },
  heart: { name: "Lovely", hint: "Crush · flutter" },
  phone: { name: "Messenger", hint: "Chats · texts" },
  angry: { name: "Rage", hint: "Anger · screams" },
  box: { name: "Narration", hint: "Time and place" },
  explosive: { name: "Impact burst", hint: "Fierce action hits" },
  "cloud-soft": { name: "Dreamy cloud", hint: "Dreams · flashbacks" },
  "digital-code": { name: "Sci-fi digital", hint: "Games · holograms" },
  "sparkle-magical": { name: "Magic sparkle", hint: "Magic · mystery" },
  "comic-narrative": { name: "Narration strip", hint: "Long strip on top" },
};

const VARIANT_BY_ID = new Map(BUBBLE_VARIANTS.map((variant) => [variant.id, variant] as const));

/** 화면 언어로 보여 줄 말풍선 종류 이름. */
export function studioBubbleVariantName(bt: Bilingual, id: BubbleVariant): string {
  const label = VARIANT_BY_ID.get(id)?.label;
  return label === undefined ? bt("대사", "Speech") : bt(label, NAMES_EN[id].name);
}

/** 화면 언어로 보여 줄 말풍선 종류의 쓰임. */
export function studioBubbleVariantHint(bt: Bilingual, id: BubbleVariant): string {
  const hint = VARIANT_BY_ID.get(id)?.hint;
  return hint === undefined ? "" : bt(hint, NAMES_EN[id].hint);
}
