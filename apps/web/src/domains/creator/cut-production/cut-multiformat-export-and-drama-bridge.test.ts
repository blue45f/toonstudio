import { readPsd } from "ag-psd";
import { describe, expect, it } from "vitest";

import { parseStudioAnimaticSubtitles } from "../animatic/studio-animatic-subtitles";
import type { El } from "../studio-element-model";
import { CUT_PSD_FOLDERS, createCutRgbaBuffer, type CutProductionLayer } from "./cut-production-types";
import {
  DEFAULT_DRAMA_CUT_DURATION_MS,
  PAGE_FORMAT_PRESETS,
  PAGE_FORMAT_PRESET_IDS,
  buildCollaborationQrInviteSvg,
  composeTwoByTwoCutSheetRgba,
  exportDualModeCutPsd,
  extractPromoCleanPlateAndScript,
  fitDramaTimelineToVoiceAndLipsync,
  formatTextStoryboardTxt,
  stitchVerticalWebtoonStripRgba,
} from "./cut-multiformat-export-and-drama-bridge";

const makeSolid = (w: number, h: number, r: number, g: number, b: number, a = 255) => {
  const buf = createCutRgbaBuffer(w, h);
  for (let i = 0; i < buf.data.length; i += 4) buf.data.set([r, g, b, a], i);
  return buf;
};

const makeLayer = (
  id: string,
  name: string,
  role: CutProductionLayer["role"],
  rgba: ReturnType<typeof makeSolid>,
  extra?: Partial<CutProductionLayer>,
): CutProductionLayer => ({
  id, name, role, folder: CUT_PSD_FOLDERS.characterColor, rgba,
  blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false }, ...extra,
});

const px = (buf: { width: number; data: Uint8ClampedArray }, x: number, y: number) =>
  Array.from(buf.data.slice((y * buf.width + x) * 4, (y * buf.width + x) * 4 + 4));

describe("cut-multiformat-export-and-drama-bridge", () => {
  it("긴 한글 대사는 기본 3000ms를 넘어 자동 연장하고 비짐·SRT·WebVTT를 만든다", () => {
    const result = fitDramaTimelineToVoiceAndLipsync([
      { cutId: "cut-1", speaker: "하늘", dialogueText: "짧은 인사" },
      { cutId: "cut-2", speaker: "유나", dialogueText: "우리 오늘 밤 옥상에서 만나기로 했던 약속 절대로 잊어버리지 말고 꼭 나와야 해!" },
      { cutId: "cut-3", dialogueText: "" },
    ]);
    expect(result.cuts[0]?.durationMs).toBe(DEFAULT_DRAMA_CUT_DURATION_MS);
    expect(result.cuts[1]!.durationMs).toBeGreaterThan(DEFAULT_DRAMA_CUT_DURATION_MS);
    expect(result.extendedCutCount).toBe(1);
    expect(result.totalDurationMs).toBe(result.cuts.reduce((s, c) => s + c.durationMs, 0));
    expect(result.visemeTracks).toHaveLength(3);
    expect(result.visemeTracks[1]!.keyframes.some((k) => k.viseme !== "closed")).toBe(true);
    expect(result.subtitleCues).toHaveLength(2);
    expect(result.vtt.startsWith("WEBVTT")).toBe(true);
    const parsedSrt = parseStudioAnimaticSubtitles(result.srt, "srt");
    expect(parsedSrt.ok && parsedSrt.cues.length === 2).toBe(true);
    expect(fitDramaTimelineToVoiceAndLipsync([]).totalDurationMs).toBe(0);
  });

  it("홍보 클린 플레이트 추출은 원본을 유지하면서 말풍선만 제거하고 읽기 순 대본을 만든다", () => {
    const elements: El[] = [
      { id: "frame-1", type: "frame", x: 0, y: 0, width: 800, height: 1200 },
      { id: "b-2", type: "bubble", variant: "shout", text: "두 번째 대사", x: 120, y: 600, width: 200, height: 90, fill: "#fff", textFill: "#000", rotation: 0 },
      { id: "b-1", type: "bubble", variant: "speech", text: "첫 번째 대사", x: 100, y: 120, width: 200, height: 90, fill: "#fff", textFill: "#000", rotation: 0 },
      { id: "b-hid", type: "bubble", variant: "thought", text: "숨김", x: 50, y: 50, width: 100, height: 60, fill: "#fff", textFill: "#000", rotation: 0, hidden: true },
      { id: "sfx-1", type: "text", text: "쾅!", x: 200, y: 300, width: 120, fontSize: 36, fill: "#000", rotation: 0 },
    ];
    const res = extractPromoCleanPlateAndScript(elements);
    expect(elements).toHaveLength(5);
    expect(res.removedBubbleCount).toBe(3);
    expect(res.cleanElements.map((e) => e.id)).toEqual(["frame-1", "sfx-1"]);
    expect(res.extractedDialogues.map((d) => d.text)).toEqual(["첫 번째 대사", "두 번째 대사"]);
  });

  it("6종 페이지 판형 프리셋의 크기·재단 여백·한글 라벨을 정확히 제공한다", () => {
    expect(PAGE_FORMAT_PRESET_IDS).toEqual([
      "naver-webtoon", "kakao-webtoon", "instatoon-square", "print-a4-bleed", "shortform-vertical", "storyboard-wide",
    ]);
    for (const id of PAGE_FORMAT_PRESET_IDS) {
      const p = PAGE_FORMAT_PRESETS[id];
      expect(p.widthPx).toBeGreaterThan(0);
      expect(p.heightPx).toBeGreaterThan(0);
      expect(p.labelKo.length).toBeGreaterThan(0);
      expect(p.aspectLabel.length).toBeGreaterThan(0);
    }
    expect(PAGE_FORMAT_PRESETS["print-a4-bleed"].bleedMm).toBe(3);
    expect(PAGE_FORMAT_PRESETS["shortform-vertical"]).toMatchObject({ widthPx: 1080, heightPx: 1920, aspectLabel: "9:16" });
  });

  it("이미지 생성 전에도 사용 가능한 UTF-8 텍스트 스토리보드를 출력한다", () => {
    const txt = formatTextStoryboardTxt([
      { index: 1, shotType: "와이드 샷", actionSummaryKo: "비 내리는 역 앞 전경", speaker: "민수", dialogue: "여기서 기다릴게." },
      { index: 2, shotType: "클로즈업", actionSummaryKo: "우산을 접는 손" },
    ]);
    expect(txt).toContain("[텍스트 스토리보드]");
    expect(txt).toContain("#01 [와이드 샷]");
    expect(txt).toContain('대사: 민수 - "여기서 기다릴게."');
    expect(txt).toContain("대사: (무대사)");
    expect(formatTextStoryboardTxt([])).toContain("총 0컷");
  });

  it("2×2 컷 시트와 세로 웹툰 스트립 RGBA 버퍼를 테두리·간격과 함께 정확히 합성한다", () => {
    const cuts = [
      makeSolid(8, 8, 220, 40, 40),
      makeSolid(8, 8, 40, 200, 60),
      makeSolid(8, 8, 40, 80, 220),
      makeSolid(8, 8, 230, 190, 40),
    ];
    const sheet = composeTwoByTwoCutSheetRgba(cuts, 8, 2);
    expect([sheet.width, sheet.height]).toEqual([22, 22]);
    expect(px(sheet, 2, 2)).toEqual([220, 40, 40, 255]);
    expect(px(sheet, 12, 2)).toEqual([40, 200, 60, 255]);
    expect(px(sheet, 2, 12)).toEqual([40, 80, 220, 255]);
    expect(px(sheet, 12, 12)).toEqual([230, 190, 40, 255]);
    expect(px(sheet, 1, 2)).toEqual([30, 28, 36, 255]);

    const strip = stitchVerticalWebtoonStripRgba(cuts.slice(0, 2), 4);
    expect([strip.width, strip.height]).toEqual([8, 20]);
    expect(px(strip, 0, 0)).toEqual([220, 40, 40, 255]);
    expect(px(strip, 0, 9)).toEqual([255, 255, 255, 255]);
    expect(px(strip, 0, 12)).toEqual([40, 200, 60, 255]);
  });

  it("이중 모드 PSD 내보내기가 5폴더 분리형과 2레이어 통합형 및 종이 배경 유무를 정확히 구분한다", () => {
    const layers: CutProductionLayer[] = [
      makeLayer("sketch", "러프", "rough-sketch", makeSolid(16, 16, 59, 130, 196, 180), { folder: CUT_PSD_FOLDERS.roughSketch }),
      makeLayer("base", "밑색", "base-color", makeSolid(16, 16, 240, 200, 170, 255)),
      makeLayer("shadow", "명암", "cel-shadow", makeSolid(16, 16, 160, 150, 180, 120), { blendMode: "multiply", clipBelow: true }),
      makeLayer("line", "선화", "lineart", makeSolid(16, 16, 25, 24, 30, 255)),
    ];
    const separated = exportDualModeCutPsd({ width: 16, height: 16, layers, mode: "scene-folder-separated", includePaperBackground: true });
    const mergedPaperless = exportDualModeCutPsd({ width: 16, height: 16, layers, mode: "merged-line-and-color", includePaperBackground: false });
    const mergedWithPaper = exportDualModeCutPsd({ width: 16, height: 16, layers, mode: "merged-line-and-color", includePaperBackground: true });

    expect(String.fromCharCode(...separated.bytes.slice(0, 4))).toBe("8BPS");
    expect(String.fromCharCode(...mergedPaperless.bytes.slice(0, 4))).toBe("8BPS");
    expect(separated.layerCount).toBe(5);
    expect(mergedPaperless.layerCount).toBe(2);
    expect(mergedWithPaper.layerCount).toBe(3);

    const decodedMerged = readPsd(mergedPaperless.buffer, { skipLayerImageData: true, skipCompositeImageData: true });
    const charFolder = decodedMerged.children?.find((f) => f.name === CUT_PSD_FOLDERS.characterColor);
    const bgFolder = decodedMerged.children?.find((f) => f.name === CUT_PSD_FOLDERS.backgroundCrowd);
    expect(charFolder?.children?.map((l) => l.name)).toEqual(["통합 채색", "통합 선화"]);
    expect(bgFolder?.children ?? []).toHaveLength(0);
    expect(separated.hasServerAiSource).toBe(false);
    expect(mergedPaperless.hasServerAiSource).toBe(false);

    const aiMeta = { isServerAi: true, provider: "cloudflare", model: "flux-line", transport: "server" as const };
    const withAiLine = exportDualModeCutPsd({
      width: 16,
      height: 16,
      layers: [
        makeLayer("base", "밑색", "base-color", makeSolid(16, 16, 240, 200, 170, 255)),
        makeLayer("ai-line", "AI 선화", "lineart", makeSolid(16, 16, 25, 24, 30, 255), { source: aiMeta }),
      ],
      mode: "merged-line-and-color",
      includePaperBackground: false,
    });
    expect(withAiLine.hasServerAiSource).toBe(true);
    expect(withAiLine.layerSources).toEqual([{ isServerAi: false }, aiMeta]);

    const withHiddenAi = exportDualModeCutPsd({
      width: 16,
      height: 16,
      layers: [
        makeLayer("base", "밑색", "base-color", makeSolid(16, 16, 240, 200, 170, 255)),
        makeLayer("hidden-ai", "숨긴 AI", "cel-shadow", makeSolid(16, 16, 120, 120, 120, 200), { visible: false, source: aiMeta }),
      ],
      mode: "merged-line-and-color",
      includePaperBackground: false,
    });
    expect(withHiddenAi.hasServerAiSource).toBe(false);
    expect(withHiddenAi.layerSources).toEqual([{ isServerAi: false }, { isServerAi: false }]);
  });

  it("로컬 협업 QR 초대 카드 SVG는 결정론적이고 외부 요청이 없으며 XML 특수문자를 안전하게 이스케이프한다", () => {
    const input = { shareUrl: "https://toonstudio.local/share?id=42&mode=<edit>", projectTitleKo: '달빛 <1화> & "외전"', roleLabelKo: "편집 가능" as const };
    const svgA = buildCollaborationQrInviteSvg(input);
    const svgB = buildCollaborationQrInviteSvg(input);
    expect(svgA).toBe(svgB);
    expect(svgA.startsWith("<svg ") && svgA.endsWith("</svg>")).toBe(true);
    expect(svgA).toContain('data-qr-finders="3"');
    expect(svgA).toContain('data-qr-matrix="true"');
    expect(svgA).not.toContain("<1화>");
    expect(svgA).toContain("&lt;1화&gt; &amp; &quot;외전&quot;");
    expect(svgA).not.toMatch(/href=|xlink:href=|@import|<script/iu);
    const linkSvg = buildCollaborationQrInviteSvg({ ...input, roleLabelKo: "기존 권한" });
    expect(linkSvg).toContain("권한 부여 아님");
    expect(linkSvg).not.toContain("편집 가능");
    const readOnlySvg = buildCollaborationQrInviteSvg({ ...input, roleLabelKo: "읽기 전용" });
    expect(readOnlySvg).toContain("읽기 전용");
    expect(readOnlySvg).not.toBe(svgA);

    // 134바이트까지는 정상 생성되고, 초과(ASCII·멀티바이트 UTF-8)는 조용히 자르지 않고 RangeError를 던진다.
    const exact134 = `https://a.co/${"x".repeat(134 - "https://a.co/".length)}`;
    expect(buildCollaborationQrInviteSvg({ shareUrl: exact134, projectTitleKo: "긴 제목", roleLabelKo: "편집 가능" })).toContain('data-qr-matrix="true"');
    expect(() =>
      buildCollaborationQrInviteSvg({ shareUrl: `${exact134}y`, projectTitleKo: "초과", roleLabelKo: "편집 가능" }),
    ).toThrow(RangeError);
    expect(() =>
      buildCollaborationQrInviteSvg({ shareUrl: `https://a.co/${"가".repeat(45)}`, projectTitleKo: "한글 초과", roleLabelKo: "편집 가능" }),
    ).toThrow(RangeError);
  });
});
