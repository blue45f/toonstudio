import { describe, expect, it } from "vitest";
import { detectPanels } from "../../panel-detect/panel-detect-core";
import { draftEpisodeSequence, reviewedEpisodes, sequenceEntryIssue, sequencePanelPreview, type EpisodeSequenceInput } from "../story-episode-sequence";
import { panelPeak, referenceTargets } from "./episode-reference";
import { combinePages, measurePage, type ReadBubbles } from "./image-reference";
import { readScriptReference } from "./read-script-reference";

const source = { title: "8화", number: 9, body: "장면 1 — 정류장\n하은: 누가 내 우산을 가져갔어?", synopsis: "", logline: "" };
const input: EpisodeSequenceInput = { source, count: 5, direction: "clue", events: "", finale: "", lead: "", ko: true };

function analyze(raw: string, split = true) {
  const result = readScriptReference(raw, "원고", split);
  if ("error" in result) throw new Error(result.error);
  return result.episodes;
}

describe("대본에서 다시 읽은 연출", () => {
  it("컷 아래의 대사와 컷 번호 옆에 쓴 대사를 같은 기준으로 센다", () => {
    const raw = "# 11화 사라진 표\r\n장면 1 — 역\r\n[컷 5] 소희: 안녕, 철수.\r\n철수: 왔어?\r\n6컷  소희: 무슨 일이야?\r\nEP.12\r\nSCENE 1\r\nCUT 1: 문이 닫힌다.\r\nPanel 2  소희: 가자.";
    const [a, b] = analyze(raw);
    expect(a).toMatchObject({ count: 2, check: false, script: { speakers: 2, scenes: 1, dialogue: 3, ending: "question" } });
    expect(a?.panels[0]).toMatchObject({ number: 5, dialogue: 2, characters: 9 });
    expect(b).toMatchObject({ count: 2, script: { scenes: 1, dialogue: 1, ending: "decision" } });
    expect(JSON.stringify([a, b])).not.toContain("안녕, 철수.");
  });

  it("장면 번호와 컷 표기를 구별하고 번호가 빠지거나 겹치면 확인을 요청한다", () => {
    const [a, b, c] = analyze("1화\n장면 1 — 역\n하은: 왜?\n장면 2 — 집\n문이 닫힌다.\n2화\n컷 2\n컷 2\n컷 6\n3화\n1컷을 그렸다.");
    expect(a).toMatchObject({ check: true, script: { scenes: 2, marked: false } });
    expect(a?.count).toBeGreaterThan(0);
    expect(b).toMatchObject({ count: 3, check: true, script: { numberingIssue: true } });
    expect(c?.script?.marked).toBe(false);
    expect(analyze("1화\n컷 1\n2화\n컷 2", false)).toHaveLength(1);
  });

  it("빈 회차나 지나치게 큰 대본을 그대로 잘라서 쓰지 않는다", () => {
    expect(readScriptReference(" \n", "", true)).toEqual({ error: "empty" });
    expect(readScriptReference("1화\n2화\n대사", "", true)).toEqual({ error: "empty-episode" });
    expect(readScriptReference("가".repeat(120001), "", true)).toEqual({ error: "size" });
    expect(readScriptReference("0".repeat(4097), "", true)).toEqual({ error: "size" });
    expect(readScriptReference(Array.from({ length: 101 }, (_, i) => `${i + 1}화\n글`).join("\n"), "", true)).toEqual({ error: "episodes" });
  });
});

describe("이미지에서 다시 읽은 컷과 말풍선", () => {
  const frame = { width: 90, height: 120, level: "high" as const, warnings: [] };
  const layout = { width: 200, height: 450, level: "high" as const, undetectable: [], panels: [
    { ...frame, order: 2, x: 100, y: 0 },
    { ...frame, order: 1, x: 0, y: 0, height: 150 },
    { ...frame, order: 3, x: 0, y: 220 },
  ] };
  const bubble = { kind: "bubble-text" as const, text: "여기 비밀!", confidence: 0.94, textBox: { x1: 20, x2: 80, y1: 20, y2: 60 } };
  const ocr: ReadBubbles = {
    width: 200, height: 450, bubbles: 5, skippedVertical: 2, skippedEmpty: 1,
    blocks: [
      bubble, { ...bubble, kind: "free-text" }, { ...bubble, confidence: 0.12 },
      { ...bubble, textBox: { ...bubble.textBox, x1: 70, x2: 120 } },
      { ...bubble, textBox: { ...bubble.textBox, x1: 80, x2: 80 } },
    ],
  };

  it("세로로 긴 실제 래스터에서 여백과 컷을 찾고 글자를 읽지 않았을 때는 대사량을 비워 둔다", () => {
    const width = 230, height = 800;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (const top of [15, 240, 540]) {
      for (let y = top; y < top + 190; y++) for (let x = 14; x < 216; x++) {
        const p = (y * width + x) * 4;
        data[p] = data[p + 1] = data[p + 2] = (y * 5 + x * 3) % 130;
      }
    }
    const result = measurePage("원고", detectPanels({ data, width, height }, { readingOrder: "webtoon" }));
    expect(result.panels).toHaveLength(3);
    expect(panelPeak(result.panels, "gap")?.number).toBe(3);
    expect(result.panels[0]?.dialogue).toBeUndefined();
  });

  it("나란한 컷은 최하단을 보고 말풍선은 경계·낮은 신뢰도·효과음을 제외한다", () => {
    const result = measurePage("원고", layout, ocr);
    expect(result.panels.map(item => item.gap)).toEqual([undefined, 0, 70]);
    expect(result.page.ocr).toMatchObject({ bubbles: 5, freeText: 1, weak: 1, unplaced: 2, skippedVertical: 2, skippedEmpty: 1 });
    expect(panelPeak(result.panels, "characters")).toMatchObject({ number: 1, dialogue: 1, characters: 5 });
    expect(JSON.stringify(result)).not.toContain("비밀");
    expect(measurePage("실패", layout, "failed").panels[0]?.characters).toBeUndefined();
    expect(measurePage("회전", layout, { ...ocr, height: 200 }).page.ocr).toBe("dimensions");
  });

  it("파일 경계의 여백을 지어내지 않고 빈 이미지도 표시한다", () => {
    const first = measurePage("먼저", layout);
    const blank = measurePage("빈 파일", { ...layout, panels: [] });
    const report = combinePages("한 화", [first, blank, first]);
    expect(report).toMatchObject({ count: 6, check: true });
    expect(report.panels[3]?.gap).toBeUndefined();
    expect(report.panels.at(-1)?.number).toBe(6);
  });
});

describe("분석에서 회차 초안으로", () => {
  it("작가의 사건과 마지막 장면을 살리고 저장한 기획은 분량 패턴으로 고치지 않는다", () => {
    const saved = { episodeId: "plan-10", title: "보존", body: "장면 1 — 밤\n별이 진다.", targetCutCount: 17 };
    const targets = referenceTargets([1, 2, 8], 5, new Set([1]), "cycle");
    expect(targets).toEqual([1, 0, 8, 1, 2]);
    const rows = draftEpisodeSequence({ ...input, planned: new Map([[10, saved]]), panelTargets: targets ?? [],
      events: "\n\n잃어버린 우산을 찾는다.", finale: "구름이 걷힌다." });
    expect(rows.map(row => row.count)).toEqual(["1", "17", "8", "1", "2"]);
    expect(rows[1]?.draft).toBe(saved);
    expect(rows[2]?.draft.body).toContain("잃어버린 우산을 찾는다.");
    expect(rows[4]?.draft.body).toContain("구름이 걷힌다.");
    expect(rows.map(row => sequenceEntryIssue(row, true))).toEqual(Array(5).fill(""));
    expect(rows.map(row => sequencePanelPreview(row, true)?.beats.length)).toEqual([1, 17, 8, 1, 2]);
    expect(reviewedEpisodes(rows, true)?.map(row => row.targetCutCount)).toEqual([1, 17, 8, 1, 2]);
  });

  it("작가가 지정한 기본 컷 수를 우선한다", () => {
    expect(draftEpisodeSequence({ ...input, panelTargets: [12, 17, 22], defaultPanels: 2 }).map(row => row.count)).toEqual(Array(5).fill("2"));
    expect(draftEpisodeSequence({ ...input, panelTargets: [181] })).toEqual([]);
    expect(referenceTargets([80, 10, 90, 11], 3, new Set(), "median")).toEqual([46, 46, 46]);
  });

  it("새로 짤 화의 수와 목표에 맞춰 총량을 정확히 나눈다", () => {
    const reserved = new Set([1, 3]);
    for (const total of [3, 4, 50, 183, 260, 539, 540]) {
      const result = referenceTargets([180, 2, 1], 5, reserved, "budget", total);
      expect(result?.reduce((a, b) => a + b, 0)).toBe(total);
      expect(result?.filter(n => n > 0)).toHaveLength(3);
      expect(result?.every((n, i) => reserved.has(i) ? n === 0 : n >= 1 && n <= 180)).toBe(true);
    }
    for (const total of [2, 3.5, 541, Infinity]) expect(referenceTargets([1], 5, reserved, "budget", total)).toBeNull();
    expect(referenceTargets([2], 2, reserved, "cycle")).toEqual([2, 0]);
    expect(referenceTargets([2], 1, new Set([0]), "cycle")).toBeNull();
    expect(referenceTargets([0], 1, new Set(), "cycle")).toBeNull();
  });
});
