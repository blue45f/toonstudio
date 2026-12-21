/**
 * jsdom 31+는 Element.prototype.{set,release,has}PointerCapture를 제공하지만
 * 합성 PointerEvent(dispatchEvent)의 포인터 ID를 활성 테이블에 등록하지 않아
 * setPointerCapture 호출 직후에도 hasPointerCapture가 false를 반환한다.
 * 브러시 입력 파이프라인 테스트가 실제 브라우저의 포인터 캡처 상태 전이를 검증하도록
 * jsdom 환경에서만 WeakMap 기반 프로토타입 구현을 제공한다.
 * 개별 테스트가 요소 인스턴스에 직접 주입한 스파이/실패 스텁은 프로토타입보다 우선한다.
 */
if (
  typeof Element !== "undefined" &&
  typeof navigator !== "undefined" &&
  navigator.userAgent.includes("jsdom")
) {
  const capturedPointers = new WeakMap<Element, Set<number>>();
  Object.defineProperties(Element.prototype, {
    setPointerCapture: {
      configurable: true,
      writable: true,
      value(this: Element, pointerId: number): void {
        let ids = capturedPointers.get(this);
        if (!ids) {
          ids = new Set<number>();
          capturedPointers.set(this, ids);
        }
        ids.add(pointerId);
      },
    },
    releasePointerCapture: {
      configurable: true,
      writable: true,
      value(this: Element, pointerId: number): void {
        capturedPointers.get(this)?.delete(pointerId);
      },
    },
    hasPointerCapture: {
      configurable: true,
      writable: true,
      value(this: Element, pointerId: number): boolean {
        return capturedPointers.get(this)?.has(pointerId) ?? false;
      },
    },
  });
}
