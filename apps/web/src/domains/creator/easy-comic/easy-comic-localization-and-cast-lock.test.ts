import { describe, expect, it } from "vitest";

import { CHARACTER_CANON_STORAGE_KEY } from "../ai/canon/studio-character-canon";
import { createStarterEasyComicProject } from "./easy-comic-director";
import {
  applyTranslatedComicDialogue,
  loadSavedEasyComicCast,
  saveEasyComicCastToCanon,
  splitComicPanelVertically,
} from "./easy-comic-localization-and-cast-lock";
import { auditComicPanelReadability } from "./easy-comic-readability-qa";

describe("쉬운 웹툰 제작실 — 번역문 반영·세로 2분할·출연진 고정", () => {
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

  it("번역문을 넣을 때 받은 글자만 쓰고 원화·연출은 그대로 둔 채 겹침만 0으로 보정한다", () => {
    const starter = createStarterEasyComicProject("four-cut-grid");
    const source = {
      ...starter,
      panels: starter.panels.map((panel, index) => (index === 2
        // 얼굴이 크게 나오는 3번 컷에서 말풍선을 내려 실제로 겹치게 한다.
        ? { ...panel, bubble: { ...panel.bubble, text: "진짜 좋은 하루였어.", offsetX: 0, offsetY: 140 } }
        : panel)),
    };
    const before = source.panels[2]!;
    expect(auditComicPanelReadability(before, source.formatId).totalFaceOverlapAreaPx).toBeGreaterThan(0);

    const result = applyTranslatedComicDialogue(source, [
      { panelId: before.id, sourceText: before.bubble.text, translatedText: "It was a really good day." },
    ]);
    const after = result.project.panels[2]!;
    expect(result.replaced).toEqual([3]);
    expect(result.truncated).toEqual([]);
    expect(after.bubble.text).toBe("It was a really good day.");
    expect(auditComicPanelReadability(after, source.formatId).totalFaceOverlapAreaPx).toBe(0);
    expect({ ...after, bubble: null }).toEqual({ ...before, bubble: null });
    expect(result.project.panels.filter((_, index) => index !== 2)).toEqual(source.panels.filter((_, index) => index !== 2));
    expect(result.project.promptBundle).toHaveLength(source.panels.length);
  });

  it("번역하는 동안 바뀐 대사와 없어진 컷은 덮어쓰지 않고, 잘리는 컷은 번호로 알린다", () => {
    const starter = createStarterEasyComicProject("vertical-scroll");
    const [first, second] = starter.panels;
    const long = Array.from({ length: 60 }, () => "word").join(" ");
    const result = applyTranslatedComicDialogue(starter, [
      { panelId: first!.id, sourceText: "요청할 때의 옛 대사", translatedText: "Old line" },
      { panelId: second!.id, sourceText: second!.bubble.text, translatedText: long },
      { panelId: "없어진-컷", sourceText: "대사", translatedText: "Line" },
    ]);
    expect(result.replaced).toEqual([2]);
    expect(result.truncated).toEqual([2]);
    expect(result.project.panels[0]).toEqual(first);
    expect(result.project.panels[1]!.bubble.text).toBe(long);

    const untouched = applyTranslatedComicDialogue(starter, [{ panelId: first!.id, sourceText: first!.bubble.text, translatedText: "  " }]);
    expect(untouched.project).toBe(starter);
    expect(untouched.replaced).toEqual([]);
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
