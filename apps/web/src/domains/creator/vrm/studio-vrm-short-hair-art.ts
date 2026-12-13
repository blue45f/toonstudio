import { isShortHairStyle, SHORT_HAIR_RECIPES } from "./studio-vrm-short-hair";

import type { AvatarForgeBangStyle, AvatarForgeHairStyle } from "./studio-vrm-avatar-forge";

/** WebGL 없이도 세 커트가 구별되도록 80×100 얼굴 좌표로 그린다. */
const SKETCH = {
  comma: {
    back: "M18 50 Q13 39 18 28 Q24 13 36 16 C47 10 64 20 62 42 L59 55 L54 58 L24 56 Z",
    fringe: "M18 45 C14 26 24 14 35 19 C48 10 67 25 60 46 Q53 35 50 34 C53 44 45 49 40 46 C46 40 45 33 36 28 Q33 40 26 43 L28 37 Z",
    grain: "M36 21 Q46 23 48 34 M32 22 Q23 26 23 35 M43 18 Q52 20 56 29",
  },
  crop: {
    back: "M19 45 L18 35 L21 27 L26 24 L25 21 L32 21 L35 17 L41 19 L48 17 L52 22 L56 22 L61 32 L60 46 Z",
    fringe: "M20 42 Q18 26 32 21 L40 20 C55 16 62 30 60 43 L54 37 L50 38 L47 36 L44 40 L39 37 L34 38 L32 36 L28 40 L26 37 Z",
    grain: "M26 30 L31 26 M36 25 L34 31 M42 25 L44 30 M50 27 L53 32",
  },
  quiff: {
    back: "M19 47 Q17 33 23 24 L21 20 Q26 21 29 18 L27 12 Q36 16 43 11 C58 11 65 26 60 46 L56 48 Z",
    fringe: "M20 43 Q17 28 26 23 Q24 18 25 15 C34 22 49 5 56 17 Q53 17 52 20 C61 19 65 33 58 45 L54 37 Q43 28 34 33 Q25 34 20 43 Z",
    grain: "M35 29 Q46 20 54 24 M30 27 L33 24 Q39 24 46 18 M50 29 Q56 31 58 37",
  },
};

export function shortHairSketch(style: AvatarForgeHairStyle, bangs?: AvatarForgeBangStyle) {
  if (!isShortHairStyle(style)) return undefined;
  if (bangs !== undefined && SHORT_HAIR_RECIPES[style].bangStyle !== bangs) return undefined;
  return SKETCH[style];
}
