export interface SvgSafetyAuditReport {
  readonly safe: boolean;
  readonly engineMode: string;
  readonly code: string;
  readonly reason: string;
  readonly issues: readonly string[];
  readonly elementCount: number;
  readonly maxDepth: number;
  readonly localReferenceCount: number;
  readonly hasTransparentBackground: boolean;
  readonly snapshotHashHex: string;
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const ALLOWED_ELEMENTS = new Set([
  "svg", "g", "defs", "path", "rect", "circle", "ellipse", "line", "polyline",
  "polygon", "linearGradient", "radialGradient", "stop", "clipPath", "text", "tspan",
  "title", "desc",
]);

/** Rust와 같이 UTF-8 바이트를 해시해 한글·이모지 입력도 같은 식별자를 만든다. */
export function fnv1a64Hex(text: string): string {
  let hash = BigInt("0xcbf29ce484222325");
  const prime = BigInt("0x0100000001b3");
  const mask = BigInt("0xffffffffffffffff");
  for (const byte of new TextEncoder().encode(text)) {
    hash = ((hash ^ BigInt(byte)) * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

function opaqueViewportRect(element: Element, root: Element): boolean {
  if (element.localName !== "rect"
    || ["none", "transparent"].includes((element.getAttribute("fill") ?? "black").trim())
    || ["opacity", "fill-opacity"].some((name) => {
      const value = element.getAttribute(name);
      return value !== null && value.trim() !== "" && Number(value) === 0;
    })) return false;
  if (element.getAttribute("width") === "100%" && element.getAttribute("height") === "100%") return true;
  const viewport = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/u).map(Number);
  if (viewport.length !== 4 || viewport.some((value) => !Number.isFinite(value))) return false;
  const [vx = 0, vy = 0, vw = 0, vh = 0] = viewport;
  const x = Number(element.getAttribute("x") ?? "0");
  const y = Number(element.getAttribute("y") ?? "0");
  const width = Number(element.getAttribute("width") ?? Number.NaN);
  const height = Number(element.getAttribute("height") ?? Number.NaN);
  return [x, y, width, height].every(Number.isFinite)
    && x <= vx && y <= vy && x + width >= vx + vw && y + height >= vy + vh;
}

/** 브라우저의 XML 파서로 확인한다. SSR 등 파서가 없는 환경에서는 실패를 명확히 반환한다. */
export function auditSvgWithDom(svgSource: string): SvgSafetyAuditReport {
  const snapshotHashHex = fnv1a64Hex(svgSource);
  let elementCount = 0;
  let maxDepth = 0;
  let localReferenceCount = 0;
  let hasTransparentBackground = false;
  const issues: string[] = [];
  const result = (): SvgSafetyAuditReport => ({
    safe: issues.length === 0,
    engineMode: "dom-xml-export-audit",
    code: issues.length === 0 ? "ok" : "svg-unsafe-syntax",
    reason: issues.length === 0
      ? "정적 SVG 구조와 외부 자원 차단 검증을 통과했어요."
      : "SVG 구조 또는 외부 자원 참조를 확인하지 못했어요.",
    issues: [...new Set(issues)].sort(),
    elementCount, maxDepth, localReferenceCount, hasTransparentBackground, snapshotHashHex,
  });
  if (new TextEncoder().encode(svgSource).length > 2 * 1024 * 1024) {
    issues.push("svg-resource-limit");
    return result();
  }
  if (/<!doctype/iu.test(svgSource)) {
    issues.push("doctype-external-entity-surface");
    return result();
  }
  if (typeof DOMParser === "undefined") {
    issues.push("xml-parser-unavailable");
    return result();
  }
  let parsed: Document;
  try {
    parsed = new DOMParser().parseFromString(svgSource, "image/svg+xml");
  } catch {
    issues.push("invalid-svg-xml");
    return result();
  }
  const root = parsed.documentElement;
  if (!root || root.localName !== "svg" || parsed.getElementsByTagName("parsererror").length > 0) {
    issues.push("invalid-svg-xml");
    return result();
  }
  if (Array.from(parsed.childNodes).some((node) => node.nodeType === 7)) {
    issues.push("processing-instruction");
  }
  hasTransparentBackground = true;
  const ids = new Set<string>();
  const references: string[] = [];
  const stack: { element: Element; depth: number }[] = [{ element: root, depth: 1 }];
  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry) break;
    const { element, depth } = entry;
    elementCount += 1;
    maxDepth = Math.max(maxDepth, depth);
    if (elementCount > 100_000 || depth > 128) {
      issues.push("svg-resource-limit");
      break;
    }
    if (!ALLOWED_ELEMENTS.has(element.localName)
      || (element.namespaceURI !== null && element.namespaceURI !== SVG_NAMESPACE)
      || (element.localName === "svg" && element !== root)) {
      issues.push("unsupported-svg-element");
    }
    const id = element.getAttribute("id");
    if (id !== null) {
      if (ids.has(id)) issues.push("duplicate-svg-id");
      ids.add(id);
    }
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.localName.toLowerCase();
      const value = attribute.value;
      if (name.startsWith("on") || ["href", "src", "style", "base"].includes(name)
        || value.toLowerCase().includes("javascript:") || value.includes("\\")) {
        issues.push("unsafe-svg-attribute");
      }
      if (value.toLowerCase().includes("url(")) {
        const match = /^url\(#([^\s()#'"\\]+)\)$/u.exec(value.trim());
        if (match?.[1]) references.push(match[1]);
        else issues.push("external-or-complex-url");
      }
    }
    if (opaqueViewportRect(element, root)) hasTransparentBackground = false;
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === 7) issues.push("processing-instruction");
    }
    for (const child of Array.from(element.children)) {
      stack.push({ element: child, depth: depth + 1 });
    }
  }
  for (const target of references) {
    if (ids.has(target)) localReferenceCount += 1;
    else issues.push("missing-local-reference");
  }
  return result();
}
