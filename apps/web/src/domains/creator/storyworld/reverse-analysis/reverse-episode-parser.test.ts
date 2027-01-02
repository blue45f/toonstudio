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

  it("미지원 구조 또는 빈 회차 .json 파일도 건너뛰고 경고를 남긴다", () => {
    const unsupported = mergeUploadedEpisodeFiles([{ name: "meta.json", text: JSON.stringify({ hello: "world" }) }]);
    expect(unsupported.episodes).toEqual([]);
    expect(unsupported.warnings[0]).toContain("지원하는 회차 배열");

    const emptyEpisodes = mergeUploadedEpisodeFiles([
      { name: "empty.json", text: JSON.stringify([{ episodeNumber: 1, title: "빈 화", text: "   " }]) },
    ]);
    expect(emptyEpisodes.episodes).toEqual([]);
    expect(emptyEpisodes.warnings).toHaveLength(1);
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
