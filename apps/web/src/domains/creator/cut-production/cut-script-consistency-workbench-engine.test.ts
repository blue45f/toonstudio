import { describe, expect, it } from "vitest";

import type { El, FrameEl, ImageEl } from "../studio-element-model";
import { CUT_PSD_FOLDERS, parseHexRgb, type CutRgbaBuffer } from "./cut-production-types";
import {
  analyzeScriptToStoryboardCuts, composeScriptDraftFromTags, countCutReferencedAssets,
  extractConsistencyAssetSlots, generatePairedCharacterSheetTenPack, importCrossProjectConsistencySlots,
  mapScriptVerbatimToCuts, planEmptyCutBatchQueue, recommendEmptyOrBridgeCutScenes,
  parseConsistencyAssetsArchive, serializeConsistencyAssetsArchive,
  removeOrClearConsistencySlot, rewriteScriptDraftWithDirection, SCRIPT_WORKBENCH_FORMAT_IDS,
  SCRIPT_WORKBENCH_FORMATS, toggleCutAssetReference, type ConsistencyAssetSlot,
} from "./cut-script-consistency-workbench-engine";

function inspectPixels(buf: CutRgbaBuffer, inkHex: string) {
  const ink = parseHexRgb(inkHex);
  let opaque = 0; let inkMatches = 0; let nonInkOpaque = 0;
  for (let i = 0; i < buf.data.length; i += 4) {
    if (buf.data[i + 3]! === 0) continue;
    opaque += 1;
    if (buf.data[i] === ink.r && buf.data[i + 1] === ink.g && buf.data[i + 2] === ink.b) inkMatches += 1;
    else nonInkOpaque += 1;
  }
  return { opaque, inkMatches, nonInkOpaque, cornerAlpha: buf.data[3]! };
}

const makeFrame = (id: string, y: number): FrameEl => ({ id, type: "frame", x: 40, y, width: 400, height: 300 });
const makeImg = (id: string, x: number, y: number, extra?: Partial<ImageEl>): ImageEl => (
  { id, type: "image", src: "data:image/png;base64,AA==", x, y, width: 320, height: 240, rotation: 0, ...extra }
);

describe("cut-script-consistency-workbench-engine", () => {
  it("7종 포맷 메타데이터와 태그 기반 대본 초안·3개 후속 질문을 생성한다", () => {
    expect(SCRIPT_WORKBENCH_FORMAT_IDS).toHaveLength(7);
    for (const id of SCRIPT_WORKBENCH_FORMAT_IDS) {
      expect(SCRIPT_WORKBENCH_FORMATS[id].labelKo.length).toBeGreaterThan(0);
      expect(SCRIPT_WORKBENCH_FORMATS[id].aspectRatio).toContain(":");
      expect(SCRIPT_WORKBENCH_FORMATS[id].recommendedCutCount).toBeGreaterThanOrEqual(4);
    }
    const draft = composeScriptDraftFromTags({
      format: "webtoon-scroll", genreKo: "스릴러", moodKo: "긴장감", targetAudienceKo: "20대",
      lengthPreset: "short", logline: "비 오는 골목에서 열쇠를 찾는다.", worldSettingKo: "빗속 뒷골목",
    });
    expect(draft.cutCount).toBe(4);
    expect(draft.draftText).toContain("[컷 1]");
    expect(draft.draftText).toContain("[컷 4]");
    expect(draft.draftText).toContain("빗속 뒷골목");
    expect(draft.followUpQuestions).toHaveLength(3);
    expect(draft.summaryKo).toContain("웹툰 스크롤");
  });

  it("생성 대본의 이름 조사를 받침에 맞추고 작가 입력은 바꾸지 않는다", () => {
    const draft = composeScriptDraftFromTags({
      format: "webtoon-scroll", genreKo: "스릴러", moodKo: "긴장감", targetAudienceKo: "20대", lengthPreset: "long",
    });
    expect(draft.draftText).toContain("서윤이 들어선다");
    expect(draft.draftText).toContain("태오가 앞을 가로막으며");
    expect(draft.followUpQuestions[0]).toContain("서윤이");
    expect(draft.followUpQuestions[1]).toContain("태오와의 관계");
    expect([draft.draftText, ...draft.followUpQuestions].join("\n")).not.toMatch(/이\(가\)|와\(과\)/u);
    const authored = "이름이(가) 있는 작가 메모";
    const withInput = composeScriptDraftFromTags({
      format: "webtoon-scroll", genreKo: "스릴러", moodKo: "긴장감", targetAudienceKo: "20대", lengthPreset: "short", logline: authored,
    });
    expect(withInput.draftText).toContain(authored);
    const proposals = recommendEmptyOrBridgeCutScenes({ prevSummaryKo: "장면 ABC!", format: "webtoon-scroll" });
    expect(proposals[2].actionSummaryKo).toContain('"장면 ABC!" 장면과 연결되는');
  });

  it("지시어 재작성이 [컷 N] 구조를 보존하며 톤·길이를 결정적으로 변환한다", () => {
    const base = composeScriptDraftFromTags({
      format: "short-drama", genreKo: "로맨스", moodKo: "설렘", targetAudienceKo: "20대", lengthPreset: "medium",
    });
    const cynical = rewriteScriptDraftWithDirection(base.draftText, "냉소적");
    const intense = rewriteScriptDraftWithDirection(base.draftText, "강렬하게");
    const warm = rewriteScriptDraftWithDirection(base.draftText, "감성적으로");
    const expanded = rewriteScriptDraftWithDirection(base.draftText, "대사 늘리기");
    const concise = rewriteScriptDraftWithDirection(base.draftText, "짧게 압축");
    for (const res of [cynical, intense, warm, expanded, concise]) {
      expect(res.preservedCutCount).toBe(base.cutCount);
      for (let i = 1; i <= base.cutCount; i += 1) expect(res.draftText).toContain(`[컷 ${i}]`);
    }
    expect(cynical.draftText).toContain("대단한 일도 아니지만");
    expect(intense.draftText).toContain("!");
    expect(warm.draftText).toContain("천천히 말해도 괜찮아");
    expect(expanded.draftText.length).toBeGreaterThan(base.draftText.length);
    expect(concise.draftText.length).toBeLessThan(base.draftText.length);
  });

  it("입력 모드별 콘티 분석과 무과금 1:1 무손실 매핑이 정확히 동작한다", () => {
    const scriptText = `[컷 1] (장소: 옥상 / 샷: 와이드 / 감정: 긴장)\n지문: 서윤이 검은 우산을 들고 서 있다. (소품: 우산, 열쇠)\n서윤: "늦었네."\n\n[컷 2] (장소: 옥상 / 샷: 클로즈업 / 감정: 결의)\n지문: 태오가 손전등을 켠다.\n태오: "지금 확인하자."`;
    const analyzed = analyzeScriptToStoryboardCuts({ text: scriptText, inputMode: "script", format: "webtoon-scroll" });
    expect(analyzed).toHaveLength(2);
    expect(analyzed[0]).toMatchObject({ id: "cut-1", index: 1, shotType: "wide", speaker: "서윤", dialogue: "늦었네.", locationKo: "옥상" });
    expect(analyzed[0]!.propHints).toEqual(expect.arrayContaining(["우산", "열쇠"]));

    const novel = analyzeScriptToStoryboardCuts({ text: `비 갠 카페 창가에 앉았다. "편지 가져왔어?" 하윤이 물었다.`, inputMode: "novel-story", format: "instatoon-square", worldSettingKo: "비 갠 카페" });
    expect(novel.some((c) => c.dialogue === "편지 가져왔어?" && c.speaker === "하윤")).toBe(true);

    const rough = analyzeScriptToStoryboardCuts({ text: "- 1컷: 골목 전경\n- 2컷: 열쇠 클로즈업", inputMode: "rough-notes", format: "video-storyboard" });
    expect(rough).toHaveLength(2);

    const verbatim = mapScriptVerbatimToCuts(scriptText, "webtoon-scroll");
    expect(verbatim).toHaveLength(2);
    expect(verbatim[0]!.dialogue).toBe("늦었네.");
    expect(verbatim[1]!.actionSummaryKo).toContain("태오가 손전등을 켠다.");
  });

  it("3분류 일관성 슬롯 추출·2단계 삭제·타 프로젝트 가져오기·컷 참조 토글을 검증한다", () => {
    const cuts = analyzeScriptToStoryboardCuts({
      text: `[컷 1] (장소: 야간 골목)\n지문: 우산을 펼친다. (소품: 우산)\n서윤: "출발하자."\n\n[컷 2] (장소: 야간 골목)\n태오: "열쇠 챙겼어?"`,
      inputMode: "script", format: "webtoon-scroll",
    });
    const slots = extractConsistencyAssetSlots(cuts);
    expect(slots.map((s) => s.category)).toEqual(expect.arrayContaining(["character", "background", "prop"]));
    const target = slots.find((s) => s.category === "character" && s.name === "서윤")!;
    const filled: ConsistencyAssetSlot[] = slots.map((s) => (s.id === target.id ? { ...s, imageDataUrl: "data:image/png;base64,AAA=" } : s));

    const first = removeOrClearConsistencySlot(filled, target.id);
    expect(first.action).toBe("cleared-image");
    expect(first.slots.find((s) => s.id === target.id)?.imageDataUrl).toBeNull();
    const second = removeOrClearConsistencySlot(first.slots, target.id);
    expect(second.action).toBe("deleted-slot");
    expect(second.slots.some((s) => s.id === target.id)).toBe(false);

    const imported = importCrossProjectConsistencySlots(filled, [
      { id: "ext-1", category: "character", name: "서윤", descriptionKo: "외부 서윤", imageDataUrl: "data:image/png;base64,EXT=", referencedCutIds: ["other-1"] },
      { id: "ext-2", category: "character", name: "태오", descriptionKo: "외부 태오", imageDataUrl: "data:image/png;base64,TAEO=", referencedCutIds: ["other-2"], sourceProjectId: "proj-prev" },
      { id: "ext-3", category: "prop", name: "회중시계", descriptionKo: "신규 소품", imageDataUrl: "data:image/png;base64,CLK=", referencedCutIds: [] },
    ]);
    expect(imported).toMatchObject({ filledCount: 1, skippedCount: 1, addedCount: 1 });
    expect(imported.slots.find((s) => s.name === "서윤")?.imageDataUrl).toBe("data:image/png;base64,AAA=");
    expect(imported.slots.find((s) => s.name === "태오")?.imageDataUrl).toBe("data:image/png;base64,TAEO=");

    const off = toggleCutAssetReference(slots, target.id, "cut-1");
    expect(countCutReferencedAssets(off, "cut-1").character).toBe(0);
    expect(countCutReferencedAssets(toggleCutAssetReference(off, target.id, "cut-1"), "cut-1").character).toBe(1);
  });

  it("실제 PNG 소재 파일을 교환하고 원본 프로젝트 밖의 컷 참조·위험한 이미지 형식을 가져오지 않는다", () => {
    const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4KsAAAAASUVORK5CYII=";
    const asset: ConsistencyAssetSlot = { id: "asset-a", category: "character", name: "서윤", descriptionKo: "원본 소재", imageDataUrl, referencedCutIds: ["source-cut"], sourceProjectId: "source" };
    const json = serializeConsistencyAssetsArchive([asset]);
    expect(parseConsistencyAssetsArchive(json)).toEqual([{ ...asset, referencedCutIds: [] }]);
    expect(() => serializeConsistencyAssetsArchive([{ ...asset, imageDataUrl: "data:image/svg+xml;base64,AA==" }])).toThrow();
    expect(() => serializeConsistencyAssetsArchive([{ ...asset, imageDataUrl: "data:image/png;base64,AAAA" }])).toThrow();
    expect(() => serializeConsistencyAssetsArchive([asset, asset])).toThrow();
    expect(() => parseConsistencyAssetsArchive('{"schema":"unrelated","slots":[]}')).toThrow();
  });

  it("5앵글×2쌍 캐릭터 시트 10장(투명 순수 선화 + 선화 없는 밑색)과 5×2 미리보기 시트를 생성한다", () => {
    const pack = generatePairedCharacterSheetTenPack({
      characterName: "서윤",
      palette: { hair: "#3B2848", skin: "#F7D9C4", primaryOutfit: "#446894", secondaryOutfit: "#2C3A4E", accent: "#D96652", inkColor: "#141218" },
      width: 96, height: 128,
    });
    expect(pack.pairs.map((p) => p.labelKo)).toEqual(["정면 기본", "반측면 대화", "감정 클로즈업", "액션 포즈", "측면·후면"]);
    expect(pack.layers).toHaveLength(10);
    expect([pack.previewSheet.width, pack.previewSheet.height]).toEqual([96 * 5, 128 * 2]);
    const opaqueCounts = pack.pairs.map((pair) => {
      expect(pair.lineartLayer.source).toEqual({ isServerAi: false });
      expect(pair.flatColorLayer.source).toEqual({ isServerAi: false });
      expect(pair.lineartLayer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
      const line = inspectPixels(pair.lineartLayer.rgba, "#141218");
      const flat = inspectPixels(pair.flatColorLayer.rgba, "#141218");
      expect(line.cornerAlpha).toBe(0); expect(line.opaque).toBeGreaterThan(120); expect(line.nonInkOpaque).toBe(0);
      expect(flat.cornerAlpha).toBe(0); expect(flat.opaque).toBeGreaterThan(400); expect(flat.inkMatches).toBe(0);
      return flat.opaque;
    });
    expect(new Set(opaqueCounts).size).toBeGreaterThanOrEqual(4);
    expect(() => generatePairedCharacterSheetTenPack({ characterName: "오류", palette: {}, width: 0, height: 100 })).toThrow(RangeError);
  });

  it("빈 컷 일괄 생성 큐와 브리지·빈 컷 3건 제안을 검증한다", () => {
    const frames = [makeFrame("f1", 0), makeFrame("f2", 340), makeFrame("f3", 680), makeFrame("f4", 1020), makeFrame("f5", 1360), makeFrame("f6", 1700)];
    const elements: El[] = [...frames, makeImg("img-clipped", 900, 900, { frameClipId: "f1" }), makeImg("img-overlap", 60, 360), makeImg("img-hidden", 60, 700, { hidden: true })];
    const slots: ConsistencyAssetSlot[] = [
      { id: "slot-filled-only", category: "character", name: "서윤", descriptionKo: "", imageDataUrl: null, referencedCutIds: ["f1"] },
      { id: "slot-missing-empty", category: "background", name: "옥상", descriptionKo: "", imageDataUrl: null, referencedCutIds: ["f3", "f5"] },
      { id: "slot-ready", category: "prop", name: "열쇠", descriptionKo: "", imageDataUrl: "data:image/png;base64,AA==", referencedCutIds: ["f4"] },
    ];
    const plan = planEmptyCutBatchQueue({ frames, elements, slots });
    expect(plan).toMatchObject({
      skippedFilledFrameIds: ["f1", "f2"],
      queuedEmptyFrameIds: ["f3", "f4", "f5", "f6"],
      preGenerateMissingSlotIds: ["slot-missing-empty"],
      batches: [["f3", "f4", "f5"], ["f6"]],
      maxConcurrency: 3,
    });
    const bridge = recommendEmptyOrBridgeCutScenes({ prevSummaryKo: "옥상에서 열쇠를 꺼낸다", nextSummaryKo: "골목으로 뛰어내린다", format: "webtoon-scroll" });
    const empty = recommendEmptyOrBridgeCutScenes({ format: "promo-shortform" });
    expect(bridge).toHaveLength(3);
    expect(empty).toHaveLength(3);
    expect(bridge[0].actionSummaryKo).toContain("열쇠를 꺼낸다");
    expect(bridge.every((p) => p.id && p.titleKo && p.shotType && p.reasonKo)).toBe(true);
  });
});
