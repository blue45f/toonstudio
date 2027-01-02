import { useState } from "react";

import {
  buildMotionPictureBookPackage,
  renderStandaloneMotionBookHtml,
  type MotionBookPresetId,
  type MotionPictureBookPackage,
} from "./cut-motionbook-picturebook-engine";
import {
  appendBranchToScript,
  convertNovelToSerializedEpisodes,
  proposeMultiBranchScenarios,
  type MultiBranchScenarioOption,
  type NovelEpisodeSplitResult,
} from "./cut-novel-episode-and-branch-engine";
import { triggerBinaryDownload } from "./cut-production-browser-io";
import { analyzeScriptToStoryboardCuts } from "./cut-script-consistency-workbench-engine";

import type { useStudioCutAllInOneStudioActions } from "./useStudioCutAllInOneStudioActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";
import type { useStudioCutWorldviewActions } from "./useStudioCutWorldviewActions";

const SAMPLE_NOVEL_EXCERPT = `제 1화 비 오는 궁궐

빗줄기가 궁궐의 처마 끝을 두드렸다. 서연은 젖은 소매를 털며 돌계단 앞에 멈춰 섰다.

"정말 이 안에 그 편지가 숨겨져 있을까?" 서연이 낮게 중얼거렸다.

멀리 복도 끝에서 촛불 하나가 흔들렸다. 도현이 그림자를 끌며 천천히 다가왔다.

"지금 돌아간다면 아무 일도 없던 걸로 해 주지." 도현의 목소리는 차가웠다.

서연은 품속의 오래된 열쇠를 꽉 움켜쥐었다. 물러설 생각은 없었다.

끼익 소리와 함께 서재 문이 열렸고, 바닥에는 붉은 봉인이 찍힌 낯선 봉투가 떨어져 있었다.

도현의 표정이 처음으로 굳어졌다. "그 봉투… 누가 여기 둔 거지?"

어둠 너머에서 갑자기 종소리가 울려 퍼졌다. 진짜 위험은 이제부터였다.`;

let storyStampSeq = 0;
const nextStoryStamp = (): string => {
  storyStampSeq += 1;
  return `${Date.now().toString(36)}-${storyStampSeq.toString(36)}`;
};

export function useStudioCutNovelAndMotionBookActions(
  pipe: ReturnType<typeof useStudioCutProductionPipeline>,
  studio: ReturnType<typeof useStudioCutAllInOneStudioActions>,
  worldview: ReturnType<typeof useStudioCutWorldviewActions>,
) {
  const [novelText, setNovelText] = useState(SAMPLE_NOVEL_EXCERPT);
  const [cutsPerEpisode, setCutsPerEpisode] = useState<4 | 6 | 8 | 10>(6);
  const [novelResult, setNovelResult] = useState<NovelEpisodeSplitResult | null>(null);
  const [branchState, setBranchState] = useState<{
    readonly signature: string;
    readonly options: readonly MultiBranchScenarioOption[];
  } | null>(null);
  const [bookState, setBookState] = useState<{
    readonly signature: string;
    readonly previewDataUrl: string | null;
    readonly pkg: MotionPictureBookPackage;
  } | null>(null);
  const [bookPreset, setBookPreset] = useState<MotionBookPresetId>("interactive-branchbook");
  const [activePageId, setActivePageId] = useState<string | null>(null);

  const worldRuleTexts = worldview.wikiReport.worldRules.map((rule) => rule.labelKo);
  const scriptSignature = `${studio.format}|${studio.genreKo}|${worldRuleTexts[0] ?? ""}|${studio.scriptText}`;
  const previewDataUrl = pipe.output?.afterPreviewUrl ?? null;
  const bookSignature = `${bookPreset}|${worldview.wikiTitle}|${worldview.wikiReport.soundtrackCueKo}|${scriptSignature}`;

  // 대본·장르·세계관 규칙이 바뀌면 이전 분기/모션북 캐시를 즉시 무효화해 stale 상태를 막는다.
  const branchOptions = branchState?.signature === scriptSignature ? branchState.options : [];
  const bookPackage = bookState?.signature === bookSignature && bookState.previewDataUrl === previewDataUrl
    ? bookState.pkg : null;

  const parseCurrentCuts = (text: string) =>
    analyzeScriptToStoryboardCuts({ text, inputMode: "script", format: studio.format });

  const runNovelEpisodeSplit = () => {
    const result = convertNovelToSerializedEpisodes({
      novelText,
      cutsPerEpisode,
      format: studio.format,
      titleKo: worldview.wikiTitle,
    });
    setNovelResult(result);
    if (result.episodes.length === 0) {
      pipe.setErrorMessage(result.summaryKo);
      return;
    }
    pipe.setErrorMessage(null);
    pipe.setStatusMessage(result.summaryKo);
  };

  const loadEpisodeIntoScript = (episodeNumber: number) => {
    const ep = novelResult?.episodes.find((item) => item.episodeNumber === episodeNumber);
    if (!ep) return;
    studio.applyExternalScriptText(
      ep.scriptText,
      `${ep.titleKo}(${ep.cutCount}컷) 대본을 작업창에 불러왔어요.`,
    );
    const nextSignature = `${studio.format}|${studio.genreKo}|${worldRuleTexts[0] ?? ""}|${ep.scriptText}`;
    setBranchState({
      signature: nextSignature,
      options: proposeMultiBranchScenarios({
        scriptText: ep.scriptText,
        cuts: ep.cuts,
        format: studio.format,
        genreKo: studio.genreKo,
        worldRules: worldRuleTexts,
      }),
    });
  };

  const generateMultiBranches = () => {
    const liveCuts = parseCurrentCuts(studio.scriptText);
    const nextBranches = proposeMultiBranchScenarios({
      scriptText: studio.scriptText,
      cuts: liveCuts,
      format: studio.format,
      genreKo: studio.genreKo,
      worldRules: worldRuleTexts,
    });
    setBranchState({ signature: scriptSignature, options: nextBranches });
    pipe.setErrorMessage(null);
    pipe.setStatusMessage(`현재 흐름 다음 컷([컷 ${nextBranches[0]!.startCutNumber}~${nextBranches[0]!.endCutNumber}])으로 3갈래 분기 시나리오를 제안했어요.`);
  };

  const applyBranchToScript = (branchId: string) => {
    const chosen = branchOptions.find((item) => item.id === branchId);
    if (!chosen) return;
    const mergedText = appendBranchToScript(studio.scriptText, chosen);
    if (mergedText === studio.scriptText.trim()) {
      pipe.setStatusMessage("이미 반영된 분기 컷이라 중복 추가하지 않았어요.");
      return;
    }
    studio.applyExternalScriptText(
      mergedText,
      `'${chosen.toneLabelKo}' 분기([컷 ${chosen.startCutNumber}~${chosen.endCutNumber}])를 대본 뒤에 이어 붙였어요.`,
    );
    const reparsedCuts = parseCurrentCuts(mergedText);
    const nextSignature = `${studio.format}|${studio.genreKo}|${worldRuleTexts[0] ?? ""}|${mergedText}`;
    setBranchState({
      signature: nextSignature,
      options: proposeMultiBranchScenarios({
        scriptText: mergedText,
        cuts: reparsedCuts,
        format: studio.format,
        genreKo: studio.genreKo,
        worldRules: worldRuleTexts,
      }),
    });
  };

  const buildFreshBookPackage = (): MotionPictureBookPackage => {
    const liveCuts = parseCurrentCuts(studio.scriptText);
    const effectiveBranches = bookPreset === "picturebook-4x3"
      ? []
      : branchOptions.length > 0
        ? branchOptions
        : proposeMultiBranchScenarios({
            scriptText: studio.scriptText,
            cuts: liveCuts,
            format: studio.format,
            genreKo: studio.genreKo,
            worldRules: worldRuleTexts,
          });
    if (bookPreset !== "picturebook-4x3" && branchOptions.length === 0) {
      setBranchState({ signature: scriptSignature, options: effectiveBranches });
    }
    return buildMotionPictureBookPackage({
      presetId: bookPreset,
      titleKo: worldview.wikiTitle,
      cuts: liveCuts,
      branches: effectiveBranches,
      previewDataUrl,
      soundtrackCueKo: worldview.wikiReport.soundtrackCueKo,
    });
  };

  const buildMotionBookPreview = () => {
    const pkg = buildFreshBookPackage();
    setBookState({ signature: bookSignature, previewDataUrl, pkg });
    setActivePageId(pkg.pages[0]?.pageId ?? null);
    pipe.setErrorMessage(null);
    pipe.setStatusMessage(`${pkg.summaryKo} 미리보기를 준비했어요.`);
  };

  const resolveLatestPackageForExport = (): MotionPictureBookPackage => {
    if (bookPackage) return bookPackage;
    const pkg = buildFreshBookPackage();
    setBookState({ signature: bookSignature, previewDataUrl, pkg });
    setActivePageId(pkg.pages[0]?.pageId ?? null);
    return pkg;
  };

  const downloadMotionBookJson = () => {
    const pkg = resolveLatestPackageForExport();
    const bytes = new TextEncoder().encode(JSON.stringify(pkg, null, 2));
    triggerBinaryDownload(bytes, "application/json;charset=utf-8", `toonstudio-motionbook-${pkg.presetId}-${nextStoryStamp()}.json`);
    pipe.setStatusMessage("모션북·그림책 패키지 JSON을 내려받았어요.");
  };

  const downloadMotionBookHtml = () => {
    const pkg = resolveLatestPackageForExport();
    const html = renderStandaloneMotionBookHtml(pkg);
    const bytes = new TextEncoder().encode(html);
    triggerBinaryDownload(bytes, "text/html;charset=utf-8", `toonstudio-interactive-book-${pkg.presetId}-${nextStoryStamp()}.html`);
    pipe.setStatusMessage("오프라인 단일 HTML 인터랙티브 뷰어를 내려받았어요.");
  };

  const activePageIndex = bookPackage && activePageId
    ? Math.max(0, bookPackage.pages.findIndex((p) => p.pageId === activePageId))
    : 0;
  const activePage = bookPackage?.pages[activePageIndex] ?? null;
  const hubPageId = bookPackage?.pages.find((p) => p.kind === "branch-hub")?.pageId ?? null;

  const moveBookPage = (delta: number) => {
    if (!bookPackage || bookPackage.pages.length === 0) return;
    if (delta > 0 && activePage?.kind !== "story") return;
    if (delta < 0 && activePage?.kind === "branch-ending" && hubPageId) {
      setActivePageId(hubPageId);
      return;
    }
    const nextIdx = Math.max(0, Math.min(bookPackage.pages.length - 1, activePageIndex + delta));
    setActivePageId(bookPackage.pages[nextIdx]!.pageId);
  };

  const jumpToBookPage = (pageId: string) => {
    if (!bookPackage?.pages.some((p) => p.pageId === pageId)) return;
    setActivePageId(pageId);
  };

  return {
    novelText, setNovelText,
    cutsPerEpisode, setCutsPerEpisode,
    novelResult, branchOptions,
    bookPreset, setBookPreset,
    bookPackage, activePage, activePageIndex, hubPageId,
    runNovelEpisodeSplit, loadEpisodeIntoScript,
    generateMultiBranches, applyBranchToScript,
    buildMotionBookPreview, downloadMotionBookJson, downloadMotionBookHtml,
    moveBookPage, jumpToBookPage,
  };
}
