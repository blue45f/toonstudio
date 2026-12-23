/** 지금 body의 스크롤이 잠겨 있다는 표시. globals.css의 잠금 규칙이 이 속성을 본다. */
export const BODY_SCROLL_LOCKED_ATTRIBUTE = "data-body-scroll-locked";

/**
 * body에 걸린 스크롤 잠금을 html 속성으로 비춘다. 돌려준 함수를 부르면 멈춘다.
 *
 * 모달은 대개 `document.body.style.overflow = "hidden"`만 적는다. html의 `overflow-x: clip`을 함께 풀어야 이 잠금이
 * 화면에 전해지는데, CSS의 `html:has(> body[style*="overflow"])`로 알아내면 앱의 모든 스타일 변경이 문서 전체 계산이 된다
 * (`app/styles/has-selector-cost.contract.test.ts`). body 하나의 속성만 지켜보면 그 비용이 없다.
 */
export function mirrorBodyScrollLock(target: Document = document): () => void {
  const { body, documentElement: root } = target;
  const sync = () => {
    root.toggleAttribute(BODY_SCROLL_LOCKED_ATTRIBUTE, body.style.overflow === "hidden" || body.hasAttribute("data-scroll-locked"));
  };
  const observer = new MutationObserver(sync);
  observer.observe(body, { attributes: true, attributeFilter: ["style", "data-scroll-locked"] });
  sync();
  return () => {
    observer.disconnect();
    root.removeAttribute(BODY_SCROLL_LOCKED_ATTRIBUTE);
  };
}
