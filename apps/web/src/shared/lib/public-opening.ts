type PublicEntry = "home" | "discover";

function currentSurface(): PublicEntry | null {
  const { pathname } = window.location;
  if (pathname === "/") return "home";
  return pathname === "/discover" || pathname === "/discover/" ? "discover" : null;
}

/** 네트워크 오류 등으로 경로 모듈이 열리지 않아도 실제 오류 안내가 가려지지 않게 한다. */
export function watchPublicOpening(): void {
  const opening = document.getElementById("public-opening");
  if (!opening) return;
  const surface = opening.dataset.surface;
  const remove = () => {
    if (opening.isConnected && currentSurface() === surface &&
        (opening.contains(document.activeElement) || opening.querySelector("input")?.value || opening.hasAttribute("data-holding"))) {
      opening.setAttribute("data-delayed", "");
      return;
    }
    opening.remove();
    window.removeEventListener("popstate", remove);
    window.clearTimeout(timer);
  };
  const timer = window.setTimeout(remove, 4000);
  window.addEventListener("popstate", remove);
}

/**
 * 초기 HTML의 실제 링크와 검색창을 앱으로 인계한다. 입력 중인 글은 메모리에서만 옮긴다.
 * 조합 중인 한글이나 클릭 도중의 링크는 입력을 끝낸 뒤에 넘긴다.
 */
export function takePublicOpening(surface: PublicEntry, acceptQuery?: (value: string) => void): (() => void) | undefined {
  const opening = document.getElementById("public-opening");
  if (!opening || opening.dataset.surface !== surface) return;
  let frame = 0;
  const input = opening.querySelector("input");
  const listeners = new AbortController();
  const finish = () => {
    if (!opening.isConnected || currentSurface() !== surface || window.location.search || window.location.hash) {
      opening.remove();
      listeners.abort();
      return;
    }
    if (opening.hasAttribute("data-composing") || opening.querySelector("a:active, button:active")) {
      opening.setAttribute("data-holding", "");
      return;
    }
    listeners.abort();
    const active = opening.contains(document.activeElement) ? document.activeElement : null;
    const query = input?.value ?? "";
    const start = input?.selectionStart ?? query.length;
    const end = input?.selectionEnd ?? query.length;
    let target: HTMLElement | null = null;
    opening.remove();
    const app = document.getElementById("root");
    if (app && active) {
      if (active === input) target = app.querySelector(".discover-hub-search-form input");
      else if (active.tagName === "BUTTON") target = app.querySelector(".discover-hub-submit");
      else if (active.tagName === "A") {
        const href = active.getAttribute("href");
        if (href === "/create") target = app.querySelector(".home-reel__start");
        else if (href === "/discover") target = app.querySelector(".home-reel__browse");
        else {
          const links = Array.from(app.querySelectorAll("a")).filter((a) => a.getAttribute("href") === href);
          target = links.find((a) => a.getClientRects().length > 0 && getComputedStyle(a).visibility === "visible")
            ?? links[0] ?? null;
        }
      }
    }
    if (app && active && (!target || target.closest("[hidden]") || getComputedStyle(target).display === "none")) {
      target = app.querySelector("#main-content");
    }
    if (query) acceptQuery?.(query);
    if (!target) return;
    target.focus({ preventScroll: true });
    if (target instanceof HTMLInputElement && query) {
      const field = target;
      frame = window.requestAnimationFrame(() => {
        if (document.activeElement === field && field.value === query) field.setSelectionRange(start, end);
      });
    }
  };
  const afterInput = () => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(finish);
  };
  for (const type of ["compositionend", "focusout", "keyup", "pointerup", "pointercancel", "click"]) {
    window.addEventListener(type, afterInput, { capture: true, signal: listeners.signal });
  }
  finish();
  return () => {
    listeners.abort();
    window.cancelAnimationFrame(frame);
    if (currentSurface() !== surface) opening.remove();
  };
}
