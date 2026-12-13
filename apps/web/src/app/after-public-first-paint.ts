// Bound the wait if the public route never paints its opening content.
const PUBLIC_FIRST_PAINT_TIMEOUT_MS = 2_000;

let ready: Promise<void> | undefined;

/**
 * 홈의 원화나 작품 탐색의 검색창이 먼저 응답할 수 있게 보조 기능의 요청을 모아 둔다.
 * 작업실, 로그인, 파일 열기, 저장, 계정 동기화는 이 경로를 거치지 않는다.
 */
export function afterPublicFirstPaint<T>(start: () => Promise<T>): Promise<T> {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return start();
  const path = window.location.pathname;
  const home = path === "/";
  if ((!home && path !== "/discover" && path !== "/discover/") || window.location.hash ||
    document.hidden || !navigator.onLine) return start();
  ready ??= new Promise<void>((resolve) => {
    let frame = 0;
    let done = false;
    const listeners = new window.AbortController();
    const options = { capture: true, once: true, passive: true, signal: listeners.signal };
    const finish = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      listeners.abort();
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      resolve();
    };
    const onReady = () => {
      if (done || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(finish);
      });
    };
    const inspect = () => {
      if (window.location.pathname !== path) return finish();
      const hero = document.querySelector(home ? ".home-reel__stage" : "#discover-title");
      if (!hero) return;
      observer.disconnect();
      const picture = home ? hero.querySelector("img") : null;
      if (picture && !picture.complete) {
        picture.addEventListener("load", onReady, options);
        picture.addEventListener("error", onReady, options);
      } else {
        onReady();
      }
    };
    const observer = new window.MutationObserver(inspect);
    const timeout = window.setTimeout(finish, PUBLIC_FIRST_PAINT_TIMEOUT_MS);
    for (const event of ["keydown", "pointerdown", "touchstart", "wheel", "online", "offline", "pagehide", "popstate"]) {
      window.addEventListener(event, finish, options);
    }
    observer.observe(document.getElementById("root") ?? document.body, { childList: true, subtree: true });
    inspect();
  });
  return ready.then(start);
}
