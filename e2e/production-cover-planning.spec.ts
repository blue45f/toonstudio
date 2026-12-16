import { createHash } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import {
  createProductionProjectAggregate,
  validatePlanningRevision,
  validateProjectBrief,
  type ProjectBrief,
} from "@toonstudio/contracts/production";

import { createProductionDemoProject } from "../apps/web/src/domains/creator/production-hub/production-demo";

import type { ProductionProjectRecord } from "../apps/web/src/domains/creator/production-hub/production-api";
import type { HydratePayload } from "../apps/web/src/shared/lib/store-types";

const PROJECT_ID = "production-cover-planning-browser";
const TITLE = "표지와 기획 실제 저장 검증";
const FILE_NAME = "production-cover.png";
const GENRES = ["판타지", "미스터리"];
const AUDIENCE = ["성인 독자", "장편 판타지 독자"];
const ACTOR = { id: "production-cover-browser-owner", name: "제작 검증자", email: null, image: null, role: "user" };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("HTTP fixture의 객체 응답이 없습니다.");
  return Object.fromEntries(Object.entries(value));
}

function text(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) throw new Error("HTTP 명령의 필수 문자열이 없습니다.");
  return value;
}

async function clickVisible(target: Locator): Promise<void> {
  await expect(target).toBeVisible({ timeout: 10_000 });
  if ((target.page().viewportSize()?.width ?? 1440) < 768) await target.tap({ timeout: 10_000 });
  else await target.click({ timeout: 10_000 });
}

async function assertButtonTouchTarget(target: Locator, info: TestInfo, label: string): Promise<void> {
  await expect(target).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => target.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return Math.min(bounds.width, bounds.height);
  }), { timeout: 10_000, message: `${label} 실제 버튼의 가로·세로가 모두 44px 이상이어야 합니다.` }).toBeGreaterThanOrEqual(44);
  const actual = await target.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { tag: element.tagName, text: element.textContent?.trim(), width: bounds.width, height: bounds.height };
  });
  expect(actual.tag).toBe("BUTTON");
  await info.attach(`new-ui-button-${label}`, { contentType: "application/json", body: JSON.stringify({ label, ...actual }) });
}

async function inspectNewUi(page: Page, info: TestInfo, surface: Locator, label: string, screenshotFocus: Locator = surface): Promise<void> {
  await expect(surface).toHaveCount(1, { timeout: 10_000 });
  await surface.scrollIntoViewIfNeeded({ timeout: 10_000 });
  // 실제 확인한 새 UI의 CSS 경로를 읽기만 한다. Axe 범위를 위해 DOM 속성이나 앱 상태를 주입하지 않는다.
  const selector = await surface.evaluate(element => {
    const anchor = element.closest('[data-route-ready="production-project"]');
    if (!anchor) throw new Error("새 제작 UI의 정본 화면 범위가 없습니다.");
    const segments: string[] = [];
    let current: Element = element;
    while (current !== anchor) {
      const parent = current.parentElement;
      if (!parent) throw new Error("새 제작 UI의 조상 경로가 끊겼습니다.");
      const index = Array.from(parent.children).indexOf(current) + 1;
      segments.unshift(`${current.tagName.toLowerCase()}:nth-child(${index})`);
      current = parent;
    }
    const query = '[data-route-ready="production-project"] > ' + segments.join(" > ");
    if (document.querySelectorAll(query).length !== 1 || document.querySelector(query) !== element) {
      throw new Error("색 대비 검사 범위가 실제 UI 요소 하나와 일치하지 않습니다.");
    }
    return query;
  });
  const result = await new AxeBuilder({ page }).include(selector).withRules(["color-contrast"]).analyze();
  const violations = result.violations.map(rule => ({ id: rule.id, nodes: rule.nodes.map(node => ({ target: node.target, failureSummary: node.failureSummary })) }));
  const incomplete = result.incomplete.map(rule => ({ id: rule.id, nodes: rule.nodes.map(node => ({ target: node.target, failureSummary: node.failureSummary })) }));
  const contrastBounds = await page.evaluate(({ scope, rules }) => {
    type Rgb = readonly [number, number, number];
    const canvas = document.createElement("canvas"); canvas.width = 1; canvas.height = 1;
    const context = canvas.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
    if (!context) throw new Error("색 대비 증거의 분리된 sRGB 표면을 만들지 못했습니다.");
    const require = (ok: boolean, reason: string): void => { if (!ok) throw new Error(reason); };
    const opaqueRgb = (value: string): Rgb => {
      require(!value.includes("/") && !value.startsWith("rgba("), "불투명으로 증명하지 못한 CSS 색");
      require(CSS.supports("color", value), "브라우저가 지원하지 않는 CSS 색");
      // 낮은 alpha의 8-bit 픽셀을 역산하지 않는다. 오직 alpha 1 색만 분리된 표면에서 읽는다.
      context.fillStyle = "#010203"; context.fillStyle = value; const first = context.fillStyle;
      context.fillStyle = "#fefdfc"; context.fillStyle = value;
      require(first === context.fillStyle, "Canvas가 CSS 색을 받지 못했습니다.");
      context.globalCompositeOperation = "copy"; context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      if (r === undefined || g === undefined || b === undefined || a !== 255) throw new Error("불투명 sRGB 변환 실패");
      return [r / 255, g / 255, b / 255];
    };
    const transparent = (value: string) => value === "transparent" || /^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/u.test(value);
    const none = (value: string) => value === "none" || value === "";
    const numericPx = (value: string) => {
      require(/^\d+(?:\.\d+)?px$/u.test(value), "지원하지 않는 테두리·모서리 단위");
      return Number.parseFloat(value);
    };
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    const linear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    const encoded = (value: number) => value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
    // Oklab inverse, public-domain coefficients: https://bottosson.github.io/posts/oklab/
    const oklchLinearRgb = (lightness: number, chroma: number, hue: number): Rgb => {
      const a = chroma * Math.cos(hue * Math.PI / 180), b = chroma * Math.sin(hue * Math.PI / 180);
      const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
      const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
      const s = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3;
      return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
    };
    const luminance = (rgb: Rgb) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
    const channelMargin = 1 / 255; // opaque Canvas 색 변환의 8-bit 양자화를 양쪽으로 넓힌다.
    const low = (rgb: Rgb): Rgb => [clamp(rgb[0] - channelMargin), clamp(rgb[1] - channelMargin), clamp(rgb[2] - channelMargin)];
    const high = (rgb: Rgb): Rgb => [clamp(rgb[0] + channelMargin), clamp(rgb[1] + channelMargin), clamp(rgb[2] + channelMargin)];
    const composite = (base: Rgb, paint: Rgb, alpha: number): Rgb => [
      base[0] * (1 - alpha) + paint[0] * alpha, base[1] * (1 - alpha) + paint[1] * alpha,
      base[2] * (1 - alpha) + paint[2] * alpha,
    ];
    const elementPath = (element: Element) => {
      const segments: string[] = [];
      for (let current: Element | null = element; current; current = current.parentElement) {
        const index = current.parentElement ? Array.from(current.parentElement.children).indexOf(current) + 1 : 1;
        segments.unshift(`${current.tagName.toLowerCase()}:nth-child(${index})`);
      }
      return segments.join(" > ");
    };
    const nativeClosedDetailsProof = (candidate: Element) => {
      // HTML rendering §details: 닫힌 content slot은 content-visibility:hidden이어서 layout rect가 남을 수 있다.
      // CSSOM View §checkVisibility: flat-tree ancestor의 hidden을 확인한다. box 부재만으로는 제외하지 않는다.
      const supportsDetailsContent = CSS.supports("selector(details::details-content)");
      if (!supportsDetailsContent || typeof candidate.checkVisibility !== "function"
        || !CSS.supports("selector(:modal)") || !CSS.supports("selector(:popover-open)")) return null;
      // top-layer 페인트는 조상 clipping과 분리될 수 있으므로 이 제외 규칙을 적용하지 않는다.
      if (candidate.closest(":modal, :popover-open") || document.fullscreenElement?.contains(candidate)) return null;
      for (let ancestor = candidate.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (!(ancestor instanceof HTMLDetailsElement) || ancestor.open || ancestor.hasAttribute("open")) continue;
        const firstSummary = [...ancestor.children].find(child => child instanceof HTMLElement && child.localName === "summary");
        const insideFirstSummary = firstSummary?.contains(candidate) ?? false;
        if (insideFirstSummary) continue;
        const contentVisibility = getComputedStyle(ancestor, "::details-content").contentVisibility;
        if (contentVisibility !== "hidden") continue;
        const candidateVisible = candidate.checkVisibility();
        if (candidateVisible) continue;
        return { method: "native-closed-details-content-hidden", detailsPath: elementPath(ancestor), detailsOpen: ancestor.open,
          detailsHasOpenAttribute: ancestor.hasAttribute("open"), containsCandidate: ancestor.contains(candidate),
          firstSummaryPath: firstSummary ? elementPath(firstSummary) : null, insideFirstSummary,
          supportsDetailsContent, contentVisibility, candidateVisible, candidatePath: elementPath(candidate),
          candidateDisplay: getComputedStyle(candidate).display, outsideTopLayer: true };
      }
      return null;
    };
    const surface = document.querySelector(scope);
    return rules.flatMap(rule => rule.nodes.map(node => {
      const target = node.target;
      const nativeHiddenOverlaps: NonNullable<ReturnType<typeof nativeClosedDetailsProof>>[] = [];
      let nativeHiddenCandidates = 0;
      try {
        require(rule.id === "color-contrast", "대비 이외의 incomplete는 별도 검토 필요");
        const query = target.length === 1 && typeof target[0] === "string" ? target[0] : null;
        if (!query) throw new Error("복합 frame·shadow target은 지원하지 않습니다.");
        const found = document.querySelectorAll(query), element = found.item(0);
        if (found.length !== 1 || !element || !surface?.contains(element)) throw new Error("실제 scope 안 단일 텍스트가 아닙니다.");
        require(element.children.length === 0, "서로 다른 스타일이 섞인 텍스트 노드");
        const ancestors: Element[] = [];
        for (let current: Element | null = element; current; current = current.parentElement) ancestors.push(current);
        const chain = ancestors.map(current => ({ element: current, style: getComputedStyle(current) }));
        const ownerIndex = chain.findIndex(({ style }) => !transparent(style.backgroundColor));
        const owner = chain[ownerIndex], foreground = chain[0];
        if (!owner || !foreground) throw new Error("불투명 배경 소유자가 없습니다.");
        require(owner.element.classList.contains("creator-workflow-panel"), "확인한 제작 카드 배경 범위 밖");
        const baseRgb = opaqueRgb(owner.style.backgroundColor), foregroundRgb = opaqueRgb(foreground.style.color);
        require(foreground.style.getPropertyValue("-webkit-text-fill-color") === foreground.style.color,
          "글자 fill이 정본 color와 다릅니다.");
        // 관측한 구조만 인정한다. 한 색→완전 투명은 rectangular 보간의 premultiplied 색이 일정하다.
        // CSS Color 4 §13.5, Compositing §5.1; WCAG 2.2 relative luminance/contrast ratio.
        const gradient = /^linear-gradient\(([-+]?\d+(?:\.\d+)?)deg,\s*oklch\(([\d.]+)\s+([\d.]+)\s+([-+\d.]+)\s*\/\s*([\d.]+)\),\s*rgba\(0,\s*0,\s*0,\s*0\)\s+([\d.]+)%\)$/u.exec(owner.style.backgroundImage);
        if (!gradient) throw new Error("확인한 단일 색→투명 gradient 구조가 아닙니다.");
        const [, angleText, lightness, chroma, hue, alphaText, stopText] = gradient;
        if (!angleText || !lightness || !chroma || !hue || !alphaText || !stopText) throw new Error("gradient 색 성분이 없습니다.");
        const alphaMax = Number(alphaText);
        require(Number.isFinite(alphaMax) && alphaMax > 0 && alphaMax <= 0.06, "관측한 최대 alpha 6% 범위 밖");
        const overlayLinearRgb = oklchLinearRgb(Number(lightness), Number(chroma), Number(hue));
        require(overlayLinearRgb.every(value => Number.isFinite(value) && value > 1e-5 && value < 1 - 1e-5),
          "gradient 색이 sRGB gamut 경계 밖이거나 너무 가까워 mapping 순서를 보장하지 못합니다.");
        const overlayCss = `oklch(${lightness} ${chroma} ${hue})`, overlayRgb = opaqueRgb(overlayCss);
        const range = document.createRange(); range.selectNodeContents(element);
        const textRects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
        require(textRects.length > 0, "실제 텍스트 Range가 없습니다.");
        const ownerRect = owner.element.getBoundingClientRect();
        const inset = Math.max(...[owner.style.borderTopLeftRadius, owner.style.borderTopRightRadius,
          owner.style.borderBottomLeftRadius, owner.style.borderBottomRightRadius, owner.style.borderTopWidth,
          owner.style.borderBottomWidth, owner.style.borderLeftWidth, owner.style.borderRightWidth].map(numericPx)) + 1;
        require(textRects.every(rect => rect.left >= ownerRect.left + inset && rect.right <= ownerRect.right - inset
          && rect.top >= ownerRect.top + inset && rect.bottom <= ownerRect.bottom - inset), "텍스트가 불투명한 카드 안쪽을 벗어납니다.");
        require(owner.style.backgroundOrigin === "padding-box" && ["auto", "auto auto"].includes(owner.style.backgroundSize)
          && owner.style.backgroundPosition === "0% 0%" && owner.style.backgroundAttachment === "scroll"
          && owner.style.backgroundRepeat === "repeat" && owner.style.backgroundClip === "border-box",
          "실측한 padding-box 크기의 gradient 배치가 아닙니다.");
        const gradientBox = { x: ownerRect.left + numericPx(owner.style.borderLeftWidth), y: ownerRect.top + numericPx(owner.style.borderTopWidth),
          width: ownerRect.width - numericPx(owner.style.borderLeftWidth) - numericPx(owner.style.borderRightWidth),
          height: ownerRect.height - numericPx(owner.style.borderTopWidth) - numericPx(owner.style.borderBottomWidth) };
        const angle = Number(angleText) * Math.PI / 180, dx = Math.sin(angle), dy = -Math.cos(angle);
        const lineLength = Math.abs(gradientBox.width * dx) + Math.abs(gradientBox.height * dy), transparentStop = Number(stopText) / 100;
        require(lineLength > 0 && Number.isFinite(lineLength) && transparentStop > 0 && transparentStop <= 1,
          "gradient 길이 또는 투명 stop 위치가 올바르지 않습니다.");
        // CSS Images 3 §3.1.1: 실제 text Range를 1px 넓혀 그 위의 alpha 전체를 둘러싼다.
        const progress = (x: number, y: number) => 0.5 + (dx * (x - gradientBox.x - gradientBox.width / 2)
          + dy * (y - gradientBox.y - gradientBox.height / 2)) / lineLength;
        const progressMin = Math.min(...textRects.flatMap(rect => [progress(rect.left - 1, rect.top - 1),
          progress(rect.right + 1, rect.top - 1), progress(rect.left - 1, rect.bottom + 1), progress(rect.right + 1, rect.bottom + 1)]));
        const textAlphaMax = alphaMax * clamp(1 - progressMin / transparentStop);
        const behindOpaquePseudos = [];
        for (const [index, current] of chain.entries()) {
          const { element: ancestor, style } = current;
          require(style.opacity === "1" && style.mixBlendMode === "normal" && style.backgroundBlendMode.split(",").every(value => value.trim() === "normal"),
            "그룹 투명도 또는 blend 효과가 있습니다.");
          require(none(style.filter) && none(style.backdropFilter) && none(style.maskImage)
            && none(style.getPropertyValue("-webkit-mask-image")) && none(style.clipPath), "필터·mask·clip 효과가 있습니다.");
          require(none(style.textShadow) && none(style.boxShadow) && style.getPropertyValue("-webkit-text-stroke-width") === "0px",
            "그림자 또는 text stroke는 이 경계 계산으로 해소하지 않습니다.");
          require(style.transform === "none" && ancestor.getAnimations().every(animation => animation.playState !== "running"),
            "변환 또는 진행 중 animation이 있습니다.");
          require(["", "1", "normal"].includes(style.getPropertyValue("zoom")), "CSS zoom으로 gradient 좌표가 변합니다.");
          require(style.zIndex === "auto" || Number.isFinite(Number(style.zIndex)) && Number(style.zIndex) >= 0,
            "카드가 음수 stacking layer 안에 있습니다.");
          if (index < ownerIndex) require(style.backgroundImage === "none" && transparent(style.backgroundColor), "배경과 텍스트 사이에 별도 페인트가 있습니다.");
          for (const pseudo of ["::before", "::after"]) {
            const pseudoStyle = getComputedStyle(ancestor, pseudo);
            if (pseudoStyle.content === "none" || pseudoStyle.content === "normal" || pseudoStyle.display === "none") continue;
            const behind = index > ownerIndex && style.isolation === "isolate"
              && ["absolute", "fixed"].includes(pseudoStyle.position)
              && /^-\d+$/u.test(pseudoStyle.zIndex) && Number(pseudoStyle.zIndex) < 0;
            require(behind, "불투명 카드 뒤임을 증명하지 못한 활성 pseudo");
            behindOpaquePseudos.push({ ancestor: ancestor.getAttribute("class"), pseudo, position: pseudoStyle.position,
              zIndex: pseudoStyle.zIndex, isolation: style.isolation });
          }
        }
        // 다른 이미지·컨트롤·페인트가 텍스트 위에 겹치면 이 모델로 승인하지 않는다.
        for (const other of document.body.querySelectorAll("*")) {
          if (other === element || other.contains(element) || element.contains(other)) continue;
          const style = getComputedStyle(other), rect = other.getBoundingClientRect();
          if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") continue;
          const overlaps = textRects.some(textRect => rect.left < textRect.right && rect.right > textRect.left
            && rect.top < textRect.bottom && rect.bottom > textRect.top);
          const nativeHidden = nativeClosedDetailsProof(other);
          if (nativeHidden) {
            nativeHiddenCandidates += 1;
            if (overlaps) nativeHiddenOverlaps.push(nativeHidden);
            continue;
          }
          for (const pseudo of ["::before", "::after"]) {
            const pseudoStyle = getComputedStyle(other, pseudo);
            if (["none", "normal"].includes(pseudoStyle.content) || pseudoStyle.display === "none") continue;
            const px = (value: string) => /^\d+(?:\.\d+)?px$/u.test(value) ? Number.parseFloat(value) : null;
            const left = px(pseudoStyle.left), right = px(pseudoStyle.right), top = px(pseudoStyle.top), bottom = px(pseudoStyle.bottom);
            const width = px(pseudoStyle.width), height = px(pseudoStyle.height);
            const noExtraBox = [pseudoStyle.paddingTop, pseudoStyle.paddingRight, pseudoStyle.paddingBottom, pseudoStyle.paddingLeft,
              pseudoStyle.borderTopWidth, pseudoStyle.borderRightWidth, pseudoStyle.borderBottomWidth, pseudoStyle.borderLeftWidth,
              pseudoStyle.marginTop, pseudoStyle.marginRight, pseudoStyle.marginBottom, pseudoStyle.marginLeft].every(value => value === "0px");
            const originWidth = rect.width - (px(style.borderLeftWidth) ?? 0) - (px(style.borderRightWidth) ?? 0);
            const originHeight = rect.height - (px(style.borderTopWidth) ?? 0) - (px(style.borderBottomWidth) ?? 0);
            const contained = pseudoStyle.position === "absolute" && style.position !== "static"
              && other instanceof HTMLElement && Math.abs(rect.width - other.offsetWidth) <= 1 && Math.abs(rect.height - other.offsetHeight) <= 1
              && ["\"\"", "''"].includes(pseudoStyle.content) && pseudoStyle.transform === "none" && style.transform === "none"
              && none(pseudoStyle.filter) && none(pseudoStyle.backdropFilter) && none(pseudoStyle.boxShadow)
              && (pseudoStyle.outlineStyle === "none" || pseudoStyle.outlineWidth === "0px")
              && other.getAnimations().every(animation => animation.playState !== "running") && noExtraBox && width !== null && height !== null
              && ((left !== null && left + width <= originWidth) || (right !== null && right + width <= originWidth))
              && ((top !== null && top + height <= originHeight) || (bottom !== null && bottom + height <= originHeight));
            const paddedOverlap = textRects.some(textRect => rect.left - 2 < textRect.right && rect.right + 2 > textRect.left
              && rect.top - 2 < textRect.bottom && rect.bottom + 2 > textRect.top);
            const clippedStatic = pseudoStyle.position === "static" && ["hidden", "clip"].includes(style.overflowX)
              && ["hidden", "clip"].includes(style.overflowY);
            require(!paddedOverlap && (contained || clippedStatic),
              `다른 활성 pseudo의 범위가 불명확합니다: ${other.tagName}.${other.getAttribute("class") ?? ""}${pseudo}`);
          }
          if (!overlaps) continue;
          const directText = [...other.childNodes].some(child => child.nodeType === Node.TEXT_NODE && Boolean(child.textContent?.trim()));
          const painted = !transparent(style.backgroundColor) || style.backgroundImage !== "none"
            || directText || ["IMG", "SVG", "CANVAS", "VIDEO", "IFRAME", "INPUT", "TEXTAREA", "BUTTON"].includes(other.tagName);
          require(!painted, "다른 실제 페인트·텍스트가 텍스트 Range와 겹칩니다.");
        }
        // 같은 브라우저의 분리된 sRGB 표면에서도 normal source-over 양끝 합성을 확인한다.
        context.globalAlpha = 1; context.globalCompositeOperation = "copy"; context.fillStyle = owner.style.backgroundColor;
        context.fillRect(0, 0, 1, 1); context.globalCompositeOperation = "source-over";
        context.globalAlpha = alphaMax; context.fillStyle = overlayCss; context.fillRect(0, 0, 1, 1); context.globalAlpha = 1;
        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
        if (r === undefined || g === undefined || b === undefined || a !== 255) throw new Error("실제 source-over 확인 실패");
        const browserEndpoint: Rgb = [r / 255, g / 255, b / 255], expectedEndpoint = composite(baseRgb, overlayRgb, alphaMax);
        require(browserEndpoint.every((value, index) => {
          const expected = expectedEndpoint[index];
          return expected !== undefined && Math.abs(value - expected) <= 2 / 255;
        }), "브라우저 sRGB source-over가 경계 계산과 다릅니다.");
        // alpha 전체 구간을 채널별로 둘러싼다. 양끝 luminance만 min/max하면 중간 극값을 놓칠 수 있다.
        const baseLow = low(baseRgb), baseHigh = high(baseRgb);
        const atMaxLow = composite(baseLow, low(overlayRgb), textAlphaMax), atMaxHigh = composite(baseHigh, high(overlayRgb), textAlphaMax);
        const linearComposite = (base: Rgb, paint: Rgb): Rgb => {
          const channel = (index: 0 | 1 | 2) => encoded(linear(base[index]) * (1 - textAlphaMax) + linear(paint[index]) * textAlphaMax);
          return [channel(0), channel(1), channel(2)];
        };
        // DOM과 Canvas가 같은 합성 공간이라고 가정하지 않는다. sRGB/linear-sRGB 양쪽 경계의 합집합이다.
        const linearLow = linearComposite(baseLow, low(overlayRgb)), linearHigh = linearComposite(baseHigh, high(overlayRgb));
        const backgroundLow: Rgb = [Math.min(baseLow[0], atMaxLow[0], linearLow[0]), Math.min(baseLow[1], atMaxLow[1], linearLow[1]), Math.min(baseLow[2], atMaxLow[2], linearLow[2])];
        const backgroundHigh: Rgb = [Math.max(baseHigh[0], atMaxHigh[0], linearHigh[0]), Math.max(baseHigh[1], atMaxHigh[1], linearHigh[1]), Math.max(baseHigh[2], atMaxHigh[2], linearHigh[2])];
        const backgroundMin = luminance(low(backgroundLow)), backgroundMax = luminance(high(backgroundHigh));
        const foregroundMin = luminance(low(foregroundRgb)), foregroundMax = luminance(high(foregroundRgb));
        const contrastLowerBound = foregroundMin > backgroundMax ? (foregroundMin + 0.05) / (backgroundMax + 0.05)
          : foregroundMax < backgroundMin ? (backgroundMin + 0.05) / (foregroundMax + 0.05) : 1;
        return { target, resolved: contrastLowerBound >= 4.5, method: "opaque-panel-single-colour-alpha-bound",
          requiredRatio: 4.5, contrastLowerBound, channelMargin,
          foreground: { css: foreground.style.color, rgb: foregroundRgb, fontSize: foreground.style.fontSize, fontWeight: foreground.style.fontWeight },
          background: { css: owner.style.backgroundColor, rgb: baseRgb, gradient: owner.style.backgroundImage,
            overlayCss, overlayRgb, overlayLinearRgb, alphaMax, textAlphaMax, gradientBox, lineLength, progressMin, transparentStop,
            compositingSpaces: ["srgb", "srgb-linear"], browserEndpoint, channelLow: backgroundLow, channelHigh: backgroundHigh },
          luminance: { backgroundMin, backgroundMax, foregroundMin, foregroundMax }, behindOpaquePseudos,
          nativeClosedDetails: { suppressedCandidateObservations: nativeHiddenCandidates, overlappingCandidates: nativeHiddenOverlaps },
          textRects: textRects.map(rect => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })),
          checkedAncestors: chain.map(({ element: ancestor, style }) => ({ tag: ancestor.tagName, className: ancestor.getAttribute("class"),
            color: style.color, backgroundColor: style.backgroundColor, backgroundImage: style.backgroundImage,
            opacity: style.opacity, mixBlendMode: style.mixBlendMode, backgroundBlendMode: style.backgroundBlendMode,
            filter: style.filter, backdropFilter: style.backdropFilter, maskImage: style.maskImage, clipPath: style.clipPath,
            boxShadow: style.boxShadow, textShadow: style.textShadow, transform: style.transform, zIndex: style.zIndex, isolation: style.isolation })) };
      } catch (error) {
        return { target, resolved: false, reason: error instanceof Error ? error.message : String(error),
          nativeClosedDetails: { suppressedCandidateObservations: nativeHiddenCandidates, overlappingCandidates: nativeHiddenOverlaps } };
      }
    }));
  }, { scope: selector, rules: incomplete });
  await info.attach(`new-ui-contrast-bounds-${label}`, { contentType: "application/json", body: JSON.stringify(contrastBounds) });
  expect(await surface.evaluate((element, query) => document.querySelector(query) === element, selector)).toBe(true);
  const geometry = await surface.evaluate(element => ({
    documentOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    surfaceOverflow: Math.max(0, element.scrollWidth - element.clientWidth),
    viewportWidth: document.documentElement.clientWidth, surfaceWidth: element.clientWidth,
    theme: document.documentElement.getAttribute("data-design-theme"),
  }));
  const screenshot = info.outputPath(`${label}-${page.viewportSize()?.width ?? 0}.png`);
  await screenshotFocus.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await expect(screenshotFocus).toBeInViewport({ ratio: 1, timeout: 10_000 });
  await page.screenshot({ path: screenshot });
  await info.attach(label, { path: screenshot, contentType: "image/png" });
  await info.attach(`new-ui-gates-${label}`, { contentType: "application/json",
    body: JSON.stringify({ label, selector, geometry, colorContrast: { violations, incomplete,
      bounds: contrastBounds.map(value => ({ target: value.target, resolved: value.resolved,
        method: "method" in value ? value.method : null, reason: "reason" in value ? value.reason : null,
        requiredRatio: "requiredRatio" in value ? value.requiredRatio : null,
        contrastLowerBound: "contrastLowerBound" in value ? value.contrastLowerBound : null })) } }) });
  expect(violations, `${label} 색 대비 위반`).toEqual([]);
  // Axe의 원래 incomplete를 지우지 않는다. 관측한 gradient 모델로 입증한 node만 별도 해소한다.
  expect(contrastBounds).toHaveLength(incomplete.reduce((sum, rule) => sum + rule.nodes.length, 0));
  expect(contrastBounds.filter(value => !value.resolved), `${label} 아직 해소하지 못한 색 대비 항목`).toEqual([]);
  expect(geometry.documentOverflow, `${label} 문서 가로 넘침`).toBe(0);
  expect(geometry.surfaceOverflow, `${label} 새 UI 가로 넘침`).toBe(0);
}

async function coverPng(page: Page): Promise<{ dataUrl: string; bytes: Buffer }> {
  // 입력 파일만 만든다. 앱 store·인증·프로젝트 정본에는 쓰지 않는다.
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 32; canvas.height = 48;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("표지 PNG 표면을 만들지 못했습니다.");
    const image = context.createImageData(32, 48);
    for (let y = 4; y < 44; y += 1) for (let x = 4; x < 28; x += 1) {
      image.data.set([80, 160, 240, 128], (y * 32 + x) * 4);
    }
    for (let y = 12; y < 36; y += 1) for (let x = 8; x < 24; x += 1) {
      image.data.set([16, 72, 144, 255], (y * 32 + x) * 4);
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL("image/png");
  });
  const encoded = dataUrl.split(",")[1];
  if (!encoded) throw new Error("표지 PNG 데이터가 없습니다.");
  return { dataUrl, bytes: Buffer.from(encoded, "base64") };
}

async function assertCoverPixels(image: Locator): Promise<void> {
  await expect(image).toBeVisible({ timeout: 10_000 });
  // 헤더와 준비 미리보기는 loading="lazy"다. 실제 스크롤 뒤 로딩 완료를 제한 시간 안에 확인한다.
  await image.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await expect(image).toHaveJSProperty("complete", true, { timeout: 10_000 });
  await expect(image).toHaveJSProperty("naturalWidth", 32, { timeout: 10_000 });
  await expect(image).toHaveJSProperty("naturalHeight", 48, { timeout: 10_000 });
  const pixels = await image.evaluate(element => {
    if (!(element instanceof HTMLImageElement)) throw new Error("실제 표지 이미지가 아닙니다.");
    const canvas = document.createElement("canvas");
    canvas.width = element.naturalWidth; canvas.height = element.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("표지 원본 픽셀을 읽지 못했습니다.");
    context.drawImage(element, 0, 0);
    const rgba = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
    return { width: canvas.width, height: canvas.height, empty: rgba(0, 0), half: rgba(4, 4), opaque: rgba(16, 24) };
  });
  expect({ width: pixels.width, height: pixels.height }).toEqual({ width: 32, height: 48 });
  expect(pixels.empty).toEqual([0, 0, 0, 0]);
  expect(pixels.opaque).toEqual([16, 72, 144, 255]);
  expect(pixels.half[3]).toBe(128);
  [80, 160, 240].forEach((expected, index) => {
    const actual = pixels.half[index];
    if (actual === undefined) throw new Error("반투명 표지의 RGB 채널이 없습니다.");
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
  });
}

function initialRecord(): ProductionProjectRecord {
  const aggregate = createProductionProjectAggregate({
    projectId: PROJECT_ID, workId: "production-cover-browser-work", title: TITLE,
    coverImageUrl: null, collaborationModel: "co-creator", ownerPartyId: "party-browser-owner",
    ownerUserId: ACTOR.id, ownerDisplayName: ACTOR.name, at: "2026-12-09T00:00:00.000Z",
  });
  const owner = aggregate.assignments.find(assignment => assignment.partyId === "party-browser-owner");
  const sample = createProductionDemoProject().projectBriefs[0];
  if (!owner || !sample) throw new Error("정본 제작 프로젝트의 소유자·개요 fixture가 없습니다.");
  const approved: ProjectBrief = {
    ...sample, id: "browser-brief-approved-v3", projectId: PROJECT_ID, revision: 3,
    status: "approved", title: TITLE, approvedByAssignmentIds: [owner.id],
  };
  expect(validateProjectBrief(approved)).toEqual([]);
  return { aggregate: { ...aggregate, revision: 7, projectBriefs: [approved] },
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" } };
}

async function installProjectHttpFixture(page: Page, png: { dataUrl: string; bytes: Buffer }) {
  let state = initialRecord();
  const original = structuredClone(state.aggregate);
  const sourceBrief = original.projectBriefs[0];
  if (!sourceBrief) throw new Error("승인된 원본 기획서가 없습니다.");
  const writes: Record<string, unknown>[] = [];
  const preparations: { filename: string; bytes: number; sha256: string }[] = [];
  const unexpectedProjectWrites: { path: string; method: string }[] = [];
  let projectReads = 0;
  const emptyLibrary: HydratePayload = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
  // API 경계에서만 인증·읽기·저장 응답을 제공한다. 인증 store와 정본 UI state를 주입하지 않는다.
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/session") return route.fulfill({ json: { authenticated: true, user: ACTOR } });
    if (path === "/api/me") return route.fulfill({ json: {
      ...emptyLibrary, profile: { ...ACTOR, avatar: null, bio: null, regionSettings: null },
    } });
    if (path === "/api/me/merge") return route.fulfill({ json: { ...emptyLibrary, collectionIdMap: {} } });
    if (path === "/api/health/capabilities") return route.fulfill({ json: {
      status: "available", incidentId: null, retryAfterSeconds: null, checkedAt: new Date().toISOString(),
      capabilities: {
        publicCatalog: "available", authSession: "available", communityRead: "available", communityWrite: "available",
        marketplaceRead: "available", studioLocalEditing: "available", studioProjectRead: "available",
        studioCloudSave: "available", realtimeCollaboration: "available", publishing: "available", serverAi: "available",
      },
    } });
    if (path === `/api/production/projects/${PROJECT_ID}` && request.method() === "GET") {
      projectReads += 1;
      return route.fulfill({ json: state });
    }
    if (path === `/api/production/projects/${PROJECT_ID}/cover/prepare` && request.method() === "POST") {
      const contentType = request.headers()["content-type"] ?? "";
      const boundary = /boundary=(?:"([^"]+)"|([^;]+))/u.exec(contentType);
      const boundaryText = boundary?.[1] ?? boundary?.[2];
      const body = request.postDataBuffer();
      if (!contentType.startsWith("multipart/form-data;") || !boundaryText || !body) {
        throw new Error("실제 표지 파일의 multipart 요청이 없습니다.");
      }
      const contentStart = body.indexOf(Buffer.from("\r\n\r\n"));
      const contentEnd = body.indexOf(Buffer.from(`\r\n--${boundaryText}--`), contentStart + 4);
      if (contentStart < 0 || contentEnd <= contentStart + 4) throw new Error("표지 파일 본문 경계가 없습니다.");
      const headers = body.subarray(0, contentStart).toString("utf8");
      expect(headers).toContain(`Content-Disposition: form-data; name="file"; filename="${FILE_NAME}"`);
      expect(headers).toContain("Content-Type: image/png");
      const uploaded = body.subarray(contentStart + 4, contentEnd);
      expect(uploaded.equals(png.bytes)).toBe(true);
      preparations.push({ filename: FILE_NAME, bytes: uploaded.byteLength, sha256: createHash("sha256").update(uploaded).digest("hex") });
      expect(writes).toHaveLength(0);
      expect(state.aggregate.coverImageUrl).toBeNull();
      // 파생본 API 자체는 별도 API 단위 검사가 담당한다. 이 fixture는 실제 업로드→미리보기→명시 저장 연결을 검증한다.
      return route.fulfill({ json: { coverImageUrl: png.dataUrl, width: 32, height: 48,
        byteSize: png.bytes.byteLength, mimeType: "image/png" } });
    }
    if (path === `/api/production/projects/${PROJECT_ID}/commands` && request.method() === "POST") {
      const body = record(request.postDataJSON());
      const command = record(body.command);
      expect(Object.keys(body).sort()).toEqual(["command", "expectedRevision", "mutationId"]);
      expect(body.expectedRevision).toBe(state.aggregate.revision);
      expect(text(body.mutationId)).toMatch(/^\S+$/u);
      if (command.type === "set-project-cover") {
        expect(writes).toHaveLength(0);
        expect(command).toEqual({ type: "set-project-cover", coverImageUrl: png.dataUrl });
        state = { ...state, aggregate: { ...state.aggregate, coverImageUrl: png.dataUrl,
          revision: state.aggregate.revision + 1, updatedAt: new Date().toISOString() } };
      } else if (command.type === "upsert-planning-record") {
        expect(writes).toHaveLength(1);
        const entry = record(command.record);
        const value = record(entry.value);
        expect(entry.kind).toBe("project-brief");
        const id = text(value.id);
        const createdAt = text(value.createdAt);
        expect(id).not.toBe(sourceBrief.id);
        expect(id).toMatch(/^brief-[0-9a-f-]{36}$/u);
        expect(Number.isFinite(Date.parse(createdAt))).toBe(true);
        const next: ProjectBrief = { ...sourceBrief, id, createdAt, revision: sourceBrief.revision + 1,
          status: "draft", genreKeys: GENRES, audience: AUDIENCE, approvedByAssignmentIds: [] };
        expect(command).toEqual({ type: "upsert-planning-record", record: { kind: "project-brief", value: next } });
        expect(validateProjectBrief(next)).toEqual([]);
        expect(validatePlanningRevision(null, next)).toEqual([]);
        state = { ...state, aggregate: { ...state.aggregate, projectBriefs: [...state.aggregate.projectBriefs, next],
          revision: state.aggregate.revision + 1, updatedAt: new Date().toISOString() } };
      } else {
        throw new Error("예상하지 않은 제작 저장 명령입니다: " + String(command.type));
      }
      writes.push(structuredClone(body));
      return route.fulfill({ json: state });
    }
    if (path.startsWith(`/api/production/projects/${PROJECT_ID}`) && request.method() !== "GET") {
      unexpectedProjectWrites.push({ path, method: request.method() });
    }
    return route.fulfill({ status: 404, json: { message: "이 브라우저 fixture 범위에 없는 API입니다." } });
  });
  return { original, sourceBrief, writes, preparations, unexpectedProjectWrites,
    current: () => state, projectReads: () => projectReads };
}

async function navigateToPlanning(page: Page): Promise<void> {
  const nav = page.getByRole("navigation", { name: "프로젝트 메뉴", exact: true });
  const selector = `a[href="/production/projects/${PROJECT_ID}/planning"]`;
  const link = nav.locator(selector);
  await expect(link).toHaveCount(1, { timeout: 10_000 });
  // 모바일 최상위 메뉴와 단계 그룹은 실제 summary를 차례로 연다.
  for (let depth = 0; depth < 3; depth += 1) {
    const collapsed = nav.locator("details:not([open])").filter({ has: page.locator(selector) });
    if (!await collapsed.count()) break;
    await clickVisible(collapsed.first().locator(":scope > summary"));
  }
  await clickVisible(link);
  await expect(page).toHaveURL(new RegExp(`/production/projects/${PROJECT_ID}/planning$`, "u"));
}

for (const width of [1440, 375]) {
  const mobile = width < 768;
  test.describe(`${width}px 프로젝트 표지·기획 저장`, () => {
    test.use({ viewport: { width, height: mobile ? 812 : 900 }, isMobile: mobile, hasTouch: mobile, actionTimeout: 10_000 });
    test("실제 파일 준비 후 수동 저장하고 승인된 개요를 보존하며 장르·독자를 새 초안에 저장한다", async ({ page }, info) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
      const png = await coverPng(page);
      const fixture = await installProjectHttpFixture(page, png);
      try {
        await page.goto(`/production/projects/${PROJECT_ID}/settings`, { waitUntil: "domcontentloaded" });
        const root = page.locator('[data-route-ready="production-project"]');
        await expect(root).toBeVisible({ timeout: 120_000 });
        const cover = root.locator("section").filter({ has: page.getByRole("heading", { name: "프로젝트 표지", exact: true }) });
        await expect(cover).toBeVisible({ timeout: 10_000 });
        const headerCover = root.locator("header.creator-workflow-topbar img");
        await expect(headerCover).toHaveCount(0);
        await expect(cover.getByRole("button", { name: "표지 저장", exact: true })).toBeDisabled();
        const fileInput = cover.getByLabel("표지 이미지 파일", { exact: true });
        await expect(fileInput).toBeEnabled();
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), clickVisible(fileInput)]);
        await chooser.setFiles({ name: FILE_NAME, mimeType: "image/png", buffer: png.bytes });
        const preview = cover.getByRole("img", { name: "저장 전 표지 미리보기", exact: true });
        await expect(preview).toHaveAttribute("src", png.dataUrl, { timeout: 30_000 });
        await assertCoverPixels(preview);
        await expect(cover.getByRole("status").filter({ hasText: FILE_NAME }))
          .toHaveText(`${FILE_NAME} · 32×48px 미리보기예요. 표지 저장을 눌러 적용하세요.`);
        expect(fixture.preparations).toHaveLength(1);
        expect(fixture.writes).toHaveLength(0);
        expect(fixture.current().aggregate).toEqual(fixture.original);
        await expect(headerCover).toHaveCount(0);
        await assertButtonTouchTarget(cover.getByRole("button", { name: "표지 저장", exact: true }), info, "cover-save");
        await inspectNewUi(page, info, cover, "production-cover-preview", preview);
        await clickVisible(cover.getByRole("button", { name: "표지 저장", exact: true }));
        await expect.poll(() => fixture.writes.length, { timeout: 10_000 }).toBe(1);
        await expect(root.getByRole("status").filter({ hasText: "프로젝트 표지를 저장했어요." })).toBeVisible();
        await expect(headerCover).toHaveAttribute("src", png.dataUrl);
        await assertCoverPixels(headerCover);
        await expect(preview).toHaveCount(0);
        const saved = fixture.current().aggregate;
        expect(saved.revision).toBe(fixture.original.revision + 1);
        expect({ ...saved, coverImageUrl: fixture.original.coverImageUrl,
          revision: fixture.original.revision, updatedAt: fixture.original.updatedAt }).toEqual(fixture.original);
        const readsBeforeReload = fixture.projectReads();
        await page.reload({ waitUntil: "domcontentloaded" });
        await expect(root).toBeVisible({ timeout: 60_000 });
        await expect.poll(fixture.projectReads, { timeout: 10_000 }).toBeGreaterThan(readsBeforeReload);
        await expect(headerCover).toHaveAttribute("src", png.dataUrl);
        await expect(cover.getByText("저장된 표지 이미지", { exact: true })).toBeVisible();
        await navigateToPlanning(page);
        const brief = root.locator("section").filter({ has: page.getByRole("heading", { name: "작품 개요", exact: true }) });
        await expect(brief).toBeVisible({ timeout: 30_000 });
        await expect(headerCover).toHaveAttribute("src", png.dataUrl);
        await assertButtonTouchTarget(brief.getByRole("button", { name: "장르·독자 편집", exact: true }), info, "brief-edit");
        await clickVisible(brief.getByRole("button", { name: "장르·독자 편집", exact: true }));
        await brief.getByRole("textbox", { name: "장르", exact: true }).fill("아직 저장하지 않은 장르");
        await assertButtonTouchTarget(brief.getByRole("button", { name: "취소", exact: true }), info, "brief-cancel");
        await clickVisible(brief.getByRole("button", { name: "취소", exact: true }));
        await expect(brief.getByRole("textbox", { name: "장르", exact: true })).toHaveCount(0);
        expect(fixture.writes).toHaveLength(1);
        expect(fixture.current().aggregate.projectBriefs).toEqual([fixture.sourceBrief]);
        await clickVisible(brief.getByRole("button", { name: "장르·독자 편집", exact: true }));
        await brief.getByRole("textbox", { name: "장르", exact: true }).fill(" 판타지\n미스터리\n판타지\n");
        await brief.getByRole("textbox", { name: "대상 독자", exact: true }).fill("성인 독자\n\n장편 판타지 독자\n");
        expect(fixture.writes).toHaveLength(1);
        await assertButtonTouchTarget(brief.getByRole("button", { name: "장르·독자 저장", exact: true }), info, "brief-save");
        const editor = brief.locator("div[aria-busy]").filter({ has: page.getByRole("textbox", { name: "장르", exact: true }) });
        await inspectNewUi(page, info, editor, "production-planning-edit");
        await clickVisible(brief.getByRole("button", { name: "장르·독자 저장", exact: true }));
        await expect.poll(() => fixture.writes.length, { timeout: 10_000 }).toBe(2);
        await expect(root.getByRole("status").filter({ hasText: "장르와 대상 독자를 새 기획 초안에 저장했어요." })).toBeVisible();
        await expect(brief).toContainText([...AUDIENCE, ...GENRES].join(" · "));
        await expect(brief).toContainText("4번째 버전");
        const after = fixture.current().aggregate;
        expect(after.revision).toBe(fixture.original.revision + 2);
        expect(after.projectBriefs).toHaveLength(2);
        expect(after.projectBriefs.find(entry => entry.id === fixture.sourceBrief.id)).toEqual(fixture.sourceBrief);
        expect(after.projectBriefs.find(entry => entry.id !== fixture.sourceBrief.id)).toMatchObject({
          status: "draft", revision: 4, genreKeys: GENRES, audience: AUDIENCE, approvedByAssignmentIds: [],
          title: fixture.sourceBrief.title, logline: fixture.sourceBrief.logline, synopsis: fixture.sourceBrief.synopsis,
        });
        const readsBeforePlanningReload = fixture.projectReads();
        await page.reload({ waitUntil: "domcontentloaded" });
        await expect(brief).toBeVisible({ timeout: 60_000 });
        await expect.poll(fixture.projectReads, { timeout: 10_000 }).toBeGreaterThan(readsBeforePlanningReload);
        await expect(brief).toContainText([...AUDIENCE, ...GENRES].join(" · "));
        await expect(headerCover).toHaveAttribute("src", png.dataUrl);
        await brief.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`production-cover-planning-${width}.png`) });
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
        expect(fixture.unexpectedProjectWrites).toEqual([]);
        expect(errors).toEqual([]);
      } finally {
        await info.attach("production-cover-planning-http-evidence", { contentType: "application/json", body: JSON.stringify({
          projectId: PROJECT_ID, originalRevision: fixture.original.revision, finalRevision: fixture.current().aggregate.revision,
          sourcePngSha256: createHash("sha256").update(png.bytes).digest("hex"), preparations: fixture.preparations,
          writes: fixture.writes, projectReads: fixture.projectReads(), originalBrief: fixture.sourceBrief,
          savedBriefs: fixture.current().aggregate.projectBriefs,
          unexpectedProjectWrites: fixture.unexpectedProjectWrites, errors, consoleErrors,
          boundary: "실제 브라우저 UI와 HTTP 계약 fixture; 표지 서버 변환·DB 인가는 별도 API 검증",
        }) });
      }
    });
  });
}
