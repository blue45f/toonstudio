import { useLayoutEffect, type RefObject } from "react";

/** 탭 줄이 가로로 넘칠 때 잘린 쪽 끝을 흐리게 하고(data-fade-start/end), 현재 항목이 보이도록 가로 스크롤만 맞춘다. */
export function useUnderlineTrack(
  trackRef: RefObject<HTMLElement | null>,
  activeSelector: string,
  activeKey: string,
): void {
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track || typeof window === "undefined") return undefined;
    let disposed = false;
    let frame: number | null = null;
    const syncFade = (revealActive = false) => {
      // 크기와 위치를 먼저 모두 읽는다. 스크롤·흐림을 쓴 뒤 같은 값을 다시 읽지 않는다.
      const width = track.clientWidth;
      const max = Math.max(0, track.scrollWidth - width);
      const overflow = max > 2;
      const rightToLeft = overflow && window.getComputedStyle(track).direction === "rtl";
      const currentLeft = track.scrollLeft;
      let left = currentLeft;
      const active = revealActive && overflow ? track.querySelector<HTMLElement>(activeSelector) : null;
      if (active) {
        const trackBox = track.getBoundingClientRect();
        const activeBox = active.getBoundingClientRect();
        // 화면 세로 스크롤은 건드리지 않고, 가려진 현재 항목만 줄 가운데로 데려온다.
        if (activeBox.left < trackBox.left || activeBox.right > trackBox.right) {
          const offset = activeBox.left - trackBox.left + currentLeft;
          const target = Math.round(offset - (width - activeBox.width) / 2);
          left = rightToLeft ? Math.max(-max, Math.min(0, target)) : Math.min(max, Math.max(0, target));
        }
      }
      // CSS 마스크는 물리적 좌우를 가리킨다. RTL의 scrollLeft는 오른쪽 끝 0부터 음수다.
      const position = rightToLeft ? max + left : left;
      const fadeStart = overflow && position > 2 ? "true" : "false";
      const fadeEnd = overflow && position < max - 2 ? "true" : "false";
      if (left !== currentLeft) track.scrollLeft = left;
      if (track.dataset.fadeStart !== fadeStart) track.dataset.fadeStart = fadeStart;
      if (track.dataset.fadeEnd !== fadeEnd) track.dataset.fadeEnd = fadeEnd;
    };
    const scheduleFade = () => {
      if (disposed || frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        if (!disposed) syncFade();
      });
    };
    syncFade(true);
    track.addEventListener("scroll", scheduleFade, { passive: true });
    // 줄 크기만 보면 개수 배지처럼 탭 내용만 바뀔 때 넘침이 갱신되지 않는다. 탭 요소의 크기와
    // 줄 안의 글자·자식 변화도 다시 잰다(줄 범위만 관찰한다).
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleFade) : null;
    const observeItems = () => {
      if (!resize) return;
      resize.disconnect();
      resize.observe(track);
      for (const item of Array.from(track.children)) resize.observe(item);
    };
    observeItems();
    const mutations = typeof MutationObserver === "function"
      ? new MutationObserver((records) => {
          if (records.some((record) => record.type === "childList" && record.target === track)) observeItems();
          scheduleFade();
        })
      : null;
    mutations?.observe(track, { childList: true, characterData: true, subtree: true });
    return () => {
      disposed = true;
      if (frame !== null) window.cancelAnimationFrame(frame);
      track.removeEventListener("scroll", scheduleFade);
      resize?.disconnect();
      mutations?.disconnect();
    };
  }, [trackRef, activeSelector, activeKey]);
}
