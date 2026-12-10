import { useLayoutEffect, type RefObject } from "react";

function scrollTrackTo(track: HTMLElement, left: number): void {
  track.scrollLeft = left;
}

/** 탭 줄이 가로로 넘칠 때 잘린 쪽 끝을 흐리게 하고(data-fade-start/end), 현재 항목이 보이도록 가로 스크롤만 맞춘다. */
export function useUnderlineTrack(
  trackRef: RefObject<HTMLElement | null>,
  activeSelector: string,
  activeKey: string,
): void {
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track || typeof window === "undefined") return undefined;
    const syncFade = () => {
      const max = track.scrollWidth - track.clientWidth;
      const overflow = max > 2;
      track.dataset.fadeStart = overflow && track.scrollLeft > 2 ? "true" : "false";
      track.dataset.fadeEnd = overflow && track.scrollLeft < max - 2 ? "true" : "false";
    };
    const active = track.querySelector<HTMLElement>(activeSelector);
    if (active && track.scrollWidth > track.clientWidth + 2) {
      const trackBox = track.getBoundingClientRect();
      const activeBox = active.getBoundingClientRect();
      // 화면 세로 스크롤은 건드리지 않고, 가려진 현재 항목만 줄 가운데로 데려온다.
      if (activeBox.left < trackBox.left || activeBox.right > trackBox.right) {
        const offset = activeBox.left - trackBox.left + track.scrollLeft;
        scrollTrackTo(track, Math.max(0, Math.round(offset - (track.clientWidth - activeBox.width) / 2)));
      }
    }
    syncFade();
    track.addEventListener("scroll", syncFade, { passive: true });
    // 줄 크기만 보면 개수 배지처럼 탭 내용만 바뀔 때 넘침이 갱신되지 않는다. 탭 요소의 크기와
    // 줄 안의 글자·자식 변화도 다시 잰다(줄 범위만 관찰한다).
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(syncFade) : null;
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
          syncFade();
        })
      : null;
    mutations?.observe(track, { childList: true, characterData: true, subtree: true });
    return () => {
      track.removeEventListener("scroll", syncFade);
      resize?.disconnect();
      mutations?.disconnect();
    };
  }, [trackRef, activeSelector, activeKey]);
}
