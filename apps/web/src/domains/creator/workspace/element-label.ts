import { studioBubbleVariantName } from "../lettering/studio-bubble-variant-names";

import type { El } from "../studio-element-model";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** 문서에 저장하지 않는 이름이라 부르는 순간의 화면 언어로 만든다. */
const say = (ko: string, en: string) => translateBilingualPair("studio.elementLabel", ko, en);

/** Returns the stable display label used by layer, selection, and review surfaces. */
export function elementLabel(el: El): string {
  if (el.name) return el.name;
  switch (el.type) {
    case "text":
      return `T ${el.text.slice(0, 14).trim() || say("텍스트", "Text")}`;
    case "bubble":
      return formatI18nTemplate(say("{kind} 말풍선", "{kind} balloon"), { kind: studioBubbleVariantName(say, el.variant) });
    case "sticker":
      return formatI18nTemplate(say("{text} 스티커", "{text} sticker"), { text: el.text });
    case "draw":
      return say("그림", "Drawing");
    case "frame":
      return say("패널", "Cut");
    case "image":
      return say("이미지", "Image");
    case "focusLines":
      return say("집중선", "Focus lines");
    case "speedLines":
      return say("속도선", "Speed lines");
    default:
      return say("요소", "Item");
  }
}
