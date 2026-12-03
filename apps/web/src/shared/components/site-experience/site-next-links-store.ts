import { useLayoutEffect, useSyncExternalStore } from "react";

/**
 * 한 화면에 '다음 작업' 링크 줄을 하나만 두기 위한 작은 저장소.
 * 본문 안 줄(SiteArtSurfaceSpotlight)은 자기 링크를 여기에 올리고, 본문 아래 줄(SiteNextLinks)이 그려지는 동안에는
 * 스스로 숨는다. 아래 줄은 올라온 링크를 자기 링크 뒤에 합쳐 그린다(같은 주소는 한 번만).
 */
export interface SiteNextLinkEntry {
  readonly href: string;
  readonly ko: string;
  readonly en: string;
}

interface Snapshot {
  readonly hostCount: number;
  readonly extraLinks: readonly SiteNextLinkEntry[];
}

const listeners = new Set<() => void>();
const registered = new Map<string, readonly SiteNextLinkEntry[]>();
let hostCount = 0;
let snapshot: Snapshot = { hostCount: 0, extraLinks: [] };

function publish() {
  const seen = new Set<string>();
  const extraLinks: SiteNextLinkEntry[] = [];
  for (const links of registered.values()) {
    for (const link of links) {
      if (seen.has(link.href)) continue;
      seen.add(link.href);
      extraLinks.push(link);
    }
  }
  snapshot = { hostCount, extraLinks };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => snapshot;

export function useSiteNextLinksSnapshot(): Snapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** 본문 안 줄이 자기 링크를 올린다. 화면을 떠나면 내린다. */
export function useRegisterInlineNextLinks(id: string, links: readonly SiteNextLinkEntry[]) {
  // key가 링크 내용을 대표한다(배열 참조가 매번 바뀌어도 다시 올리지 않게).
  const key = links.map((link) => `${link.href}\u0000${link.ko}\u0000${link.en}`).join("\u0001");
  useLayoutEffect(() => {
    const parsed = key === "" ? [] : key.split("\u0001").map((row) => {
      const [href = "", ko = "", en = ""] = row.split("\u0000");
      return { href, ko, en };
    });
    if (parsed.length === 0) return undefined;
    registered.set(id, parsed);
    publish();
    return () => {
      registered.delete(id);
      publish();
    };
  }, [id, key]);
}

/** 본문 아래 줄이 그려지는 동안 '아래 줄 있음'을 알린다. */
export function useRegisterNextLinksHost(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return undefined;
    hostCount += 1;
    publish();
    return () => {
      hostCount -= 1;
      publish();
    };
  }, [active]);
}
