import { isAllowedImageDataUrl } from "@toonstudio/contracts/image-attach";
import { createStudioAiComicApplyDiff, type StudioAiComicDirectorSessionDocument as Session } from "../ai/studio-ai-comic-director-session";
import { groupStudioComicSourcePages } from "../ai/studio-comic-native-pages";
import { COMIC_SCRIPT_PAGE_WIDTH, COMIC_SCRIPT_PAGE_HEIGHT } from "../ai/studio-comic-script-source";
import { scenarioCandidateReviewStatus, scenarioImageReferenceSignature } from "../ai/studio-scenario-candidate-workflow";
import { layoutScenarioPanels, type ScenarioPanelSeed } from "../studio-scenario-layout";

export type ChapterFormat = "pdf" | "zip";
type Page = { width: number; height: number; panels: (ScenarioPanelSeed & { image: string })[] };

/** 컷 승인과 편집기 적용 승인을 구분한다. 기존 회차 승인이 있다면 같은 버전이어야 한다. */
export function inspectComicChapter(session: Session) {
  const signature = scenarioImageReferenceSignature(session.imageReferences?.references ?? []);
  const blocked = session.scenes.flatMap((scene, index) => {
    const id = scene.selectedImageCandidateId;
    const candidates = scene.imageCandidates;
    if (!Array.isArray(candidates) || candidates.some(candidate => !candidate)) return [index + 1];
    const selected = candidates.filter(candidate => candidate.id === id);
    return typeof id === "string" && id.trim() && selected.length === 1 && selected[0].imageDataUrl === scene.imageDataUrl
      && isAllowedImageDataUrl(scene.imageDataUrl) && !scene.imageError && !scene.coverText
      && scenarioCandidateReviewStatus(scene, signature) === "approved" ? [] : [index + 1];
  });
  const stale = Boolean(!blocked.length && session.approval && !createStudioAiComicApplyDiff({
    session, target: "new-page", operationId: "chapter-review",
  }).approved);
  const pages = groupStudioComicSourcePages(session.scenes);
  return { blocked, pages, stale, ready: !session.cover && !stale && pages.length > 0 && !blocked.length };
}

/** 오래된 미리보기의 말풍선 대신 이번에 검토한 대사로 페이지를 다시 조립한다. */
export function comicChapterPages(session: Session): Page[] {
  const review = inspectComicChapter(session);
  if (!review.ready) throw Error("회차의 모든 컷을 다시 검토해 주세요.");
  return review.pages.map(({ indexes }) => {
    const scenes = indexes.map(index => session.scenes[index]);
    const width = COMIC_SCRIPT_PAGE_WIDTH;
    const layout = layoutScenarioPanels([], width, COMIC_SCRIPT_PAGE_HEIGHT, scenes);
    const panels = layout.panels.map((panel, i) => {
      const image = scenes[i].imageDataUrl;
      if (!image || panel.bubbles.some(b => b.y + b.height > panel.frame.y + panel.frame.height)
        || (panel.sourceScript?.manualFrame && panel.aspect !== scenes[i].aspect))
        throw Error("대사 길이와 원고 배치를 확인해 주세요.");
      return { ...panel, image };
    });
    return { width, height: Math.ceil(layout.nextCanvasH), panels };
  });
}

export async function exportComicChapter(session: Session, format: ChapterFormat, signal: AbortSignal) {
  signal.throwIfAborted();
  const pages = comicChapterPages(session);
  const [{ renderComicChapterPage }, { buildStudioDownloadPackage, sanitizeStudioDownloadFileStem }] = await Promise.all([
    import("./comic-chapter-render"), import("../export/studio-download-package"),
  ]);
  const title = sanitizeStudioDownloadFileStem(session.title);
  const rendered = [];
  for (const [index, page] of pages.entries()) {
    signal.throwIfAborted();
    const image = await renderComicChapterPage(page, format, signal);
    signal.throwIfAborted();
    rendered.push({ index, width: page.width, height: page.height, image });
  }
  if (!inspectComicChapter(session).ready) throw Error("승인이 달라진 원고예요.");
  if (format === "zip") {
    return buildStudioDownloadPackage({ title, format: "png", scale: 1, transparentRequested: false, pages: rendered },
      { signal, crc32ExecutionMode: typeof window === "undefined" ? "direct-headless" : "worker" });
  }
  const { buildPdfFromJpegPages, pdfExportFileName } = await import("../export/studio-pdf-export");
  const jpegPages = await Promise.all(rendered.map(async ({ width, height, image }) => ({
    width, height, jpegBytes: new Uint8Array(await image.arrayBuffer()),
  })));
  signal.throwIfAborted();
  const bytes = buildPdfFromJpegPages(jpegPages, { title });
  return { fileName: pdfExportFileName(title), blob: new Blob([Uint8Array.from(bytes)], { type: "application/pdf" }) };
}

export type { Page as ComicChapterPage };
