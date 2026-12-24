/** axe 원본 결과는 유지하고, 불투명 본문 뒤 소유권이 확인된 장식만 다른 좁은 미판정을 독립적으로 증명한다. */
interface ProofRect { x: number; y: number; width: number; height: number }
interface ProofColor { css: string; rgba: number[]; alpha: number; colorSpace: string }
interface ProofNode {
  id: number; parent: number | null; tag: string; svg: number | null; rect: ProofRect;
  background: ProofColor; effects: Record<string, string>; generated: boolean;
  children: number[]; classes: string[]; ariaHidden: string | null; role: string | null;
  href: string | null; tabIndex: number | null; editable: string | null; directText: string; pseudoContent: string[];
}
interface ProofLine { rect: ProofRect; stack: number[]; samples: { x: number; y: number; stack: number[] }[] }
export interface OpaqueTextContrastEvidence {
  selector: string; matches: number; target: number | null; leafText: boolean; ancestors: number[];
  nodes: ProofNode[]; lines: ProofLine[]; viewport: { width: number; height: number };
  foreground: ProofColor | null; textFill: ProofColor | null; error?: string; select?: ProofSelect;
}
/** 단일 선택 상자의 실제 계산값. 화살표가 글자 칸을 건드리지 않는지는 판정 함수가 다시 계산한다. */
interface ProofSelect { multiple: boolean; size: number; selected: number; above: string[]; textWidth: number; css: Record<string, string> }
export interface SelectArrowContrastAssessment {
  passed: boolean; reason: string; ratio?: number; minimumRatio?: number;
  arrow?: ProofRect; textArea?: { left: number; right: number; textWidth: number };
  foreground?: ProofColor; background?: ProofColor;
}
export interface OpaqueTextContrastAssessment {
  passed: boolean; reason: string; ratio?: number; minimumRatio?: number; surface?: number;
  lineCount?: number; identicalPrefix?: number[]; decorativeDifference?: number[];
  decorativeOwner?: number; decorativeRoots?: number[];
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
    commons: { dom: { getTextElementStack: (node: Element) => Element[][]; visuallySort: (left: unknown, right: unknown) => number } };
    utils: { getNodeFromTree: (node: Element) => unknown };
  } }).axe;
  if (!axe || axe._tree) return selectors.map((selector) => failed(selector, "독립적인 axe 수집 상태가 아닙니다."));
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  if (!context) {
    return selectors.map((selector) => failed(selector, "sRGB 색상 정규화를 사용할 수 없습니다."));
  }
  // 글자 칸 어디든 덮는 요소를 모은다. 클릭을 통과시키는 장식은 elementsFromPoint에 없으므로 axe의 쌓임 순서로도 확인한다.
  const coversOf = (target: Element, style: CSSStyleDeclaration): string[] => {
    const box = target.getBoundingClientRect(); const size = (name: string) => Number.parseFloat(style.getPropertyValue(name));
    const left = box.left + size("border-left-width") + size("padding-left"); const right = box.right - size("border-right-width") - size("padding-right");
    const top = box.top + size("border-top-width"); const bottom = box.bottom - size("border-bottom-width");
    const name = (node: Element | undefined) => node ? node.tagName.toLowerCase() + (node.id ? "#" + node.id : "") : "화면 밖";
    const hit = [0.02, 0.25, 0.5, 0.75, 0.98].flatMap((fx) => [0.1, 0.5, 0.9].map((fy) => (
      document.elementsFromPoint(left + (right - left) * fx, top + (bottom - top) * fy)[0]))).filter((node) => node !== target).map(name);
    const own = axe.utils.getNodeFromTree(target);
    const painted = [...document.body.querySelectorAll("*")].filter((node) => {
      if (node.contains(target) || target.contains(node) || getComputedStyle(node).visibility !== "visible") return false;
      const other = axe.utils.getNodeFromTree(node);
      return [...node.getClientRects()].some((rect) => rect.left < right - 0.5 && rect.right > left + 0.5 && rect.top < bottom - 0.5
        && rect.bottom > top + 0.5) && (!other || !own || axe.commons.dom.visuallySort(other, own) < 0);
    }).map(name);
    return [...new Set([...hit, ...painted])];
  };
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
        const observed = new Set<Element>();
        const identity = (node: Element): number => { if (!ids.has(node)) ids.set(node, ids.size + 1); return ids.get(node)!; };
        const remember = (node: Element): number => {
          observed.add(node);
          const id = identity(node);
          if (nodes.has(id)) return id;
          const style = getComputedStyle(node);
          const properties = ["opacity", "filter", "backdrop-filter", "mix-blend-mode", "background-blend-mode",
            "background-image", "text-shadow", "mask-image", "clip-path", "clip", "visibility", "display", "zoom",
            "transform", "translate", "rotate", "scale", "border-image-source", "background-clip", "-webkit-text-stroke-width", "pointer-events",
            "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
            "border-top-width", "border-right-width", "border-bottom-width", "border-left-width"];
          const pseudoContent = ["::before", "::after"].map((pseudo) => {
            const computed = getComputedStyle(node, pseudo);
            return computed.display === "none" ? "none" : computed.content;
          });
          const generated = pseudoContent.some((content) => !["none", "normal"].includes(content));
          const svg = node.closest("svg");
          nodes.set(id, { id, parent: node.parentElement ? identity(node.parentElement) : null, tag: node.tagName.toLowerCase(),
            svg: svg ? identity(svg) : null, rect: rect(node.getBoundingClientRect()), generated,
            background: color(style.backgroundColor), effects: Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)])),
            children: [...node.children].map(identity), classes: [...node.classList], ariaHidden: node.getAttribute("aria-hidden"),
            role: node.getAttribute("role"), href: node.getAttribute("href") ?? node.getAttributeNS("http://www.w3.org/1999/xlink", "href"),
            tabIndex: node instanceof HTMLElement || node instanceof SVGElement ? node.tabIndex : null,
            editable: node.closest("[contenteditable]")?.getAttribute("contenteditable") ?? null,
            directText: [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent ?? "").join(""), pseudoContent });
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
        // 장식이라는 별도 ID 주장을 만들지 않는다. 실제 클래스와 양방향 부모·자식 관계를 보존한다.
        // art root의 하위 트리 전체를 수집해야 비가시 링크·텍스트·pointer-events 재정의도 거절할 수 있다.
        const artRoots = new Set([...observed].map((node) => node.closest(".site-theme-art")).filter((node): node is Element => node !== null));
        const rememberTree = (node: Element): void => { remember(node); for (const child of node.children) rememberTree(child); };
        for (const root of artRoots) {
          rememberTree(root);
          for (let owner = root.parentElement; owner; owner = owner.parentElement) remember(owner);
        }
        const style = getComputedStyle(target);
        let select: ProofSelect | undefined;
        if (target instanceof HTMLSelectElement) {
          context.font = "1px monospace"; const fallback = context.font;
          // font-feature-settings가 있으면 style.font가 빈 문자열이라 낱개 값으로 조립한다. 캔버스가 못 옮기는 글꼴 설정은 거절한다.
          context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          context.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
          if (context.font === fallback || style.fontVariant !== "normal" || style.fontVariationSettings !== "normal"
            || style.getPropertyValue("font-stretch") !== "100%") throw new Error("선택 상자의 실제 글꼴로 글자 폭을 재지 못했습니다.");
          const names = ["appearance", "direction", "writing-mode", "text-align", "text-indent", "text-transform", "word-spacing", "line-height",
            "padding-left", "padding-right", "background-repeat", "background-attachment", "background-origin", "background-size",
            "background-position", "box-shadow"];
          select = { multiple: target.multiple, size: target.size, selected: target.selectedOptions.length,
            above: coversOf(target, style),
            textWidth: context.measureText(target.selectedOptions[0]?.label ?? "").width,
            css: Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)])) };
        }
        return { selector, ...(select ? { select } : {}), matches: 1, target: remember(target), ancestors, nodes: [...nodes.values()], lines,
          leafText: target.tagName === "P" && target.childNodes.length > 0 && [...target.childNodes].every((node) => node.nodeType === Node.TEXT_NODE)
            && Boolean(target.textContent?.trim()) && stacks.length === textRects.length,
          viewport: { width: innerWidth, height: innerHeight }, foreground: color(style.color),
          textFill: color(style.getPropertyValue("-webkit-text-fill-color")) };
      } catch (error) { return failed(selector, error instanceof Error ? error.message : String(error)); }
    });
  } finally { if (setup) axe.teardown(); }
}

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const validRect = (value: unknown): value is ProofRect => object(value)
  && [value.x, value.y, value.width, value.height].every((item) => typeof item === "number" && Number.isFinite(item))
  && Number(value.width) >= 0 && Number(value.height) >= 0;
const validColor = (value: unknown): value is ProofColor => object(value) && typeof value.css === "string" && value.css.length > 0
  && value.colorSpace === "srgb" && typeof value.alpha === "number" && Number.isFinite(value.alpha) && value.alpha >= 0 && value.alpha <= 1
  && Array.isArray(value.rgba) && value.rgba.length === 4 && value.rgba.every((item) => Number.isInteger(item) && item >= 0 && item <= 255)
  && value.rgba[3] === Math.round(value.alpha * 255);
const same = (left: readonly number[], right: readonly number[]) => left.length === right.length && left.every((id, index) => id === right[index]);

/** 노드 증거를 검사해 id별로 돌려준다. 손상됐으면 거절 사유를 돌려준다. */
function verifiedNodes(input: readonly ProofNode[]): Map<number, ProofNode> | string {
  const nodes = new Map<number, ProofNode>();
  const optionalString = (value: unknown) => value === null || typeof value === "string";
  const nodeIds = (value: unknown): value is number[] => Array.isArray(value)
    && value.every((id) => Number.isInteger(id) && id > 0) && new Set(value).size === value.length;
  for (const node of input) {
    if (!object(node) || !Number.isInteger(node.id) || node.id < 1 || nodes.has(node.id) || typeof node.tag !== "string"
      || !(node.parent === null || Number.isInteger(node.parent)) || !(node.svg === null || Number.isInteger(node.svg))
      || !validRect(node.rect) || !validColor(node.background) || !object(node.effects) || typeof node.generated !== "boolean"
      || !nodeIds(node.children) || !Array.isArray(node.classes) || new Set(node.classes).size !== node.classes.length
      || !node.classes.every((name) => typeof name === "string" && name.length > 0 && !/\s/u.test(name))
      || !optionalString(node.ariaHidden) || !optionalString(node.role) || !optionalString(node.href) || !optionalString(node.editable)
      || !(node.tabIndex === null || Number.isInteger(node.tabIndex)) || typeof node.directText !== "string"
      || !Array.isArray(node.pseudoContent) || node.pseudoContent.length !== 2 || !node.pseudoContent.every((content) => typeof content === "string")) {
      return "DOM 노드 증거가 손상됐습니다.";
    }
    nodes.set(node.id, node);
  }
  for (const node of nodes.values()) {
    if (node.children.some((id) => nodes.has(id) && nodes.get(id)!.parent !== node.id)
      || (node.parent !== null && nodes.has(node.parent) && !nodes.get(node.parent)!.children.includes(node.id))) {
      return "실제 부모·자식 소유권 증거가 서로 다릅니다.";
    }
  }
  return nodes;
}

/** 대상에서 html까지 끊기지 않은 실제 조상만 돌려준다. */
function verifiedAncestors(evidence: OpaqueTextContrastEvidence, nodes: ReadonlyMap<number, ProofNode>, tag: string): ProofNode[] | null {
  const ancestry = evidence.ancestors.map((id) => nodes.get(id));
  if (ancestry.length < 2 || ancestry.some((node) => !node) || new Set(evidence.ancestors).size !== ancestry.length
    || ancestry[0]?.id !== evidence.target || ancestry[0]?.tag !== tag || ancestry.at(-1)?.tag !== "html"
    || ancestry.some((node, index) => node?.parent !== (ancestry[index + 1]?.id ?? null))) return null;
  return ancestry as ProofNode[];
}

function contrastRatio(first: readonly number[], second: readonly number[]): number {
  const luminance = (rgba: readonly number[]) => rgba.slice(0, 3).reduce((sum, channel, index) => {
    const value = channel / 255; return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]!;
  }, 0);
  const left = luminance(first); const right = luminance(second);
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

/** DOM 수집 증거만 읽는다. 누락·합성 효과·실제 가림·다른 유형의 axe 미판정은 승인하지 않는다. */
export function assessOpaqueTextContrastEvidence(input: unknown): OpaqueTextContrastAssessment {
  const fail = (reason: string): OpaqueTextContrastAssessment => ({ passed: false, reason });
  if (!object(input)) return fail("증거가 없습니다.");
  const evidence = input as unknown as OpaqueTextContrastEvidence;
  if (evidence.error || evidence.matches !== 1 || evidence.leafText !== true || typeof evidence.selector !== "string"
    || !Array.isArray(evidence.nodes) || !Array.isArray(evidence.ancestors) || !Array.isArray(evidence.lines)
    || evidence.lines.length < 2 || !validColor(evidence.foreground) || !validColor(evidence.textFill)
    || !object(evidence.viewport) || !Number.isFinite(evidence.viewport.width) || !Number.isFinite(evidence.viewport.height)
    || evidence.viewport.width <= 0 || evidence.viewport.height <= 0) return fail("필수 수집 증거가 없거나 지원하지 않는 텍스트입니다.");
  const nodes = verifiedNodes(evidence.nodes);
  if (typeof nodes === "string") return fail(nodes);
  const ancestors = verifiedAncestors(evidence, nodes, "p");
  if (!ancestors) return fail("원본 조상 경계가 불완전합니다.");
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
  const difference = [...new Set(tails.flat())].filter((id) => tails.some((tail) => !tail.includes(id)));
  if (!difference.length) return fail("불투명 배경 뒤 장식 차이를 확인하지 못했습니다.");
  const stableTail = (tail: number[]) => tail.filter((id) => !difference.includes(id));
  if (tails.some((tail) => !same(stableTail(tail), stableTail(tails[0]!)))) return fail("불투명 배경 뒤 공통 스택 순서가 다릅니다.");
  const nonInteractive = (node: ProofNode) => node.effects["pointer-events"] === "none" && node.tabIndex !== null && node.tabIndex < 0
    && node.href === null && (node.editable === null || node.editable === "false")
    && (node.role === null || node.role === "none" || node.role === "presentation") && node.directText.trim() === ""
    && node.pseudoContent.every((content) => ["none", "normal", '""', "''"].includes(content));
  const roots = new Set<number>(); const owners = new Set<number>();
  for (const id of difference) {
    let root = nodes.get(id)!; const chain = new Set<number>();
    while (!root.classes.includes("site-theme-art")) {
      if (chain.has(root.id) || evidence.ancestors.includes(root.id) || root.parent === null || !nodes.has(root.parent)) {
        return fail("장식 루트까지의 실제 부모 체인이 불완전합니다.");
      }
      chain.add(root.id); root = nodes.get(root.parent)!;
    }
    const owner = root.parent === null ? undefined : nodes.get(root.parent);
    if (!["span", "svg"].includes(root.tag) || evidence.ancestors.includes(root.id)
      || !owner || owner.tag !== "div" || !owner.classes.includes("site-experience-ambient") || owner.ariaHidden !== "true"
      || evidence.ancestors.includes(owner.id) || !nonInteractive(owner)
      || owner.parent === null || evidence.ancestors.indexOf(owner.parent) <= surfaceIndex
      || tails.some((tail) => !tail.includes(owner.id) || (tail.includes(id) && tail.indexOf(id) >= tail.indexOf(owner.id)))) {
      return fail("같은 숨김 장식 컨테이너의 실제 소유권·배치 증거가 없습니다.");
    }
    const allowedTags = root.tag === "svg" ? ["svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect"] : ["span", "i"];
    const pending = [root.id]; const seen = new Set<number>();
    while (pending.length) {
      const childId = pending.pop()!; const child = nodes.get(childId);
      if (!child || seen.has(childId) || evidence.ancestors.includes(childId) || !allowedTags.includes(child.tag) || !nonInteractive(child)
        || (childId !== root.id && child.classes.includes("site-theme-art"))
        || (root.tag === "svg" ? child.svg !== root.id : child.svg !== null)) {
        return fail("장식 하위 트리의 비대화형·텍스트 없는 소유권을 증명하지 못했습니다.");
      }
      seen.add(childId); pending.push(...child.children);
    }
    if (!seen.has(id)) return fail("행별 차이가 검증된 장식 하위 트리에 속하지 않습니다.");
    roots.add(root.id); owners.add(owner.id);
  }
  if (owners.size !== 1) return fail("행별 차이의 장식 소유자가 서로 다릅니다.");
  const ratio = contrastRatio(evidence.foreground.rgba, surface.background.rgba);
  if (!Number.isFinite(ratio) || ratio < 4.5) return fail("실제 sRGB 글자·배경 대비가 4.5:1 미만입니다.");
  return { passed: true, reason: "동일한 불투명 단색 배경 뒤 소유권이 확인된 비대화형 장식 차이만 있으며 실제 글자 대비를 독립적으로 확인했습니다.",
    ratio, minimumRatio: 4.5, surface: surface.id, lineCount: evidence.lines.length, identicalPrefix: prefixes[0],
    decorativeDifference: difference, decorativeOwner: [...owners][0], decorativeRoots: [...roots], foreground: evidence.foreground, background: surface.background };
}

/** 계산된 px 하나만 읽는다. 다른 단위나 여러 값은 NaN이라 뒤 비교에서 거절된다. */
const pixels = (value: string | undefined): number => /^-?\d+(?:\.\d+)?px$/u.test(value ?? "") ? Number.parseFloat(value!) : Number.NaN;

/** 계산된 background-position 한 축을 그림의 시작 좌표로 바꾼다. */
function backgroundOffset(value: string | undefined, free: number): number {
  const match = /^(?:calc\((-?[\d.]+)% ([+-]) ([\d.]+)px\)|(-?[\d.]+)%|(-?[\d.]+)px)$/u.exec(value ?? "");
  if (!match) return Number.NaN;
  if (match[5] !== undefined) return Number(match[5]);
  if (match[4] !== undefined) return free * Number(match[4]) / 100;
  return free * Number(match[1]) / 100 + (match[2] === "-" ? -1 : 1) * Number(match[3]);
}

/** 배경 그림이 data SVG 한 장일 때만 그려지는 상자를 padding 상자 기준으로 계산한다. */
function arrowBox(image: string | undefined, css: Record<string, string>, width: number, height: number): ProofRect | null {
  const source = /^url\("data:image\/svg\+xml,([^"\\]+)"\)$/u.exec(image ?? "")?.[1];
  const size = /^(\S+) (\S+)$/u.exec(css["background-size"] ?? "") ?? /^(\S+)()$/u.exec(css["background-size"] ?? "");
  const position = /^(calc\([^()]+\)|\S+) (calc\([^()]+\)|\S+)$/u.exec(css["background-position"] ?? "");
  if (!source || !size || !position || css["background-repeat"] !== "no-repeat" || css["background-attachment"] !== "scroll"
    || css["background-origin"] !== "padding-box") return null;
  const arrowWidth = pixels(size[1]);
  let arrowHeight = pixels(size[2]);
  if (size[2] === "auto" || size[2] === "") {
    // 높이가 auto면 SVG가 직접 적은 크기의 비율로만 정한다.
    const root = /^(?:%3C|<)svg\s(?:(?!%3E|>).)*/iu.exec(source)?.[0] ?? "";
    const natural = (name: string) => Number(new RegExp(`\\s${name}='(\\d+(?:\\.\\d+)?)'`, "u").exec(root)?.[1]);
    arrowHeight = arrowWidth * natural("height") / natural("width");
  }
  const box = { x: backgroundOffset(position[1], width - arrowWidth), y: backgroundOffset(position[2], height - arrowHeight),
    width: arrowWidth, height: arrowHeight };
  return validRect(box) && box.width > 0 && box.height > 0 ? box : null;
}

/** 안쪽 그림자가 글자 칸까지 번지지 않는지 본다. 바깥 그림자는 상자 안쪽 색을 바꾸지 않는다. */
function shadowStaysOnEdge(shadow: string | undefined, horizontal: number, vertical: number): boolean {
  if (shadow === "none") return true;
  if (!shadow) return false;
  return shadow.replaceAll(/[a-z]+\([^()]*\)/gu, "").split(",").every((layer) => {
    const parts = layer.trim().split(/\s+/u); const inset = parts.at(-1) === "inset";
    const values = (inset ? parts.slice(0, -1) : parts).map(pixels);
    if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) return false;
    const [x, y, blur, spread] = values as [number, number, number, number];
    return !inset || (Math.abs(x) + blur + spread <= horizontal && Math.abs(y) + blur + spread <= vertical);
  });
}

/** 단일 선택 상자의 화살표 그림이 끝쪽 여백 안에만 있을 때, 글자색과 상자 자체 단색 배경의 대비를 증명한다. */
export function assessSelectArrowContrastEvidence(input: unknown): SelectArrowContrastAssessment {
  const fail = (reason: string): SelectArrowContrastAssessment => ({ passed: false, reason });
  if (!object(input)) return fail("증거가 없습니다.");
  const evidence = input as unknown as OpaqueTextContrastEvidence;
  const select = evidence.select;
  if (evidence.error || evidence.matches !== 1 || typeof evidence.selector !== "string" || !Array.isArray(evidence.nodes)
    || !Array.isArray(evidence.ancestors) || !validColor(evidence.foreground) || !validColor(evidence.textFill)
    || !object(select) || !object(select.css)) return fail("필수 수집 증거가 없거나 선택 상자가 아닙니다.");
  const { css } = select;
  if (select.multiple !== false || !Number.isInteger(select.size) || select.size < 0 || select.size > 1 || select.selected !== 1
    || !Array.isArray(select.above) || select.above.length > 0) return fail("가려지지 않은 단일 선택 상자가 아닙니다.");
  const nodes = verifiedNodes(evidence.nodes);
  if (typeof nodes === "string") return fail(nodes);
  const ancestors = verifiedAncestors(evidence, nodes, "select");
  if (!ancestors) return fail("원본 조상 경계가 불완전합니다.");
  const plain = ["filter", "backdrop-filter", "mask-image", "clip-path", "transform", "translate", "rotate", "scale"];
  if (ancestors.some(({ effects }) => effects.opacity !== "1" || effects.visibility !== "visible" || !effects.display || effects.display === "none"
    || effects.zoom !== "1" || effects.clip !== "auto" || effects["mix-blend-mode"] !== "normal"
    || plain.some((property) => effects[property] !== "none"))) return fail("선택 상자나 조상에 합성 효과가 있습니다.");
  const target = ancestors[0]!; const { effects } = target;
  if (target.generated || effects["background-blend-mode"] !== "normal" || effects["background-clip"] !== "border-box" || effects["text-shadow"] !== "none"
    || effects["border-image-source"] !== "none" || effects["-webkit-text-stroke-width"] !== "0px") return fail("선택 상자 자체의 칠이 단순하지 않습니다.");
  if (css.appearance !== "none" || css.direction !== "ltr" || css["writing-mode"] !== "horizontal-tb" || !["start", "left"].includes(css["text-align"] ?? "")
    || css["text-indent"] !== "0px" || css["text-transform"] !== "none" || css["word-spacing"] !== "0px") return fail("왼쪽에서 시작하는 가로쓰기 선택 상자만 증명합니다.");
  if (target.background.alpha !== 1) return fail("선택 상자의 배경색이 불투명하지 않습니다.");
  if (evidence.foreground.alpha !== 1 || evidence.textFill.alpha !== 1 || !same(evidence.foreground.rgba, evidence.textFill.rgba)) {
    return fail("불투명한 실제 글자색을 증명할 수 없습니다.");
  }
  const left = pixels(css["padding-left"]); const right = pixels(css["padding-right"]);
  const width = target.rect.width - pixels(effects["border-left-width"]) - pixels(effects["border-right-width"]);
  const height = target.rect.height - pixels(effects["border-top-width"]) - pixels(effects["border-bottom-width"]);
  const textRight = width - right;
  if (![left, right, width, height].every((value) => Number.isFinite(value) && value >= 0)
    || !Number.isFinite(select.textWidth) || select.textWidth <= 0 || left + select.textWidth > textRight + 0.01) return fail("글자가 여백 안쪽 칸에 다 들어간다고 볼 수 없습니다.");
  const corners = ["top-left", "top-right", "bottom-left", "bottom-right"].map((corner) => pixels(effects[`border-${corner}-radius`]));
  if (!corners.every((radius) => radius >= 0 && radius <= Math.min(left, right))) return fail("둥근 모서리가 글자 칸에 닿을 수 있습니다.");
  if (!shadowStaysOnEdge(css["box-shadow"], left, (height - pixels(css["line-height"])) / 2)) return fail("안쪽 그림자가 글자 칸에 닿을 수 있습니다.");
  const arrow = arrowBox(effects["background-image"], css, width, height);
  if (!arrow) return fail("반복 없는 SVG 화살표 한 장의 위치를 계산할 수 없습니다.");
  if (arrow.x < textRight || arrow.x + arrow.width > width || arrow.y < 0 || arrow.y + arrow.height > height) return fail("화살표가 끝쪽 여백을 벗어납니다.");
  const ratio = contrastRatio(evidence.foreground.rgba, target.background.rgba);
  if (!Number.isFinite(ratio) || ratio < 4.5) return fail("실제 sRGB 글자·배경 대비가 4.5:1 미만입니다.");
  return { passed: true, reason: "화살표 그림이 끝쪽 여백 안에만 있어 글자 뒤는 선택 상자의 불투명 단색뿐이며, 그 대비를 독립적으로 확인했습니다.",
    ratio, minimumRatio: 4.5, arrow, textArea: { left, right: textRight, textWidth: select.textWidth },
    foreground: evidence.foreground, background: target.background };
}
