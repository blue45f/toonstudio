/** axe 원본 결과는 유지하고, 불투명 본문 뒤 SVG만 다른 좁은 미판정을 독립적으로 증명한다. */
interface ProofRect { x: number; y: number; width: number; height: number }
interface ProofColor { css: string; rgba: number[]; alpha: number; colorSpace: string }
interface ProofNode {
  id: number; parent: number | null; tag: string; svg: number | null; rect: ProofRect;
  background: ProofColor; effects: Record<string, string>; generated: boolean;
}
interface ProofLine { rect: ProofRect; stack: number[]; samples: { x: number; y: number; stack: number[] }[] }
export interface OpaqueTextContrastEvidence {
  selector: string; matches: number; target: number | null; leafText: boolean; ancestors: number[];
  nodes: ProofNode[]; lines: ProofLine[]; viewport: { width: number; height: number };
  foreground: ProofColor | null; textFill: ProofColor | null; error?: string;
}
export interface OpaqueTextContrastAssessment {
  passed: boolean; reason: string; ratio?: number; minimumRatio?: number; surface?: number;
  lineCount?: number; identicalPrefix?: number[]; decorativeDifference?: number[];
  foreground?: ProofColor; background?: ProofColor;
}

/** page.evaluate에 직접 전달한다. DOM/CSS와 axe 판정 함수를 변경하지 않는다. */
export function collectOpaqueTextContrastEvidence(selectors: string[]): OpaqueTextContrastEvidence[] {
  const failed = (selector: string, error: string): OpaqueTextContrastEvidence => ({
    selector, error, matches: 0, target: null, leafText: false, ancestors: [], nodes: [], lines: [],
    viewport: { width: innerWidth, height: innerHeight }, foreground: null, textFill: null,
  });
  const axe = (window as unknown as { axe?: {
    _tree?: unknown; setup: (node: Element) => unknown; teardown: () => void;
    commons: { dom: { getTextElementStack: (node: Element) => Element[][] } };
  } }).axe;
  if (!axe || axe._tree) return selectors.map((selector) => failed(selector, "독립적인 axe 수집 상태가 아닙니다."));
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  if (!context) {
    return selectors.map((selector) => failed(selector, "sRGB 색상 정규화를 사용할 수 없습니다."));
  }
  const color = (css: string): ProofColor => {
    if (!/^(?:rgba?|oklch)\([^()]+\)$/u.test(css) || /\b(?:none|nan|infinity)\b/iu.test(css) || !CSS.supports("color", css)) {
      throw new Error("지원하지 않는 실제 CSS 색상입니다: " + css);
    }
    const components = css.slice(css.indexOf("(") + 1, -1);
    const alphaText = components.includes("/") ? components.split("/").at(-1)!
      : components.split(",").length === 4 ? components.split(",")[3]! : "1";
    const alpha = Number(alphaText.trim().replace(/%$/u, "")) / (alphaText.trim().endsWith("%") ? 100 : 1);
    if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) throw new Error("CSS alpha를 해석하지 못했습니다.");
    context.fillStyle = "#010203"; context.fillStyle = css; const first = context.fillStyle;
    context.fillStyle = "#040506"; context.fillStyle = css;
    if (first !== context.fillStyle) throw new Error("Canvas가 실제 CSS 색상을 해석하지 못했습니다.");
    context.clearRect(0, 0, 1, 1); context.fillRect(0, 0, 1, 1);
    const pixels = context.getImageData(0, 0, 1, 1);
    if (pixels.colorSpace !== "srgb") throw new Error("Canvas 측정값의 색 공간이 sRGB가 아닙니다.");
    return { css, rgba: Array.from(pixels.data), alpha, colorSpace: pixels.colorSpace };
  };
  const rect = (value: DOMRect): ProofRect => ({ x: value.x, y: value.y, width: value.width, height: value.height });
  let setup = false;
  try {
    axe.setup(document.documentElement); setup = true;
    return selectors.map((selector) => {
      try {
        const matches = document.querySelectorAll(selector);
        if (matches.length !== 1) return { ...failed(selector, "대상이 정확히 한 개가 아닙니다."), matches: matches.length };
        const target = matches[0]!;
        const ids = new Map<Element, number>(); const nodes = new Map<number, ProofNode>();
        const identity = (node: Element): number => { if (!ids.has(node)) ids.set(node, ids.size + 1); return ids.get(node)!; };
        const remember = (node: Element): number => {
          const id = identity(node);
          if (nodes.has(id)) return id;
          const style = getComputedStyle(node);
          const properties = ["opacity", "filter", "backdrop-filter", "mix-blend-mode", "background-blend-mode",
            "background-image", "text-shadow", "mask-image", "clip-path", "clip", "visibility", "display", "zoom",
            "transform", "translate", "rotate", "scale", "border-image-source", "background-clip", "-webkit-text-stroke-width",
            "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
            "border-top-width", "border-right-width", "border-bottom-width", "border-left-width"];
          const generated = ["::before", "::after"].some((pseudo) => {
            const computed = getComputedStyle(node, pseudo);
            return computed.display !== "none" && !["none", "normal"].includes(computed.content);
          });
          const svg = node.closest("svg");
          nodes.set(id, { id, parent: node.parentElement ? identity(node.parentElement) : null, tag: node.tagName.toLowerCase(),
            svg: svg ? identity(svg) : null, rect: rect(node.getBoundingClientRect()), generated,
            background: color(style.backgroundColor), effects: Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)])) });
          return id;
        };
        const ancestors: number[] = [];
        for (let node: Element | null = target; node; node = node.parentElement) ancestors.push(remember(node));
        const range = document.createRange(); range.selectNodeContents(target);
        const textRects = [...range.getClientRects()].filter((value) => value.width > 0 && value.height > 0);
        const stacks = axe.commons.dom.getTextElementStack(target);
        const lines = textRects.map((value, index): ProofLine => ({ rect: rect(value), stack: (stacks[index] ?? []).map(remember),
          samples: [0.25, 0.5, 0.75].flatMap((fy) => [0.1, 0.5, 0.9].map((fx) => {
            const x = value.x + value.width * fx; const y = value.y + value.height * fy;
            return { x, y, stack: document.elementsFromPoint(x, y).map(remember) };
          })),
        }));
        const style = getComputedStyle(target);
        return { selector, matches: 1, target: remember(target), ancestors, nodes: [...nodes.values()], lines,
          leafText: target.tagName === "P" && target.childNodes.length > 0 && [...target.childNodes].every((node) => node.nodeType === Node.TEXT_NODE)
            && Boolean(target.textContent?.trim()) && stacks.length === textRects.length,
          viewport: { width: innerWidth, height: innerHeight }, foreground: color(style.color),
          textFill: color(style.getPropertyValue("-webkit-text-fill-color")) };
      } catch (error) { return failed(selector, error instanceof Error ? error.message : String(error)); }
    });
  } finally { if (setup) axe.teardown(); }
}

/** DOM 수집 증거만 읽는다. 누락·합성 효과·실제 가림·다른 유형의 axe 미판정은 승인하지 않는다. */
export function assessOpaqueTextContrastEvidence(input: unknown): OpaqueTextContrastAssessment {
  const fail = (reason: string): OpaqueTextContrastAssessment => ({ passed: false, reason });
  const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
  const validRect = (value: unknown): value is ProofRect => object(value)
    && [value.x, value.y, value.width, value.height].every((item) => typeof item === "number" && Number.isFinite(item))
    && Number(value.width) >= 0 && Number(value.height) >= 0;
  const validColor = (value: unknown): value is ProofColor => object(value) && typeof value.css === "string" && value.css.length > 0
    && value.colorSpace === "srgb" && typeof value.alpha === "number" && Number.isFinite(value.alpha) && value.alpha >= 0 && value.alpha <= 1
    && Array.isArray(value.rgba) && value.rgba.length === 4 && value.rgba.every((item) => Number.isInteger(item) && item >= 0 && item <= 255)
    && value.rgba[3] === Math.round(value.alpha * 255);
  const same = (left: readonly number[], right: readonly number[]) => left.length === right.length && left.every((id, index) => id === right[index]);
  if (!object(input)) return fail("증거가 없습니다.");
  const evidence = input as unknown as OpaqueTextContrastEvidence;
  if (evidence.error || evidence.matches !== 1 || evidence.leafText !== true || typeof evidence.selector !== "string"
    || !Array.isArray(evidence.nodes) || !Array.isArray(evidence.ancestors) || !Array.isArray(evidence.lines)
    || evidence.lines.length < 2 || !validColor(evidence.foreground) || !validColor(evidence.textFill)
    || !object(evidence.viewport) || !Number.isFinite(evidence.viewport.width) || !Number.isFinite(evidence.viewport.height)
    || evidence.viewport.width <= 0 || evidence.viewport.height <= 0) return fail("필수 수집 증거가 없거나 지원하지 않는 텍스트입니다.");
  const nodes = new Map<number, ProofNode>();
  for (const node of evidence.nodes) {
    if (!object(node) || !Number.isInteger(node.id) || node.id < 1 || nodes.has(node.id) || typeof node.tag !== "string"
      || !(node.parent === null || Number.isInteger(node.parent)) || !(node.svg === null || Number.isInteger(node.svg))
      || !validRect(node.rect) || !validColor(node.background) || !object(node.effects) || typeof node.generated !== "boolean") {
      return fail("DOM 노드 증거가 손상됐습니다.");
    }
    nodes.set(node.id, node);
  }
  const ancestry = evidence.ancestors.map((id) => nodes.get(id));
  if (ancestry.length < 2 || ancestry.some((node) => !node) || new Set(evidence.ancestors).size !== ancestry.length
    || ancestry[0]?.id !== evidence.target || ancestry[0]?.tag !== "p" || ancestry.at(-1)?.tag !== "html"
    || ancestry.some((node, index) => node?.parent !== (ancestry[index + 1]?.id ?? null))) return fail("원본 조상 경계가 불완전합니다.");
  const ancestors = ancestry as ProofNode[];
  const noEffects = ["filter", "backdrop-filter", "background-image", "text-shadow", "mask-image", "clip-path", "transform", "translate", "rotate", "scale", "border-image-source"];
  for (const node of ancestors) {
    const css = node.effects;
    if (node.generated || css.opacity !== "1" || css.visibility !== "visible" || !css.display || css.display === "none"
      || css.zoom !== "1" || css.clip !== "auto" || css["mix-blend-mode"] !== "normal" || css["background-blend-mode"] !== "normal"
      || css["background-clip"] !== "border-box" || css["-webkit-text-stroke-width"] !== "0px"
      || noEffects.some((property) => css[property] !== "none")) return fail("합성·이미지·생성 콘텐츠 효과가 있어 단색을 증명할 수 없습니다.");
  }
  const surfaceIndex = ancestors.findIndex((node) => node.background.alpha === 1);
  if (surfaceIndex < 1 || ancestors.slice(0, surfaceIndex).some((node) => node.background.alpha !== 0)) return fail("불투명 단색 조상이 없습니다.");
  const surface = ancestors[surfaceIndex]!;
  const squareProperties = ["border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width"];
  if (squareProperties.some((property) => surface.effects[property] !== "0px")) return fail("배경 경계가 단순한 사각형이 아닙니다.");
  if (evidence.foreground.alpha !== 1 || evidence.textFill.alpha !== 1 || !same(evidence.foreground.rgba, evidence.textFill.rgba)) {
    return fail("불투명한 실제 글자색을 증명할 수 없습니다.");
  }
  const prefixes: number[][] = []; const tails: number[][] = [];
  for (const line of evidence.lines) {
    if (!object(line) || !validRect(line.rect) || line.rect.width <= 0 || line.rect.height <= 0 || !Array.isArray(line.stack)
      || !line.stack.every((id) => nodes.has(id)) || new Set(line.stack).size !== line.stack.length
      || !Array.isArray(line.samples) || line.samples.length !== 9) return fail("텍스트 행·스택·가림 증거가 불완전합니다.");
    const box = line.rect; const boundary = surface.rect;
    if (box.x < Math.max(0, boundary.x) || box.y < Math.max(0, boundary.y)
      || box.x + box.width > Math.min(evidence.viewport.width, boundary.x + boundary.width)
      || box.y + box.height > Math.min(evidence.viewport.height, boundary.y + boundary.height)) return fail("텍스트가 불투명 배경·뷰포트 안에 완전히 포함되지 않습니다.");
    for (let index = 0; index < 9; index += 1) {
      const sample = line.samples[index]; const x = box.x + box.width * [0.1, 0.5, 0.9][index % 3]!;
      const y = box.y + box.height * [0.25, 0.5, 0.75][Math.floor(index / 3)]!;
      if (!sample || !Number.isFinite(sample.x) || !Number.isFinite(sample.y) || Math.abs(sample.x - x) > 0.001 || Math.abs(sample.y - y) > 0.001
        || !Array.isArray(sample.stack) || sample.stack[0] !== evidence.target || !sample.stack.every((id) => nodes.has(id))) return fail("실제 브라우저에서 글자가 가려졌거나 가림 증거가 부족합니다.");
    }
    const end = line.stack.indexOf(surface.id); const prefix = line.stack.slice(0, end + 1);
    if (end < 1 || prefix[0] !== evidence.target || prefix.some((id) => !evidence.ancestors.includes(id))) return fail("불투명 배경 앞의 스택이 원본 텍스트 조상과 다릅니다.");
    prefixes.push(prefix); tails.push(line.stack.slice(end + 1));
  }
  if (prefixes.some((prefix) => !same(prefix, prefixes[0]!))) return fail("텍스트에서 불투명 배경까지 행별 스택이 다릅니다.");
  const nonSvg = (tail: number[]) => tail.filter((id) => nodes.get(id)?.svg === null);
  if (tails.some((tail) => !same(nonSvg(tail), nonSvg(tails[0]!)))) return fail("불투명 배경 뒤 차이가 SVG 장식에만 한정되지 않습니다.");
  const difference = [...new Set(tails.flat())].filter((id) => tails.some((tail) => !tail.includes(id)));
  if (!difference.length || difference.some((id) => {
    const svg = nodes.get(id)?.svg; return svg == null || nodes.get(svg)?.tag !== "svg" || evidence.ancestors.includes(id);
  })) return fail("불투명 배경 뒤 SVG 차이를 확인하지 못했습니다.");
  const luminance = (rgba: number[]) => rgba.slice(0, 3).reduce((sum, channel, index) => {
    const value = channel / 255; return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]!;
  }, 0);
  const foreground = luminance(evidence.foreground.rgba); const background = luminance(surface.background.rgba);
  const ratio = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  if (!Number.isFinite(ratio) || ratio < 4.5) return fail("실제 sRGB 글자·배경 대비가 4.5:1 미만입니다.");
  return { passed: true, reason: "동일한 불투명 단색 배경 뒤 SVG 차이만 있으며 실제 글자 대비를 독립적으로 확인했습니다.",
    ratio, minimumRatio: 4.5, surface: surface.id, lineCount: evidence.lines.length, identicalPrefix: prefixes[0],
    decorativeDifference: difference, foreground: evidence.foreground, background: surface.background };
}
