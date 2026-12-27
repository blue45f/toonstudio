import { useEffect, useRef } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_QUICK_START_LANDED_PREFIX, findStudioQuickStartLanding } from "./studio-editor-notice-model";

const TITLE_SELECTOR = "[data-studio-document-popover-trigger]";
const PRIMARY_CHROME_SELECTOR = '[data-studio-canvas-focus-bar="true"], [data-studio-cinematic-canvas-welcome="true"]';
const TITLE_WAIT_MS = 6000;
const QUIET_FOCUS_ATTRIBUTE = "data-studio-landing-focus";

function hasVisiblePrimaryChrome(): boolean {
  for (const element of document.querySelectorAll<HTMLElement>(PRIMARY_CHROME_SELECTOR)) {
    if (element.getClientRects().length > 0) return true;
  }
  return false;
}

/**
 * 낭독을 위해 옮긴 초점이라 강조 링은 그리지 않는다(터치·마우스로 들어온 사람 화면에 선택 표시처럼 남는다).
 * 키를 하나라도 누르거나 초점이 떠나면 표시를 걷어 평소 초점 링으로 돌아간다.
 */
function focusTitleQuietly(title: HTMLElement): () => void {
  const reveal = () => {
    title.removeAttribute(QUIET_FOCUS_ATTRIBUTE);
    window.removeEventListener("keydown", reveal, true);
    title.removeEventListener("blur", reveal);
  };
  title.setAttribute(QUIET_FOCUS_ATTRIBUTE, "quiet");
  window.addEventListener("keydown", reveal, true);
  title.addEventListener("blur", reveal);
  title.focus({ preventScroll: true });
  if (document.activeElement !== title) reveal();
  return reveal;
}

function visibleTitle(): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(TITLE_SELECTOR)) {
    if (element.getClientRects().length > 0) return element;
  }
  return null;
}

/**
 * 원탭으로 새 원고에 내려앉으면 초점을 원고 제목으로 옮기고 "새 웹툰을 열었어요"를 읽어 준다.
 * 탭 제목(`document.title`)은 호스트가 원고 이름으로 이미 바꾼다. 다른 곳에 초점이 있으면 빼앗지 않는다.
 */
export function StudioEditorLandingNotice() {
  const bt = useBilingual("studio.landingNotice");
  const textRef = useRef<HTMLSpanElement>(null);
  const copyRef = useRef({ webtoon: "", draw: "" });
  const webtoonCopy = bt("새 웹툰을 열었어요", "Opened a new webtoon");
  const drawCopy = bt("새 그림을 열었어요", "Opened a new drawing");
  useEffect(() => {
    copyRef.current = { webtoon: webtoonCopy, draw: drawCopy };
  }, [webtoonCopy, drawCopy]);

  useEffect(() => {
    let landing: ReturnType<typeof findStudioQuickStartLanding>;
    try {
      landing = findStudioQuickStartLanding(window.location.pathname, window.sessionStorage);
    } catch {
      return;
    }
    if (!landing) return;
    const { kind, documentId } = landing;
    const startedAt = performance.now();
    let frame = 0;
    let releaseQuietFocus: (() => void) | null = null;
    const land = () => {
      if (hasVisiblePrimaryChrome()) {
        try { window.sessionStorage.setItem(`${STUDIO_QUICK_START_LANDED_PREFIX}${documentId}`, "1"); } catch { /* 저장소가 막혀도 안내는 한다 */ }
        if (textRef.current) textRef.current.textContent = "";
        return;
      }
      const title = visibleTitle();
      if (!title) {
        if (performance.now() - startedAt < TITLE_WAIT_MS) frame = requestAnimationFrame(land);
        return;
      }
      try { window.sessionStorage.setItem(`${STUDIO_QUICK_START_LANDED_PREFIX}${documentId}`, "1"); } catch { /* 저장소가 막혀도 안내는 한다 */ }
      const active = document.activeElement;
      if (!active || active === document.body || active === document.documentElement) releaseQuietFocus = focusTitleQuietly(title);
      if (textRef.current) textRef.current.textContent = copyRef.current[kind];
    };
    frame = requestAnimationFrame(land);
    return () => {
      cancelAnimationFrame(frame);
      releaseQuietFocus?.();
    };
  }, []);

  return <span ref={textRef} role="status" aria-live="polite" data-studio-landing-notice="true" className="sr-only" />;
}
