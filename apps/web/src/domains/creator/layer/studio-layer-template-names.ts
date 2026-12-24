/** 기본으로 들어 있는 레이어 템플릿 네 가지의 영어 이름. 작가가 저장한 템플릿은 지은 이름을 그대로 쓴다. */
import { STUDIO_PRINT_EXCLUDED_FOLDER_NAMES } from "./studio-draft-layers";

import type { StudioLayerTemplate } from "./studio-layer-template";

/** 템플릿 → [이름, 폴더와 레이어의 이름]. 한국어는 `BUILTIN_STUDIO_LAYER_TEMPLATES`에서 온다. */
const TEMPLATES_EN: Readonly<Record<string, readonly [name: string, slots: Readonly<Record<string, string>>]>> = {
  "builtin-webtoon-standard-6": ["Standard webtoon cut, 6 steps", {
    "g-draft": "Step 1 · Rough", "g-bg": "Step 2 · Background", "g-color": "Step 3 · Character color", "g-ink": "Step 4 · Line art", "g-fx": "Step 5 · Light and effects", "g-dialogue": "Step 6 · Balloons",
    "l-rough": "Blue rough", "l-bg-plate": "Background plate", "l-base-color": "Character flats", "l-cell-shade": "Cel shading", "l-main-ink": "Character inks", "l-glow-fx": "Backlight and highlights", "l-dialogue": "Dialogue balloons",
  }],
  "builtin-rofan-glamour": ["Romance fantasy sparkle cut", {
    "g-rofan-bg": "Halo and background bokeh", "g-rofan-char": "Character and outfit color", "g-rofan-ink": "Fine line art and color trace", "g-rofan-jewel": "Jewel and petal glow",
    "l-rofan-aura": "Background aura gradient", "l-rofan-skin": "Watercolor skin and blush", "l-rofan-dress": "Dress and lace shading", "l-rofan-ink": "Eyelashes and main lines", "l-rofan-sparkle": "Jewel and sparkle glow",
  }],
  "builtin-manga-monochrome": ["Black-and-white print manga", {
    "g-manga-draft": STUDIO_PRINT_EXCLUDED_FOLDER_NAMES[1], "g-manga-tone": "Screentone and solid blacks", "g-manga-ink": "Inked art", "g-manga-text": "Lettering and balloons",
    "l-manga-draft": "Storyboard and rough", "l-manga-tone": "Screentone 60L", "l-manga-beta": "Solid blacks", "l-manga-pen": "G-pen main lines", "l-manga-balloon": "Lettering balloons",
  }],
  "builtin-bg-character-split": ["Background and characters apart", {
    "g-split-bg": "Distant and 3D background", "g-split-char": "Characters", "g-split-fg": "Foreground props, out of focus",
    "l-split-bg-color": "3D background color", "l-split-bg-lt": "3D background line art", "l-split-char-color": "Lead character color", "l-split-char-ink": "Lead character line art", "l-split-fg-prop": "Foreground silhouettes and blurred props",
  }],
};

/** 화면 언어의 이름을 붙인 템플릿. 이것을 펼치면 페이지에 생기는 폴더와 레이어도 그 이름이 된다. */
export function layerTemplateInLanguage(bt: (ko: string, en: string) => string, template: StudioLayerTemplate): StudioLayerTemplate {
  const english = TEMPLATES_EN[template.id];
  if (!template.builtin || english === undefined) return template;
  const [name, slots] = english;
  const named = <T extends { readonly slotId: string; readonly name: string }>(slot: T): T => {
    const inLanguage = bt(slot.name, slots[slot.slotId] ?? slot.name);
    // 밑그림 폴더는 이름으로 알아보므로, 기기가 번역한 이름을 붙이지 않고 정해 둔 둘 가운데 하나를 쓴다.
    const [ko, other] = STUDIO_PRINT_EXCLUDED_FOLDER_NAMES;
    return { ...slot, name: slot.name === ko && inLanguage !== ko ? other : inLanguage };
  };
  return { ...template, name: bt(template.name, name), groups: template.groups.map(named), layers: template.layers.map(named) };
}
