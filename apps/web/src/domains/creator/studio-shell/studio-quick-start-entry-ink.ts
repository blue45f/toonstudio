import { EXPERIENCE_MODE_KEY } from "@/shared/components/site-experience/site-experience-policy";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import "./studio-quick-start-entry-ink.css";

/** 번짐이 화면을 다 덮는 데 걸리는 시간. 이 시간이 지난 뒤에 이동한다. */
export const STUDIO_ENTRY_INK_COVER_MS = 320;
/** 이동이 끝내 일어나지 않을 때 화면과 링크를 돌려주는 한계. */
export const STUDIO_ENTRY_GIVE_UP_MS = 10_000;

export interface StudioEntryInk {
  /** 잉크가 화면을 덮으면 풀린다. */
  readonly covered: Promise<void>;
  /** 이동하지 못했을 때(저장 실패 등) 잉크를 바로 걷는다. */
  cancel(): void;
}

/** 움직임을 줄여 달라고 한 방문자와, 사이트를 '차분하게'로 직접 고른 방문자에게는 번짐 없이 바로 넘어간다. */
function entryInkAllowed(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    return window.localStorage.getItem(EXPERIENCE_MODE_KEY) !== "calm";
  } catch {
    return true;
  }
}

/**
 * 누른 자리에서 잉크를 번지게 한다. 번짐을 쓰지 않는 방문자에게는 null을 돌려준다.
 * 키보드로 누른 경우에는 부르지 않는다(키보드로 시작한 동작은 바로 반응한다).
 */
export function beginStudioEntryInk(origin: { readonly x: number; readonly y: number }): StudioEntryInk | null {
  if (!entryInkAllowed()) return null;
  // 누른 자리에서 가장 먼 모서리까지 닿는 원이면 화면을 다 덮는다.
  const radius = Math.hypot(
    Math.max(origin.x, window.innerWidth - origin.x),
    Math.max(origin.y, window.innerHeight - origin.y),
  );
  const ink = document.createElement("div");
  ink.setAttribute("data-studio-entry-ink", "");
  ink.setAttribute("aria-hidden", "true");
  const blot = document.createElement("div");
  blot.setAttribute("data-studio-entry-ink-blot", "");
  blot.style.inlineSize = `${radius * 2}px`;
  blot.style.blockSize = `${radius * 2}px`;
  blot.style.insetInlineStart = `${origin.x - radius}px`;
  blot.style.insetBlockStart = `${origin.y - radius}px`;
  const label = document.createElement("p");
  label.setAttribute("data-studio-entry-ink-label", "");
  label.textContent = translateBilingualValueForActiveLocale(
    "domains.creator.studio.shell.StudioQuickStart",
    "캔버스를 여는 중…",
    "Opening your canvas…",
  );
  ink.append(blot, label);
  document.body.append(ink);

  let finished = false;
  let frame = 0;
  let coverTimer = 0;
  let giveUpTimer = 0;
  const cancel = () => {
    if (finished) return;
    finished = true;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(coverTimer);
    window.clearTimeout(giveUpTimer);
    ink.remove();
  };
  // 한 프레임 뒤에 번지기 시작해야 전이가 걸린다.
  frame = window.requestAnimationFrame(() => ink.setAttribute("data-covering", "true"));
  giveUpTimer = window.setTimeout(cancel, STUDIO_ENTRY_GIVE_UP_MS);
  const covered = new Promise<void>((resolve) => {
    coverTimer = window.setTimeout(resolve, STUDIO_ENTRY_INK_COVER_MS);
  });
  return { covered, cancel };
}
