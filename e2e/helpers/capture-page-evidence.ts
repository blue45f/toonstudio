import type { Page, TestInfo } from "@playwright/test";

interface DocumentBounds { width: number; height: number }
interface CaptureFrame {
  x: number; y: number; width: number; height: number;
  documentWidth: number; documentHeight: number;
}
interface CaptureTile { file: string; x: number; y: number; width: number; height: number }
type CapturePhase = "scroll" | "screenshot" | "finalize";
type CaptureInterruption =
  | { reason: "document-shrink"; phase: CapturePhase; previousHeight: number; currentHeight: number }
  | { reason: "frame-changed"; phase: "screenshot"; before: CaptureFrame; after: CaptureFrame };
type DiscardedAttempt = CaptureInterruption & { attempt: number; files: string[] };
const MAX_CAPTURE_RESTARTS = 3;

class CaptureInterruptedError extends Error {
  constructor(message: string, readonly details: CaptureInterruption) {
    super(message);
  }
}

async function readDocumentBounds(page: Page): Promise<DocumentBounds> {
  return page.evaluate(() => ({
    width: Math.ceil(Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, innerWidth)),
    height: Math.max((document.scrollingElement ?? document.documentElement).scrollHeight, innerHeight),
  }));
}

async function readFrame(page: Page, top?: number): Promise<CaptureFrame> {
  return page.evaluate(async (target) => {
    if (target !== undefined) scrollTo({ left: 0, top: target, behavior: "instant" });
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return {
      x: scrollX, y: scrollY, width: innerWidth, height: innerHeight,
      documentWidth: Math.ceil(Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, innerWidth)),
      // 문서 끝의 소수점 반올림은 body와 실제 스크롤 요소에서 서로 다를 수 있다.
      documentHeight: Math.max((document.scrollingElement ?? document.documentElement).scrollHeight, innerHeight),
    };
  }, top);
}

async function waitForStableDocumentBounds(page: Page, quietMs = 500, timeoutMs = 5_000): Promise<DocumentBounds> {
  let latest = await readDocumentBounds(page);
  let stableSince = Date.now();
  const deadline = stableSince + timeoutMs;
  while (Date.now() < deadline) {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const next = await readDocumentBounds(page);
    if (next.width === latest.width && next.height === latest.height) {
      if (Date.now() - stableSince >= quietMs) return next;
    } else {
      latest = next;
      stableSince = Date.now();
    }
  }
  throw new Error("화면 기록 전에 문서 크기가 안정되지 않았습니다. 동적 콘텐츠의 준비 상태를 확인하세요.");
}

function assertFrame(frame: CaptureFrame): void {
  if (frame.documentWidth < 1 || frame.documentWidth > 8192 || frame.documentHeight < 1 || frame.documentHeight > 200_000) {
    throw new Error(`Unexpected screenshot dimensions: ${frame.documentWidth} x ${frame.documentHeight}`);
  }
  if (frame.x > 1 || frame.width < frame.documentWidth - 2) {
    throw new Error(`Screenshot horizontal overflow: ${frame.documentWidth}px document in ${frame.width}px viewport at ${frame.x}, ${frame.y}`);
  }
}

function assertNoShrink(previousHeight: number, currentHeight: number, phase: CapturePhase): void {
  if (currentHeight < previousHeight) {
    throw new CaptureInterruptedError(
      `화면 기록 중 문서 높이가 줄었습니다: ${previousHeight}px → ${currentHeight}px (${phase})`,
      { reason: "document-shrink", phase, previousHeight, currentHeight },
    );
  }
}

async function restorePageScroll(page: Page, original: Readonly<{ x: number; y: number }>): Promise<void> {
  if (page.isClosed()) return;
  try {
    await page.evaluate(({ x, y }) => scrollTo({ left: x, top: y, behavior: "instant" }), original);
  } catch (error) {
    if (page.isClosed()) return;
    throw error;
  }
}

/** Route fallback 자체에도 스크린리더용 h1이 있다. 실제 페이지가 준비되기 전에
 * 그 제목이나 임시 문서 크기를 정상 화면으로 판정하지 않는다. */
export async function waitForResolvedRouteContent(page: Page): Promise<void> {
  await page.locator("[data-route-loading-fallback]").waitFor({ state: "detached", timeout: 15_000 });
}

/** 실제 화면 크기를 유지하며 겹치는 타일로 기록한다. 문서가 줄거나 촬영 중 화면이 밀리면 다시 기록한다. */
export async function capturePageEvidence(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const original = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  const discardedAttempts: DiscardedAttempt[] = [];
  try {
    await waitForResolvedRouteContent(page);
    await page.evaluate(async () => { await document.fonts.ready; });
    for (let attempt = 0; attempt <= MAX_CAPTURE_RESTARTS; attempt += 1) {
      // 무한 피드는 이번 시도의 시작 경계까지만 기록한다. 재시작할 때 경계를 새로 정한다.
      if (attempt > 0) await readFrame(page, 0);
      const snapshotBounds = await waitForStableDocumentBounds(page);
      const tiles: CaptureTile[] = [];
      const files: string[] = [];
      let coveredHeight = 0;
      let observedDocumentHeight = snapshotBounds.height;
      let observedDocumentWidth = snapshotBounds.width;
      let previousHeight = snapshotBounds.height;
      let targetY = 0;
      let gapRewinds = 0;
      try {
        for (let index = 0; index < 500; index += 1) {
          const frame = await readFrame(page, targetY);
          assertFrame(frame);
          assertNoShrink(previousHeight, frame.documentHeight, "scroll");
          previousHeight = frame.documentHeight;
          observedDocumentHeight = Math.max(observedDocumentHeight, frame.documentHeight);
          observedDocumentWidth = Math.max(observedDocumentWidth, frame.documentWidth);
          if (frame.y > coveredHeight + 1) {
            if (gapRewinds >= 8) throw new Error(`Screenshot coverage gap at ${frame.x}, ${frame.y}`);
            const overlap = Math.min(160, Math.floor(frame.height / 3));
            targetY = Math.max(0, coveredHeight - overlap);
            gapRewinds += 1;
            await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
            continue;
          }
          gapRewinds = 0;
          if (frame.y + frame.height <= coveredHeight) {
            throw new Error(`Screenshot scroll made no forward progress (target=${targetY}, viewport=${frame.y}+${frame.height}, document=${frame.documentHeight}, covered=${coveredHeight})`);
          }
          const file = `${name}-attempt-${attempt + 1}-part-${String(tiles.length + 1).padStart(3, "0")}.jpg`;
          files.push(file);
          await page.screenshot({
            path: testInfo.outputPath(file), type: "jpeg", quality: 85, scale: "css",
            fullPage: false, animations: "disabled", timeout: 30_000,
          });
          // 레이아웃 재배치와 스크롤 보정이 촬영 도중 일어날 수 있어 촬영 후에도 확인한다.
          const after = await readFrame(page);
          assertFrame(after);
          assertNoShrink(frame.documentHeight, after.documentHeight, "screenshot");
          if (after.x !== frame.x || after.y !== frame.y || after.width !== frame.width || after.height !== frame.height) {
            throw new CaptureInterruptedError(
              "촬영 중 화면 위치 또는 크기가 바뀌었습니다. 해당 타일을 완료 증거로 사용할 수 없습니다.",
              { reason: "frame-changed", phase: "screenshot", before: frame, after },
            );
          }
          previousHeight = after.documentHeight;
          observedDocumentHeight = Math.max(observedDocumentHeight, after.documentHeight);
          observedDocumentWidth = Math.max(observedDocumentWidth, after.documentWidth);
          tiles.push({ file, x: frame.x, y: frame.y, width: frame.width, height: frame.height });
          // scrollY는 소수일 수 있지만 scrollHeight와 CSS 배율 JPEG의 마지막 행은 정수다.
          const bottom = frame.y + frame.height;
          coveredHeight = Math.max(coveredHeight, Math.round(bottom) >= snapshotBounds.height ? snapshotBounds.height : bottom);
          if (coveredHeight >= snapshotBounds.height) break;
          const overlap = Math.min(160, Math.floor(frame.height / 3));
          targetY = Math.max(0, coveredHeight - overlap);
        }
        if (coveredHeight < snapshotBounds.height) throw new Error("Screenshot coverage limit reached before the document end");
        const finalBounds = await waitForStableDocumentBounds(page);
        assertNoShrink(previousHeight, finalBounds.height, "finalize");
        const finalFrame = await readFrame(page);
        assertFrame(finalFrame);
        assertNoShrink(finalBounds.height, finalFrame.documentHeight, "finalize");
        observedDocumentWidth = Math.max(observedDocumentWidth, finalFrame.documentWidth);
        observedDocumentHeight = Math.max(observedDocumentHeight, finalBounds.height, finalFrame.documentHeight);
        await testInfo.attach(`${name}-coverage`, {
          body: JSON.stringify({
            url: page.url(), width: observedDocumentWidth, height: snapshotBounds.height, coveredHeight,
            observedDocumentWidth, observedDocumentHeight,
            grewDuringCapture: observedDocumentHeight > snapshotBounds.height,
            shrankDuringCapture: discardedAttempts.some(({ reason }) => reason === "document-shrink"),
            restartCount: discardedAttempts.length,
            successfulAttempt: attempt + 1,
            // 중단된 파일은 진단용으로만 보존한다. 완료 타일 목록과 섞지 않는다.
            discardedAttempts, tiles,
          }, null, 2),
          contentType: "application/json",
        });
        return;
      } catch (error) {
        if (!(error instanceof CaptureInterruptedError)) throw error;
        discardedAttempts.push({ attempt: attempt + 1, ...error.details, files });
        if (attempt >= MAX_CAPTURE_RESTARTS) {
          const onlyShrink = discardedAttempts.every(({ reason }) => reason === "document-shrink");
          const reason = onlyShrink ? "repeated-document-shrink" : "repeated-capture-instability";
          const message = onlyShrink ? "문서 높이가 반복해서 줄어" : "촬영 영역이 반복해서 바뀌어";
          await testInfo.attach(`${name}-capture-failure`, {
            body: JSON.stringify({ status: "incomplete", reason, discardedAttempts }, null, 2),
            contentType: "application/json",
          });
          throw new Error(`${message} ${MAX_CAPTURE_RESTARTS}회 재시작 후 화면 기록을 중단했습니다. 페이지 로딩과 재배치를 확인하세요.`, { cause: error });
        }
      }
    }
  } finally {
    await restorePageScroll(page, original);
  }
}
