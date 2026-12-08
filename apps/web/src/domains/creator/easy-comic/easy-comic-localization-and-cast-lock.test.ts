import { describe, expect, it } from "vitest";

import { CHARACTER_CANON_STORAGE_KEY } from "../ai/canon/studio-character-canon";
import { createStarterEasyComicProject } from "./easy-comic-director";
import {
  loadSavedEasyComicCast,
  regenerateLocalizedComicBubble,
  saveEasyComicCastToCanon,
  splitComicPanelVertically,
} from "./easy-comic-localization-and-cast-lock";

describe("쉬운 웹툰 제작실 — 다국어 말풍선·세로 2분할·출연진 고정", () => {
  it("세로 2분할은 한 컷의 도입/반응 대사를 2개 패널로 의미 분리하고 얼굴 겹침을 피한다", () => {
    const starter = createStarterEasyComicProject("four-cut-grid");
    const updated = {
      ...starter,
      panels: starter.panels.map((p, idx) =>
        idx === 0
          ? {
              ...p,
              bubble: {
                ...p.bubble,
                text: "비 오는 정류장에 혼자 서 있었어. 그때 네가 우산을 내밀었지!",
              },
            }
          : p,
      ),
    };

    const split = splitComicPanelVertically(updated, 0);
    expect(split.panels).toHaveLength(5);
    expect(split.panels[0]!.caption).toContain("도입");
    expect(split.panels[1]!.caption).toContain("반응");
    expect(split.panels[0]!.bubble.text).toContain("정류장");
    expect(split.panels[1]!.bubble.text).toContain("우산");
    expect(split.promptBundle).toHaveLength(5);
  });

  it("다국어 말풍선 재생성은 패널 원화를 유지한 채 겹침을 0으로 보정한다", () => {
    const starter = createStarterEasyComicProject("vertical-scroll");
    const panel = {
      ...starter.panels[0]!,
      bubble: {
        ...starter.panels[0]!.bubble,
        offsetX: 0,
        offsetY: 160, // 의도적으로 얼굴 위치 근처로 내려 겹침 유도
      },
    };
    const res = regenerateLocalizedComicBubble({
      panel,
      targetLocale: "en",
      formatId: "vertical-scroll",
    });
    expect(res.nextBubble.text).not.toBe(panel.bubble.text);
    expect(res.afterOverlapAreaPx).toBe(0);
    expect(res.resolvesCollision).toBe(true);
  });

  it("출연진 외형 저장 시 캐스트 락과 CharacterCanonSheet 문서에 모두 기록되고 복원된다", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    const starter = createStarterEasyComicProject("four-cut-grid");
    const saved = saveEasyComicCastToCanon(starter.characters, storage);
    expect(saved).toBe(starter.characters.length);
    const canonRaw = map.get(CHARACTER_CANON_STORAGE_KEY);
    expect(canonRaw).toBeTruthy();
    expect(canonRaw).toContain(starter.characters[0]!.name);

    const reloaded = loadSavedEasyComicCast(storage);
    expect(reloaded).toHaveLength(starter.characters.length);
    expect(reloaded?.[0]?.outfitColor).toBe(starter.characters[0]!.outfitColor);
  });
});
