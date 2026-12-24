/**
 * 컷 폴더의 이름.
 *
 * 지을 때는 화면 언어를 따르고, 알아볼 때는 두 언어를 모두 받는다. 같은 원고를 다른 언어 화면에서도 연다.
 */
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const PREFIXES = ["컷 폴더", "Cut folder"] as const;

function nameWith(prefix: string, frameLabel: string): string {
  const trimmed = frameLabel.trim().slice(0, 120);
  return trimmed.length > 0 ? `${prefix} · ${trimmed}` : prefix;
}

/** 새 컷 폴더의 이름. 목록에서 읽을 수 있게 컷 이름을 자른다. */
export function formatFrameFolderGroupName(frameLabel: string): string {
  return nameWith(translateBilingualPair("studio.frameFolder", "컷 폴더", "Cut folder"), frameLabel);
}

/** 이 컷 이름으로 지었을 수 있는 폴더 이름. */
export function possibleFrameFolderGroupNames(frameLabel: string): readonly string[] {
  return PREFIXES.map((prefix) => nameWith(prefix, frameLabel));
}

/** 컷과 함께 만들었거나 «컷 폴더로 묶기»로 만든 폴더인지. 컷과 폴더를 잇는 값은 없어 이름으로 안다. */
export function isFrameFolderGroupName(name: string): boolean {
  return PREFIXES.some((prefix) => name === prefix || name.startsWith(`${prefix} · `));
}

/** 작가가 이름을 짓지 않은 컷을 부르는 말. */
export function unnamedFrameLabel(): string {
  return translateBilingualPair("studio.frameFolder", "컷", "Cut");
}
