import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { FORBIDDEN, buildManuscriptArt, maxBytesFor, runManuscriptCardsGen } from "./generate-manuscript-cards.mjs";
import { GLYPHS } from "./lib/manuscript-cards/glyphs.mjs";
import { KINDS } from "./lib/manuscript-cards/kinds.mjs";
import { slotProblems } from "./lib/manuscript-cards/labels.mjs";
import { SPOTS } from "./lib/manuscript-cards/palette.mjs";
import { MANUSCRIPT_ART_ENTRIES } from "./lib/manuscript-cards/registry.mjs";
import { SFX_LETTER_STROKES } from "../apps/web/src/shared/components/manuscript/core/sfx-glyph-paths.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const first = buildManuscriptArt();
const HANGUL = /[ㄱ-ㆎ가-힣]/u;
const DOTS_ONLY = /^(?:M-?[\d.]+ -?[\d.]+h0)+$/u;

describe("원고 그림 생성기", () => {
  it("같은 코드면 같은 파일이 나오고 디스크의 파일과 같다(--check 와 같은 판정)", () => {
    const second = buildManuscriptArt();
    expect(second.files.map(([, content]) => content)).toEqual(first.files.map(([, content]) => content));
    const stale = first.files.filter(([file, content]) => readFileSync(file, "utf8") !== content).map(([file]) => path.relative(ROOT, file));
    expect(stale).toEqual([]);
  });

  it("그림 수 — 진입 20그림 40장, 빈 원고 30장, 구역 머리·빈 업로드 각 1장, 장르 6장", () => {
    const count = (kind) => first.rendered.filter((item) => item.entry.kind === kind).length;
    expect(count("entry")).toBe(40);
    expect(count("empty")).toBe(31);
    expect(count("head")).toBe(1);
    expect(count("genre")).toBe(6);
    expect(first.rendered.filter((item) => !item.entry.legacy)).toHaveLength(62);
  });

  it.each(first.rendered.map((item) => [`${item.entry.name}-${item.orient}`, item]))("%s: 종류 규격·용량 상한·금지 참조", (_, item) => {
    const format = KINDS[item.entry.kind].formats[item.orient];
    expect(item.svg).toContain(`viewBox="0 0 ${format.W} ${format.H}"`);
    expect(item.bytes).toBeLessThanOrEqual(maxBytesFor(item.entry));
    for (const pattern of FORBIDDEN) expect(item.svg).not.toMatch(pattern);
  });

  it("그림 안 글자는 번호 숫자뿐이고 한글을 굽지 않는다", () => {
    for (const item of first.rendered) {
      const texts = [...item.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/gu)].map((match) => match[1]);
      expect(texts.filter((text) => !/^\d+$/u.test(text)), item.entry.name).toEqual([]);
      expect(texts.some((text) => HANGUL.test(text)), item.entry.name).toBe(false);
    }
  });

  it("판 색은 면에만 — 판 색 선은 길이 0 망점(점 면)뿐이다", () => {
    for (const item of first.rendered) {
      const spot = SPOTS[item.entry.plate].hex;
      const name = `${item.entry.name}-${item.orient}`;
      expect(item.svg.includes(`stroke="${spot}"`), name).toBe(false);
      const style = item.svg.match(/<style>([\s\S]*?)<\/style>/u)?.[1] ?? "";
      const strokeRules = [...style.matchAll(/\.([a-z]+)\{[^}]*stroke:([^;}]+)/gu)].filter(([, , color]) => color === spot).map(([, cls]) => cls);
      expect(strokeRules, name).toEqual(["ds"]);
      for (const [, d] of item.svg.matchAll(/class="ds"[^>]*\sd="([^"]*)"/gu)) expect(DOTS_ONLY.test(d), name).toBe(true);
      expect(item.svg, name).not.toContain('class="so"');
    }
  });

  it("이름표 자리는 시트 안에 있고 ko·en 둘 다, 폭 상한을 넘지 않는다", () => {
    let slots = 0;
    for (const item of first.rendered) {
      const { sheetRect } = item;
      for (const slot of item.slots) {
        slots += 1;
        expect(slotProblems(slot, { W: item.W, H: item.H, sheetRect }), `${item.entry.name}-${item.orient}`).toEqual([]);
      }
    }
    expect(slots).toBeGreaterThan(20);
  });

  it("구웠던 대사·이름은 이름표 자리로 옮겨졌다", () => {
    const slotText = (name) => first.rendered.filter((item) => item.entry.name === name && item.orient === "wide").flatMap((item) => item.slots.map((slot) => slot.text.ko));
    expect(slotText("draw")).toEqual(["좋아!"]);
    expect(slotText("create")).toEqual(["다 됐다!"]);
    expect(slotText("story-board")).toEqual(["비 오는 저녁,", "우체통 앞.", "여기야!"]);
    expect(slotText("panel-plan")).toEqual(["어?"]);
    expect(slotText("character-turnaround")).toEqual(["앞", "옆", "뒤"]);
    expect(slotText("sketch-to-ink")).toEqual(["냥", "밑그림", "펜 선"]);
  });

  it("story-board 판은 호박이고, 사람 실루엣 부품이 남지 않는다", async () => {
    expect(MANUSCRIPT_ART_ENTRIES.find((entry) => entry.name === "story-board")?.plate).toBe("amber");
    const figures = await import("./lib/manuscript-cards/figures.mjs");
    expect(Object.keys(figures)).toEqual(["catSilhouette"]);
  });

  it("효과음 낱자 획은 화면 부품 표(sfx-glyph-paths.ts)와 같다", () => {
    expect(Object.keys(GLYPHS).sort()).toEqual(Object.keys(SFX_LETTER_STROKES).sort());
    for (const [letter, strokes] of Object.entries(GLYPHS)) {
      const round = (stroke) => stroke.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
      expect(strokes.map(round), letter).toEqual(SFX_LETTER_STROKES[letter].map(round));
    }
  });

  it.each(["draw", "story-board"])("인라인 모듈 %s 는 판을 바꿔 그려지고 움직임 동사를 단다", async (name) => {
    const module = await import(`../apps/web/src/shared/components/manuscript/art/inline/${name}.generated.tsx`);
    const markup = renderToStaticMarkup(createElement(module.default, { plate: "teal" }));
    expect(markup).toMatch(/^<svg viewBox="0 0 960 720"/u);
    expect(markup).toContain("--print-plate:var(--print-plate-teal)");
    expect(markup).toContain('class="pm-plate"');
    expect(markup).toContain('class="pm-pop"');
    expect(markup).toMatch(/class="pm-draw"[^>]*|pathLength="1"/u);
    expect(markup).not.toMatch(/#[0-9a-f]{6}/iu);
    expect(markup).not.toMatch(HANGUL);
  });

  it("caches generated assets by input digest, skips unchanged writes, recovers tampering, and honors check/force", () => {
    const tempRoot = mkdtempSync(joinTempRoot("manuscript-cards-cache-"));
    const cacheFile = path.join(tempRoot, "cache-stamp.json");
    const noop = () => {};
    try {
      const initial = runManuscriptCardsGen({ rootDir: tempRoot, cacheFile, log: noop, errorLog: noop });
      expect(initial.skipped).toBe(false);
      expect(initial.wrote.length).toBeGreaterThan(0);

      const cached = runManuscriptCardsGen({ rootDir: tempRoot, cacheFile, log: noop, errorLog: noop });
      expect(cached.skipped).toBe(true);
      expect(cached.reason).toBe("cache-hit");
      expect(cached.wrote).toEqual([]);

      const sampleRel = initial.wrote[0];
      const sampleFile = path.join(tempRoot, sampleRel);
      const canonical = readFileSync(sampleFile, "utf8");
      const past = new Date("2020-01-01T00:00:00.000Z");
      utimesSync(sampleFile, past, past);
      rmSync(cacheFile);

      const unchangedRun = runManuscriptCardsGen({ rootDir: tempRoot, cacheFile, log: noop, errorLog: noop });
      expect(unchangedRun.skipped).toBe(false);
      expect(unchangedRun.wrote).toEqual([]);
      expect(unchangedRun.unchanged).toContain(sampleRel);
      expect(statSync(sampleFile).mtimeMs).toBe(past.getTime());

      writeFileSync(sampleFile, "// tampered", "utf8");
      const checkRun = runManuscriptCardsGen({ rootDir: tempRoot, check: true, cacheFile, log: noop, errorLog: noop });
      expect(checkRun.skipped).toBe(false);
      expect(checkRun.stale).toContain(sampleRel);

      const recovered = runManuscriptCardsGen({ rootDir: tempRoot, cacheFile, log: noop, errorLog: noop });
      expect(recovered.skipped).toBe(false);
      expect(recovered.wrote).toContain(sampleRel);
      expect(readFileSync(sampleFile, "utf8")).toBe(canonical);

      utimesSync(sampleFile, past, past);
      const forced = runManuscriptCardsGen({ rootDir: tempRoot, force: true, cacheFile, log: noop, errorLog: noop });
      expect(forced.skipped).toBe(false);
      expect(forced.reason).toBe("forced");
      expect(forced.wrote).toContain(sampleRel);
      expect(statSync(sampleFile).mtimeMs).toBeGreaterThan(past.getTime());
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

function joinTempRoot(prefix) {
  return path.join(tmpdir(), prefix);
}
