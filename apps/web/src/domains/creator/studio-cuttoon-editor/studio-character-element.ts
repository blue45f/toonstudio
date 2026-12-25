/** 캐릭터로 다룰 요소인지 가린다. 편집기를 그릴 때마다 페이지의 모든 요소에 묻는다. */
import type { El } from "../studio-element-model";

const CHARACTER_NAME = /캐릭터|character|인물|주인공|포저|poser|vrm/iu;
const POSER_MARK = "vrm-poser";
const BASE64_DATA_URL_HEAD = /;\s*base64,$/iu;

/**
 * 포저로 만든 그림은 자세 정보를 주소 끝의 `#` 뒤에 둔다. base64 본문에는 `-` 가 없어 표식이 들 수 없으므로,
 * 한 장이 수 MB 인 그림은 본문 앞의 머리와 `#` 뒤만 본다.
 */
export function studioImageSourceHasPoserMark(src: string): boolean {
  const bodyStart = src.startsWith("data:") ? src.indexOf(",") + 1 : 0;
  const head = src.slice(0, bodyStart);
  if (!BASE64_DATA_URL_HEAD.test(head)) return src.includes(POSER_MARK);
  const fragmentStart = src.indexOf("#", bodyStart);
  return head.includes(POSER_MARK) || (fragmentStart >= 0 && src.includes(POSER_MARK, fragmentStart));
}

/** 살펴본 그림 주소와 답. 요소가 그대로면 다시 찾지 않는다. */
const POSER_MARKS = new WeakMap<El, { readonly src: string; readonly marked: boolean }>();

function hasPoserSource(el: El, src: string): boolean {
  const known = POSER_MARKS.get(el);
  if (known?.src === src) return known.marked;
  const marked = studioImageSourceHasPoserMark(src);
  POSER_MARKS.set(el, { src, marked });
  return marked;
}

export function isStudioCharacterElement(el: El | null, bibleCharacters: readonly { name: string }[]): boolean {
  if (!el || el.type !== "image" || el.bg3dScene || el.bg3dLtBundleId) return false;
  if (el.vrmScene || (typeof el.src === "string" && hasPoserSource(el, el.src))) return true;
  const name = typeof el.name === "string" ? el.name.trim() : "";
  return name.length > 0
    && (CHARACTER_NAME.test(name) || bibleCharacters.some((character) => character.name.trim() === name));
}
