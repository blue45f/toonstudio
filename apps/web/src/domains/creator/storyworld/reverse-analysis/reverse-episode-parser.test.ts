import { describe, expect, it } from "vitest";

import {
  mergeUploadedEpisodeFiles,
  parseEpisodeSourcesFromJsonText,
  parseEpisodeSourcesFromText,
} from "./reverse-episode-parser";

describe("reverse-episode-parser JSON 업로드 안전성", () => {
  it("깨진 .json 파일은 산문 원고로 무음 폴백하지 않고 경고를 반환한다", () => {
    const broken = parseEpisodeSourcesFromJsonText("{ invalid json", "테스트", "broken.json");
    expect(broken.ok).toBe(false);
    if (!broken.ok) {
      expect(broken.warning).toContain("broken.json");
      expect(broken.warning).toContain("JSON 문법");
    }

    const merged = mergeUploadedEpisodeFiles([{ name: "broken.json", text: "{ bad: true" }], "프로젝트");
    expect(merged.episodes).toEqual([]);
    expect(merged.displaySourceText).toBe("");
    expect(merged.warnings).toHaveLength(1);
    expect(merged.warnings[0]).toContain("broken.json");
  });

  it("미지원 구조와 빈 회차 .json 파일을 서로 다른 경고로 구분한다", () => {
    for (const payload of [
      { foo: "bar" },
      [1, 2, 3],
      [{ foo: "bar" }],
      { episodes: [1, 2, 3] },
      { episodes: [{ foo: "bar" }] },
    ]) {
      const unsupported = mergeUploadedEpisodeFiles([{ name: "meta.json", text: JSON.stringify(payload) }]);
      expect(unsupported.episodes).toEqual([]);
      expect(unsupported.warnings).toHaveLength(1);
      expect(unsupported.warnings[0]).toContain("지원하는 회차 배열");
      expect(unsupported.warnings[0]).not.toContain("비어 있어");
    }

    for (const payload of [
      [],
      { episodes: [] },
      [{ title: "1화", text: "   " }],
      { text: "" },
    ]) {
      const empty = mergeUploadedEpisodeFiles([{ name: "empty.json", text: JSON.stringify(payload) }]);
      expect(empty.episodes).toEqual([]);
      expect(empty.warnings).toHaveLength(1);
      expect(empty.warnings[0]).toContain("JSON에 분석할 회차 텍스트나 장면이 비어 있어 건너뛰었어요.");
      expect(empty.warnings[0]).not.toContain("지원하는 회차 배열");
    }
  });

  it("혼합 회차 배열에서 읽을 수 있는 원고와 원래 회차 위치를 보존한다", () => {
    const payload = [null, { text: "첫 원고" }, 42, { rawText: " ", content: "다음 원고", episodeNumber: 7 }, { script: "미지원" }];
    for (const value of [payload, { episodes: payload }]) {
      const result = parseEpisodeSourcesFromJsonText(JSON.stringify(value));
      expect(result).toMatchObject({ ok: true, episodes: [
        { episodeNumber: 2, rawText: "첫 원고" },
        { episodeNumber: 7, rawText: "다음 원고" },
      ] });
      expect(parseEpisodeSourcesFromText(JSON.stringify(value)).map(({ rawText }) => rawText))
        .toEqual(["첫 원고", "다음 원고"]);
    }
  });

  it("본문을 읽을 수 없는 회차 객체는 빈 원고로 오인하지 않는다", () => {
    for (const entry of [
      { title: "1화" }, { script: "본문" }, { scene: "본문" },
      { episodeNumber: 1, content: ["본문"] }, { text: "", script: "본문" },
      { title: "1화", text: "", scene: { description: "본문" } },
      { rawText: null }, { title: "1화", description: "본문" },
    ]) {
      for (const payload of [entry, [entry], { episodes: [entry] }]) {
        const result = parseEpisodeSourcesFromJsonText(JSON.stringify(payload));
        expect(result).toMatchObject({ ok: false, warning: expect.stringContaining("지원하는 회차 배열") });
      }
    }
  });

  it("정상 .txt와 깨진 .json을 함께 올리면 정상 회차만 병합하고 경고를 함께 반환한다", () => {
    const merged = mergeUploadedEpisodeFiles([
      { name: "bad.json", text: "[{broken" },
      { name: "ep1.txt", text: '1화: 시작\n서준: "도착했어."' },
    ]);
    expect(merged.episodes).toHaveLength(1);
    expect(merged.episodes[0]?.episodeNumber).toBe(1);
    expect(merged.warnings).toHaveLength(1);
    expect(merged.warnings[0]).toContain("bad.json");
    expect(merged.displaySourceText).toContain("1화: 시작");
  });

  it("확장자가 .txt이고 대괄호 컷 표기로 시작하는 일반 원고는 JSON 경고 없이 파싱한다", () => {
    const script = '[컷 1] 옥상\n서준: "여기야."';
    expect(parseEpisodeSourcesFromText(script)).toHaveLength(1);
    const merged = mergeUploadedEpisodeFiles([{ name: "ep1.txt", text: script }]);
    expect(merged.episodes).toHaveLength(1);
    expect(merged.warnings).toEqual([]);
  });
});
