import { browserFontSet, registerStudioCustomFont } from "../studio-custom-fonts";
import { getProductStudioCustomFontRepository } from "./custom-font-sqlite-opfs-repository";
import { ensureStudioDocumentPresetFontsLoaded, studioDocumentFontStylesheetSettled } from "./preset-font-loading";
import { advanceStudioFontEpoch } from "./studio-font-epoch";
import { studioFontUses, studioUnlistedFonts, type StudioFontUser } from "./studio-font-uses";

const registering = new Map<string, Promise<boolean>>();

async function register(family: string): Promise<boolean> {
  const font = await getProductStudioCustomFontRepository().find(family);
  return font !== null && (await registerStudioCustomFont(font, browserFontSet())).status === "ok";
}

/**
 * 보관함에서 이 이름의 글꼴만 꺼내 등록한다. 등록한 것이 있으면 true다. 보관함에 없는 이름은 기기에 설치된 글꼴일 수 있어 그대로 둔다.
 * 보관함을 열지 못하면 등록하지 않는다. 그 까닭은 글꼴 패널이 알려 준다.
 */
export async function registerStudioUploadedFonts(families: readonly string[]): Promise<boolean> {
  if (families.length === 0 || typeof document === "undefined" || !document.fonts) return false;
  const present = new Set([...document.fonts].map(({ family }) => family.replace(/["']/gu, "").trim().toLowerCase()));
  const added = await Promise.all(families.filter((family) => !present.has(family.toLowerCase())).map((family) => {
    let task = registering.get(family);
    if (!task) {
      task = register(family).catch(() => false).finally(() => registering.delete(family));
      registering.set(family, task);
    }
    return task;
  }));
  return added.includes(true);
}

/**
 * 이 요소들이 쓰는 글꼴이 도착할 때까지 기다린다. 캔버스의 글자는 화면의 글자와 달리 그려질 때에야 글꼴을 부르고, 그때는 이미
 * 기기 글꼴로 그린 뒤다. 처음 여는 페이지를 바로 캡처할 때 부른다.
 */
export async function loadStudioElementFonts(elements: readonly StudioFontUser[]): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  ensureStudioDocumentPresetFontsLoaded(elements);
  const [added] = await Promise.all([registerStudioUploadedFonts(studioUnlistedFonts(elements)), studioDocumentFontStylesheetSettled()]);
  if (added) advanceStudioFontEpoch();
  await Promise.allSettled([...studioFontUses(elements)].map(([font, letters]) => document.fonts.load(font, letters)));
}
