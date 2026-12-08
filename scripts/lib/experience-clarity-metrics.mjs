/** 브라우저 안에서 독립 실행한다. 시각적 글자량과 조작 수를 측정하며 기능 성공을 추론하지 않는다. */
export function measureExperienceClarity() {
  const view = window;
  const main = document.querySelector(".route-stage") ?? document.querySelector("main") ?? document.body;
  const is3dRoute = /^\/studio\/(?:(?:work|remix)\/[^/]+\/)?(?:bg3d|3d(?:\/dcc(?:\/[^/]+)?)?)\/?$/u.test(location.pathname);
  const portal = is3dRoute ? document.querySelector('[data-testid="studio-bg3d-dialog"], [data-studio-hybrid-dcc-dialog="true"]') : null;
  const scopes = portal && !main.contains(portal) ? [main, portal] : [main];
  const inMain = (element) => scopes.some((scope) => scope.contains(element));
  const styles = new WeakMap();
  const styleOf = (element) => {
    if (!styles.has(element)) styles.set(element, view.getComputedStyle(element));
    return styles.get(element);
  };
  const shown = (element) => {
    if (!element || element.closest("[hidden], [aria-hidden='true'], .sr-only")) return false;
    for (let node = element; node; node = node.parentElement) {
      const style = styleOf(node);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      if (node.tagName === "DETAILS" && !node.open && !node.querySelector(":scope > summary")?.contains(element)) return false;
    }
    return true;
  };
  const clipped = (rect) => ({
    left: Math.max(0, rect.left), top: Math.max(0, rect.top),
    right: Math.min(view.innerWidth, rect.right), bottom: Math.min(view.innerHeight, rect.bottom),
  });
  const intersects = (rect) => rect.right > 0 && rect.bottom > 0 && rect.left < view.innerWidth && rect.top < view.innerHeight && rect.width > 0 && rect.height > 0;
  const inViewport = (element) => shown(element) && intersects(element.getBoundingClientRect());
  const normalize = (text) => text.replace(/\s+/gu, " ").trim();
  const segmenter = new Intl.Segmenter("ko", { granularity: "word" });
  const countWords = (text) => [...segmenter.segment(text)].filter((segment) => segment.isWordLike).length;
  const texts = { document: [], viewport: [], mainDocument: [], mainViewport: [] };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    if (!parent || parent.closest("script,style,noscript,template") || !shown(parent)) continue;
    const text = normalize(node.textContent ?? "");
    if (!text) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const visibleRects = [...range.getClientRects()].filter(intersects);
    texts.document.push(text);
    if (inMain(parent)) texts.mainDocument.push(text);
    if (visibleRects.length) {
      texts.viewport.push(text);
      if (inMain(parent)) texts.mainViewport.push(text);
    }
  }
  const textMetrics = Object.fromEntries(Object.entries(texts).map(([key, parts]) => {
    const text = parts.join(" ");
    return [key, { words: countWords(text), whitespaceTokens: text ? text.split(/\s+/u).length : 0, characters: text.length }];
  }));
  const controls = [...document.querySelectorAll("button,a[href],input:not([type='hidden']),select,textarea,[role='button'],[role='tab'],[role='switch'],[role='checkbox'],summary")].filter(shown);
  const describe = (element) => ({
    tag: element.tagName.toLowerCase(), role: element.getAttribute("role"),
    label: normalize(element.innerText || element.getAttribute("aria-label") || element.getAttribute("title") || element.getAttribute("placeholder") || "").slice(0, 140),
    href: element instanceof HTMLAnchorElement ? element.getAttribute("href") : null,
    disabled: element.matches(":disabled,[aria-disabled='true']"),
    inMain: inMain(element),
  });
  const visibleControls = controls.filter(inViewport);
  // 명시된 primary 스타일 후보를 기록한다. 이것만으로 제품의 주 행동을 확정하지 않는다.
  const primary = visibleControls.filter((element) => element.matches("[data-primary-action],[data-variant='primary'],[data-variant='solid']")
    || /(?:^|\s)(?:bg-(?:accent|primary)(?:\s|\/|$)|pf-btn-primary(?:\s|$)|btn-primary(?:\s|$))/u.test(element.className));
  const images = [...document.images].filter(inViewport).map((element) => ({
    src: element.currentSrc || element.src, alt: element.alt,
    informativeCandidate: element.alt.trim().length > 0 && element.getAttribute("role") !== "presentation",
    linkedAction: Boolean(element.closest("a[href],button,[role='button']")),
    broken: element.complete && element.naturalWidth === 0,
    loaded: element.complete && element.naturalWidth > 0,
    inMain: inMain(element), rect: clipped(element.getBoundingClientRect()),
  }));
  const unionArea = (rects) => {
    const xs = [...new Set(rects.flatMap((rect) => [rect.left, rect.right]))].sort((a, b) => a - b);
    let area = 0;
    for (let index = 1; index < xs.length; index += 1) {
      const left = xs[index - 1], right = xs[index];
      const intervals = rects.filter((rect) => rect.left < right && rect.right > left)
        .map((rect) => [rect.top, rect.bottom]).sort((a, b) => a[0] - b[0]);
      let start = 0, end = 0, height = 0;
      for (const [top, bottom] of intervals) {
        if (top > end) { height += end - start; start = top; end = bottom; }
        else end = Math.max(end, bottom);
      }
      area += (right - left) * (height + end - start);
    }
    return Math.round(area);
  };
  const mainWords = textMetrics.mainViewport.words;
  const mainImages = images.filter((image) => image.inMain);
  const backgrounds = [...document.body.querySelectorAll("*")].filter((element) => inMain(element) && inViewport(element)).flatMap((element) => {
    const candidates = [["element", styleOf(element)], ["before", view.getComputedStyle(element, "::before")], ["after", view.getComputedStyle(element, "::after")]];
    return candidates.filter(([, style]) => /url\(/u.test(style.backgroundImage)).map(([pseudo, style]) => ({ pseudo, source: style.backgroundImage.slice(0, 300), rect: clipped(element.getBoundingClientRect()) }));
  });
  const canvases = [...document.querySelectorAll("canvas")].filter((element) => inMain(element) && inViewport(element));
  const vectors = [...document.querySelectorAll("svg")].filter((element) => inMain(element) && inViewport(element));
  const videos = [...document.querySelectorAll("video")].filter((element) => inMain(element) && inViewport(element));
  const areaRatio = (elements) => unionArea(elements.map((element) => clipped(element.getBoundingClientRect()))) / (view.innerWidth * view.innerHeight);
  return {
    measurement: "visible-text-node-intersection; ko-Intl.Segmenter; viewport-only-screenshot",
    text: textMetrics,
    mainWordsPer100kPixels: Math.round(mainWords * 1000000 / (view.innerWidth * view.innerHeight)) / 10,
    controls: { document: controls.length, viewport: visibleControls.length, mainViewport: visibleControls.filter(inMain).length, primaryStyleCandidates: primary.map(describe), visible: visibleControls.map(describe) },
    images: { viewport: images.length, mainViewport: mainImages.length, informativeCandidates: mainImages.filter((image) => image.informativeCandidate && image.loaded).length, linkedActions: mainImages.filter((image) => image.linkedAction && image.loaded).length, broken: images.filter((image) => image.broken).length, pending: images.filter((image) => !image.loaded && !image.broken).length, mainAreaRatio: unionArea(mainImages.filter((image) => image.loaded).map((image) => image.rect)) / (view.innerWidth * view.innerHeight), items: images },
    graphics: { cssBackgrounds: backgrounds.length, cssBackgroundAreaRatio: unionArea(backgrounds.map((entry) => entry.rect)) / (view.innerWidth * view.innerHeight), inlineSvg: vectors.length, svgAreaRatio: areaRatio(vectors), canvases: canvases.length, allocatedCanvasAreaRatio: areaRatio(canvases), videos: videos.length, videoAreaRatio: areaRatio(videos), backgroundItems: backgrounds, semanticMeaning: "CSS·SVG·canvas 영역은 설명용 이미지의 기능 증거가 아니며 스크린샷과 연결 동작을 함께 판정한다." },
    headings: [...new Set(scopes.flatMap((scope) => [...scope.querySelectorAll("h1,h2,h3")]))].filter(inViewport).map((element) => normalize(element.innerText)),
    links: [...new Set(controls.filter((element) => element instanceof HTMLAnchorElement && inViewport(element)).map((element) => element.getAttribute("href")))],
    overflowPixels: Math.max(0, document.documentElement.scrollWidth - view.innerWidth),
    viewport: { width: view.innerWidth, height: view.innerHeight },
    clickDepth: { status: "not-measured", reason: "직접 URL 방문은 사용자 여정의 클릭 수가 아닙니다." },
  };
}
