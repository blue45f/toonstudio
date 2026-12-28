import { describe, expect, it } from "vitest";

import {
  PICTURE_BOOK_COMPATIBILITY_NOTICE,
  PICTURE_BOOK_FORMAT,
  PICTURE_BOOK_SCHEMA_VERSION,
  PictureBookAudioAssetSchema,
  PictureBookHotspotSchema,
  buildHotspotAccessibleLabel,
  createDefaultPictureBookGraph,
  extractNodePictureBook,
  parseTsbookJson,
  serializeTsbookJson,
  setNodeSpreadMode,
  updateNodePictureBookInGraph,
  validatePictureBookDocument,
  type PictureBookDocument,
} from "./picture-book-interactive-contract";

function sampleDoc(): PictureBookDocument {
  return {
    format: PICTURE_BOOK_FORMAT,
    schemaVersion: PICTURE_BOOK_SCHEMA_VERSION,
    title: "숲속 작은 문",
    author: "김그림",
    language: "ko",
    trimPresetId: "square-210",
    spreadMode: "spread",
    readingDirection: "ltr",
    audioAssets: {
      knock: {
        id: "knock",
        title: "문 두드리는 소리",
        mediaType: "audio/mpeg",
        sourceUrl: "https://cdn.example.com/knock.mp3",
        durationMs: 1200,
      },
    },
    graph: createDefaultPictureBookGraph("숲속 작은 문"),
  };
}

describe("picture-book-interactive-contract", () => {
  it("유효한 .tsbook 문서를 직렬화 후 왕복 파싱한다", () => {
    const doc = sampleDoc();
    const json = serializeTsbookJson(doc);
    const parsed = parseTsbookJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.format).toBe(PICTURE_BOOK_FORMAT);
    expect(parsed.data.title).toBe("숲속 작은 문");
    expect(parsed.data.graph.nodes).toHaveLength(2);
    expect(PICTURE_BOOK_COMPATIBILITY_NOTICE).toContain("표준 EPUB3는 접근성 텍스트·선택적 오디오 위주");
  });

  it("핫스팟 좌표 범위(0~100), 자막 대체 텍스트 필수, 액션별 필수 필드를 검증한다", () => {
    expect(
      PictureBookHotspotSchema.safeParse({
        id: "hs-ok",
        xPct: 10,
        yPct: 20,
        wPct: 30,
        hPct: 25,
        action: "show-caption",
        captionKo: "작은 종이 울려요.",
      }).success,
    ).toBe(true);

    // x + w > 100
    expect(
      PictureBookHotspotSchema.safeParse({
        id: "hs-oob",
        xPct: 80,
        yPct: 20,
        wPct: 30,
        hPct: 20,
        action: "show-caption",
        captionKo: "넘침",
      }).success,
    ).toBe(false);

    // 자막 대체 텍스트 누락
    expect(
      PictureBookHotspotSchema.safeParse({
        id: "hs-no-cap",
        xPct: 10,
        yPct: 10,
        wPct: 20,
        hPct: 20,
        action: "play-sfx",
        sfxAudioId: "knock",
        captionKo: "   ",
      }).success,
    ).toBe(false);

    // play-sfx 오디오 ID 누락
    expect(
      PictureBookHotspotSchema.safeParse({
        id: "hs-no-audio",
        xPct: 10,
        yPct: 10,
        wPct: 20,
        hPct: 20,
        action: "play-sfx",
        captionKo: "노크 소리",
      }).success,
    ).toBe(false);

    // goto-node 대상 누락
    expect(
      PictureBookHotspotSchema.safeParse({
        id: "hs-no-target",
        xPct: 10,
        yPct: 10,
        wPct: 20,
        hPct: 20,
        action: "goto-node",
        captionKo: "다음 장으로 이동",
      }).success,
    ).toBe(false);
  });

  it("오디오 경로 검증은 위험 스킴과 프로토콜 상대 URL(//)을 차단한다", () => {
    expect(
      PictureBookAudioAssetSchema.safeParse({
        id: "bad-js",
        title: "위험",
        mediaType: "audio/mpeg",
        sourceUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      PictureBookAudioAssetSchema.safeParse({
        id: "bad-proto",
        title: "외부 상대",
        mediaType: "audio/mpeg",
        sourceUrl: "//evil.example/a.mp3",
      }).success,
    ).toBe(false);
    expect(
      PictureBookAudioAssetSchema.safeParse({
        id: "ok-rel",
        title: "내부 상대",
        mediaType: "audio/mp4",
        sourceUrl: "/audio/chime.m4a",
      }).success,
    ).toBe(true);
  });

  it("BranchingNarrativeGraph 어댑터가 단면/펼침면과 레거시 node.hotspots를 중복 없이 통합한다", () => {
    const base = createDefaultPictureBookGraph();
    const withLegacy = {
      ...base,
      nodes: base.nodes.map((node, idx) =>
        idx === 0
          ? {
              ...node,
              hotspots: [
                { id: "hs-door", xPct: 1, yPct: 1, wPct: 10, hPct: 10, action: "show-caption" as const, captionKo: "중복" },
                { id: "hs-legacy", xPct: 5, yPct: 5, wPct: 15, hPct: 15, action: "show-caption" as const, captionKo: "옛 항목" },
              ],
            }
          : node,
      ),
    };
    const merged = extractNodePictureBook(withLegacy.nodes[0]!);
    expect(merged.hotspots.map((hs) => hs.id)).toEqual(["hs-door", "hs-legacy"]);

    const single = setNodeSpreadMode(withLegacy, "page-1", "single");
    expect(extractNodePictureBook(single.nodes[0]!).spreadMode).toBe("single");

    const updated = updateNodePictureBookInGraph(single, "page-1", (pb) => ({
      ...pb,
      hotspots: [{ id: "hs-new", xPct: 10, yPct: 10, wPct: 20, hPct: 20, action: "goto-node", targetNodeId: "missing", captionKo: "이동" }],
    }));
    const doc = { ...sampleDoc(), graph: updated };
    expect(validatePictureBookDocument(doc).valid).toBe(false);
    expect(parseTsbookJson("{broken").ok).toBe(false);
  });

  it("자막이 비어 있는 원본 그래프 핫스팟에도 접근성 대체 라벨을 생성한다", () => {
    const titles = new Map([["page-2", "따뜻한 다락방"]]);
    expect(
      buildHotspotAccessibleLabel({ id: "h1", xPct: 0, yPct: 0, wPct: 10, hPct: 10, action: "goto-node", targetNodeId: "page-2" }, titles),
    ).toBe("따뜻한 다락방로 이동");
    expect(
      buildHotspotAccessibleLabel({ id: "h2", xPct: 0, yPct: 0, wPct: 10, hPct: 10, action: "play-sfx", sfxAudioId: "bell" }),
    ).toBe("효과음 재생 (bell)");
  });
});
