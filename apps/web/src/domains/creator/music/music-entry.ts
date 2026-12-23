import type { MusicOstStepId } from "./music-ost-flow";

export interface MusicEntry {
  readonly step: MusicOstStepId;
  readonly otherWay?: "import" | "tools";
}

const ENTRIES: Readonly<Record<string, MusicEntry>> = {
  "#music-brief": { step: "brief" },
  "#music-generate": { step: "create" },
  "#music-import": { step: "create", otherWay: "import" },
  "#music-library": { step: "listen" },
  "#music-publish": { step: "connect" },
};

/** 안내서와 다른 화면이 짚어 준 자리(`#music-import` 등)를 만들기 판의 단계로 바꾼다. */
export function musicEntryFromHash(hash: string): MusicEntry | null {
  return ENTRIES[hash] ?? null;
}
