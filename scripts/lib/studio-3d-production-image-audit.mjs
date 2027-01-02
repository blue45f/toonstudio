const SPECIALTY_DETAILS = 'details[data-studio-specialty-tools="true"]';
const SPECIALTY_NAV = '[data-studio-specialty-quick-launch="true"]';
const IMAGE_SETTLE_MS = 2_000;

// Self-contained for Playwright page.evaluate. Chromium can expose positive rects inside the
// contents of a closed native details even though they are not painted or lazy-loaded.
export function sampleStudio3dAuditImages({ deviceScaleFactor, scopeSelector = null }) {
  const scope = scopeSelector ? document.querySelector(scopeSelector) : document;
  if (!scope) return [];
  const images = [...document.images];
  return images.flatMap((image, index) => {
    if (scope !== document && !scope.contains(image)) return [];
    const rect = image.getBoundingClientRect();
    const style = getComputedStyle(image);
    let closedDisclosure = false;
    for (let ancestor = image.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.tagName !== "DETAILS" || ancestor.open) continue;
      const summary = [...ancestor.children].find(child => child.tagName === "SUMMARY");
      // Only the first direct summary remains painted when this disclosure is closed.
      if (!summary?.contains(image)) { closedDisclosure = true; break; }
    }
    // Report the current viewport as diagnostic context, not as audit admission:
    // a tall opened toolbox is scrolled through before one final sample, and earlier
    // painted images remain evidence even after they leave the viewport.
    const viewportWidth = window.innerWidth || document.documentElement?.clientWidth || 0;
    const viewportHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
    const inViewport = rect.bottom > 0 && rect.right > 0
      && rect.top < viewportHeight && rect.left < viewportWidth;
    return [{
      index,
      // Page scope: below-fold lazy images have not started loading, so counting
      // them as visible incomplete is a false positive. Completed ones stay as
      // evidence. Specialty scope is scrolled through explicitly, so painted
      // images remain admitted after leaving the viewport.
      visible: !closedDisclosure && rect.width > 0 && rect.height > 0
        && style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity || "1") > 0
        && (scopeSelector !== null || inViewport || image.complete),
      inViewport,
      closedDisclosure,
      sourceScope: scopeSelector ? "specialty-tools" : "page",
      src: image.currentSrc || image.src,
      alt: image.alt,
      displayedWidth: rect.width,
      displayedHeight: rect.height,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      complete: image.complete,
      deviceScaleFactor,
    }];
  });
}

/** Preserve the original image readiness budget, but never wait for unpainted disclosure children. */
export async function inspectRenderedStudio3dImages(page, target, scopeSelector = null) {
  const deadline = performance.now() + IMAGE_SETTLE_MS;
  for (;;) {
    const images = await page.evaluate(sampleStudio3dAuditImages, { deviceScaleFactor: target.deviceScaleFactor, scopeSelector });
    if (images.every(item => !item.visible || item.displayedWidth < 48 || item.displayedHeight < 48 || item.complete)
        || performance.now() >= deadline) return images;
    await page.waitForTimeout(Math.min(50, Math.max(0, deadline - performance.now())));
  }
}

/**
 * Explicitly exercise the shipped toolbox instead of skipping its deferred assets. Restore the
 * native disclosure/scroll state before further 3D navigation; do not click a tool or change work.
 * A present but unreachable/empty toolbox is evidence of failure, not a silent omission.
 */
export async function auditStudio3dSpecialtyToolImages(page, target) {
  const details = page.locator(SPECIALTY_DETAILS);
  const count = await details.count();
  if (count === 0) return null;
  const result = { opened: false, images: [], error: null };
  if (count !== 1) return { ...result, error: "전문 작업실 도구 모음이 여러 개라 검증 대상을 확정하지 못했어요." };
  let wasOpen = false, scrollState = null;
  try {
    wasOpen = await details.evaluate(element => element.open);
    scrollState = await details.evaluateHandle(element => {
      const nodes = new Set([document.scrollingElement]);
      for (const node of [element, ...element.querySelectorAll("img")]) {
        for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) nodes.add(ancestor);
      }
      return [...nodes].filter(Boolean).map(node => ({ node, left: node.scrollLeft, top: node.scrollTop }));
    });
    const summary = details.locator(":scope > summary");
    if (!wasOpen) await summary.click({ timeout: 3_000 });
    result.opened = await details.evaluate(element => element.open);
    await details.locator(SPECIALTY_NAV).waitFor({ state: "visible", timeout: 3_000 });
    if (!result.opened) throw new Error("도구 모음을 열지 못했어요.");
    const nav = details.locator(SPECIALTY_NAV);
    await nav.scrollIntoViewIfNeeded({ timeout: 3_000 });
    // A tall mobile toolbox can contain lazy art on both sides of the scrollport. Let the
    // browser admit each image using natural scrolling, not loading=eager or forced fetch.
    await nav.evaluate(async element => {
      const deadline = performance.now() + 5_000;
      for (const image of element.querySelectorAll("img[loading='lazy']")) {
        if (performance.now() >= deadline) break;
        if (image.complete) continue;
        image.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
        // Wait for this image to actually finish, not just one frame, so slow
        // CI does not report the last toolbox images as incomplete.
        const imageDeadline = Math.min(deadline, performance.now() + 2_000);
        while (!image.complete && performance.now() < imageDeadline) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }
    });
    result.images = await inspectRenderedStudio3dImages(page, target, SPECIALTY_NAV);
    if (!result.images.some(image => image.visible && image.displayedWidth >= 48 && image.displayedHeight >= 48)) {
      throw new Error("열린 도구 모음에서 검사할 수 있는 이미지가 없어요.");
    }
  } catch (error) {
    result.error = String(error?.message ?? error);
  } finally {
    try {
      if (!wasOpen && await details.evaluate(element => element.open)) {
        await details.locator(":scope > summary").click({ timeout: 3_000 });
        if (await details.evaluate(element => element.open)) result.error ??= "도구 모음의 원래 닫힘 상태를 복원하지 못했어요.";
      }
      if (scrollState) await scrollState.evaluate(entries => {
        for (const entry of entries.reverse()) entry.node.scrollTo({ left: entry.left, top: entry.top, behavior: "instant" });
      });
    } catch (error) {
      result.error ??= String(error?.message ?? error);
    } finally {
      await scrollState?.dispose();
    }
  }
  return result;
}
