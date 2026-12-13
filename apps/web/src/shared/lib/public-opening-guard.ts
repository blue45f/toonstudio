export type PublicEntry = "home" | "discover";

export function currentSurface(): PublicEntry | null {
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
