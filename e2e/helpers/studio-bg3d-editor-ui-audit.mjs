import AxeBuilder from "@axe-core/playwright";

/** 실제로 렌더된 영역만 읽고, 체크박스의 네이티브 label 클릭 영역을 함께 측정한다. */
export async function inspectBg3dEditorUi(page, selector) {
  return page.evaluate(scopeSelector => {
    const scope = document.querySelector(scopeSelector);
    if (!scope) throw new Error(`검사할 화면 영역이 없어요: ${scopeSelector}`);
    const visible = element => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && element.getClientRects().length > 0;
    const name = element => (element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent || element.getAttribute("name") || element.tagName).replace(/\s+/gu, " ").trim().slice(0, 140);
    const describe = element => ({ tag: element.tagName.toLowerCase(), name: name(element), id: element.id,
      testId: element.getAttribute("data-testid"), className: typeof element.className === "string" ? element.className : "" });
    const hasZeroAreaClip = (style, rect) => {
      const clip = /^rect\(([^)]+)\)$/u.exec(style.clip)?.[1].split(/[\s,]+/u).map(value =>
        /^-?(?:\d*\.)?\d+px$/u.test(value) ? Number.parseFloat(value) : Number.NaN);
      if (clip?.length === 4 && clip.every(Number.isFinite) && (clip[1] <= clip[3] || clip[2] <= clip[0])) return true;
      const inset = /^inset\(([^)]+)\)$/u.exec(style.clipPath)?.[1].trim().split(/\s+/u);
      if (!inset || inset.length < 1 || inset.length > 4
          || inset.some(value => !/^-?(?:\d*\.)?\d+(?:px|%)$/u.test(value))) return false;
      const [top, right = top, bottom = top, left = right] = inset;
      const length = (value, size) => Number.parseFloat(value) * (value.endsWith("%") ? size / 100 : 1);
      return length(top, rect.height) + length(bottom, rect.height) >= rect.height
        || length(left, rect.width) + length(right, rect.width) >= rect.width;
    };
    const controls = [];
    for (const element of scope.querySelectorAll('button, input:not([type="hidden"]), select, textarea, a[href], summary, [role="button"], [role="tab"]')) {
      if (!visible(element)) continue;
      let target = element;
      if (element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)) {
        const labels = [...(element.labels ?? [])].filter(visible);
        target = labels.sort((left, right) => right.getBoundingClientRect().width * right.getBoundingClientRect().height
          - left.getBoundingClientRect().width * left.getBoundingClientRect().height)[0] ?? element;
      }
      const rect = target.getBoundingClientRect(), center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      let centerVisible = center.x > 0 && center.y > 0 && center.x < innerWidth && center.y < innerHeight;
      for (let ancestor = target.parentElement; centerVisible && ancestor; ancestor = ancestor.parentElement) {
        const bounds = ancestor.getBoundingClientRect(), style = getComputedStyle(ancestor);
        if (/^(auto|scroll|hidden|clip)$/u.test(style.overflowX) && (center.x < bounds.left || center.x >= bounds.right)) centerVisible = false;
        if (/^(auto|scroll|hidden|clip)$/u.test(style.overflowY) && (center.y < bounds.top || center.y >= bounds.bottom)) centerVisible = false;
      }
      const hit = centerVisible ? document.elementFromPoint(center.x, center.y) : null;
      const coveredBy = centerVisible && hit && !target.contains(hit) && !element.contains(hit) ? describe(hit) : null;
      controls.push({ ...describe(element), disabled: element.matches(":disabled") || element.getAttribute("aria-disabled") === "true",
        labelTarget: target !== element, width: rect.width, height: rect.height, coveredBy,
        inViewport: rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight });
    }
    const smallTargets = controls.filter(item => !item.disabled && (item.width < 43.99 || item.height < 43.99));
    const brokenImages = [...scope.querySelectorAll("img")].filter(visible)
      .filter(image => image.complete && image.naturalWidth === 0).map(image => ({ ...describe(image), source: image.currentSrc || image.src }));
    const horizontalClips = [...scope.querySelectorAll("input:not([type='hidden']), select, textarea, button, label, p, h2, h3, h4")]
      .filter(visible).flatMap(element => {
        const style = getComputedStyle(element), rect = element.getBoundingClientRect();
        // 스크린 리더 설명의 면적 0 CSS clip은 화면에 보이는 글자의 잘림이 아니다.
        // 실제로 보이는 작은 영역이나 일반 overflow는 계속 검사한다.
        if (hasZeroAreaClip(style, rect)) return [];
        if (rect.width <= 0 || element.scrollWidth <= element.clientWidth + 1 || style.textOverflow === "ellipsis"
          || element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return [];
        return [{ ...describe(element), overflowPx: element.scrollWidth - element.clientWidth, overflowX: style.overflowX }];
      });
    return { pageOverflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      scopeOverflowPx: Math.max(0, scope.scrollWidth - scope.clientWidth),
      controls, smallTargets, brokenImages, horizontalClips, coveredControls: controls.filter(item => !item.disabled && item.coveredBy),
      viewport: { width: innerWidth, height: innerHeight },
      scope: { ...describe(scope), width: scope.getBoundingClientRect().width, height: scope.getBoundingClientRect().height },
      wordBreak: getComputedStyle(scope).wordBreak };
  }, selector);
}

/** 거대한 편집기 전체를 한 번에 분석하지 않고 현재 열린 제품 영역을 순차 검사한다. */
export async function inspectBg3dEditorContrast(page, selector) {
  const result = await new AxeBuilder({ page }).include(selector).withRules(["color-contrast", "button-name", "label"]).analyze();
  const resolvedAfterScroll = [];
  for (const rule of result.incomplete.filter(item => item.id === "color-contrast")) {
    for (const node of rule.nodes) {
      if (node.target.length !== 1 || typeof node.target[0] !== "string"
        || !node.any.some(check => check.data?.messageKey === "elmPartiallyObscured")) continue;
      const target = node.target[0], locator = page.locator(target);
      if (await locator.count() !== 1) continue;
      const scrollPositions = await locator.evaluate(element => {
        const positions = [];
        for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
          positions.push([ancestor.scrollLeft, ancestor.scrollTop]);
        }
        element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        return positions;
      });
      try {
        const retry = await new AxeBuilder({ page }).include(target).withRules(["color-contrast"]).analyze();
        const checks = retry.passes.flatMap(pass => pass.nodes);
        for (const entry of checks) {
          if (entry.target.length !== 1 || typeof entry.target[0] !== "string"
            || !await locator.evaluate((element, matched) => element.matches(matched), entry.target[0])) continue;
          const ratio = entry.any.find(check => check.id === "color-contrast")?.data?.contrastRatio;
          if (typeof ratio === "number" && ratio >= 4.5) resolvedAfterScroll.push({ node, target, ratio });
        }
        result.violations.push(...retry.violations);
      } finally {
        await locator.evaluate((element, positions) => {
          let ancestor = element.parentElement;
          for (const [left, top] of positions) {
            if (!ancestor) break;
            ancestor.scrollTo({ left, top, behavior: "instant" });
            ancestor = ancestor.parentElement;
          }
        }, scrollPositions);
      }
    }
  }
  const summarize = items => items.map(item => ({ id: item.id, impact: item.impact, description: item.description,
    nodes: item.nodes.map(node => ({ target: node.target, html: node.html, failureSummary: node.failureSummary,
      checks: [...node.any, ...node.all, ...node.none].map(check => ({ id: check.id, message: check.message, data: check.data })) })) }));
  const incomplete = result.incomplete.map(rule => ({ ...rule, nodes: rule.nodes.filter(node =>
    !resolvedAfterScroll.some(resolution => resolution.node === node)) })).filter(rule => rule.nodes.length > 0);
  return { violations: summarize(result.violations), incomplete: summarize(incomplete),
    resolvedAfterScroll: resolvedAfterScroll.map(({ target, ratio }) => ({ target, ratio })),
    passes: result.passes.map(item => ({ id: item.id, nodes: item.nodes.length })) };
}

/** 합성 프레임을 브라우저에서 해독한다. WebGL drawing buffer를 직접 읽어 빈 화면으로 오판하지 않는다. */
export async function captureBg3dEditorViewport(page, file) {
  const canvas = page.locator('[data-testid="studio-bg3d-viewport"] canvas').first();
  const png = await canvas.screenshot({ path: file });
  return page.evaluate(async encoded => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
    const surface = new OffscreenCanvas(160, 120), context = surface.getContext("2d");
    if (!context) throw new Error("뷰포트 프레임을 해독할 수 없어요.");
    context.drawImage(bitmap, 0, 0, 160, 120);
    const pixels = context.getImageData(0, 0, 160, 120).data, histogram = new Map(), tiles = new Float64Array(16 * 12 * 3);
    for (let index = 0; index < pixels.length; index += 4) {
      const key = `${pixels[index] >> 4},${pixels[index + 1] >> 4},${pixels[index + 2] >> 4}`;
      histogram.set(key, (histogram.get(key) ?? 0) + 1);
      const pixel = index / 4, tile = (Math.floor(Math.floor(pixel / 160) / 10) * 16 + Math.floor((pixel % 160) / 10)) * 3;
      for (let channel = 0; channel < 3; channel += 1) tiles[tile + channel] += pixels[index + channel] / 100;
    }
    const result = { width: bitmap.width, height: bitmap.height, distinctColors: histogram.size,
      dominantShare: Math.max(...histogram.values()) / (160 * 120), colorTiles: [...tiles].map(value => Number(value.toFixed(2))) };
    bitmap.close(); return result;
  }, png.toString("base64"));
}

export async function inspectBg3dEditorGpu(page) {
  return page.locator('[data-testid="studio-bg3d-viewport"] canvas').first().evaluate(canvas => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("실제 3D 캔버스가 없어요.");
    const gl = canvas.getContext("webgl2");
    if (!gl) return { backend: "not-webgl2", width: canvas.width, height: canvas.height };
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return { backend: "webgl2", renderer, software: /swiftshader|llvmpipe|software/iu.test(renderer),
      vendor: extension ? gl.getParameter(extension.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      version: gl.getParameter(gl.VERSION), contextLost: gl.isContextLost(), width: canvas.width, height: canvas.height };
  });
}
