const SVG_NS = "http://www.w3.org/2000/svg";

const FORBIDDEN_SVG_TAGS = new Set([
  "a",
  "animate",
  "animatemotion",
  "animatetransform",
  "audio",
  "base",
  "button",
  "canvas",
  "embed",
  "foreignobject",
  "form",
  "handler",
  "iframe",
  "input",
  "link",
  "listener",
  "meta",
  "object",
  "script",
  "select",
  "set",
  "style",
  "textarea",
  "video",
]);

const URL_ATTRIBUTES = new Set(["href", "xlink:href", "src"]);
const BLOCKED_ATTRIBUTES = new Set(["action", "formaction", "srcdoc"]);
const SAFE_RASTER_DATA_URI_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/iu;
const SAFE_FRAGMENT_RE = /^#[^\s]+$/u;
const SAFE_HTTP_URL_RE = /^https?:\/\/[^\s]+$/iu;
const SAFE_RELATIVE_URL_RE = /^(?:\/(?!\/)|\.\.?\/|[a-z0-9._-]+(?:\/|$))[^\s]*$/iu;
const UNSAFE_STYLE_RE = /(?:javascript|vbscript)\s*:|expression\s*\(|@import|behavior\s*:|-moz-binding\s*:/iu;
const CSS_URL_CALL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/giu;

function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0x1f && code !== 0x7f) out += value[i];
  }
  return out.trim();
}

function isSafeSvgUrl(rawValue: string, fragmentOnly: boolean): boolean {
  const cleaned = stripControlChars(rawValue);
  if (!cleaned) return false;
  if (SAFE_FRAGMENT_RE.test(cleaned)) return true;
  if (fragmentOnly) return false;
  if (SAFE_RASTER_DATA_URI_RE.test(cleaned)) return true;
  if (SAFE_HTTP_URL_RE.test(cleaned)) return true;
  const schemeEnd = cleaned.search(/[:/?#]/u);
  if (schemeEnd >= 0 && cleaned[schemeEnd] === ":") return false;
  return SAFE_RELATIVE_URL_RE.test(cleaned);
}

function hasOnlyFragmentCssUrls(value: string): boolean {
  CSS_URL_CALL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CSS_URL_CALL_RE.exec(value)) !== null) {
    const target = stripControlChars(match[1] ?? match[2] ?? match[3] ?? "");
    if (!SAFE_FRAGMENT_RE.test(target)) return false;
  }
  return true;
}

function removeAttr(el: Element, attr: Attr): void {
  if (attr.namespaceURI) {
    el.removeAttributeNS(attr.namespaceURI, attr.localName);
  } else {
    el.removeAttribute(attr.name);
  }
}

function sanitizeSvgSubtree(root: Element): void {
  const stack: Element[] = [root];
  while (stack.length > 0) {
    const el = stack.pop();
    if (!el) continue;

    const tagName = el.localName.toLowerCase();
    if (el !== root && (el.namespaceURI !== SVG_NS || FORBIDDEN_SVG_TAGS.has(tagName))) {
      el.remove();
      continue;
    }

    const fragmentOnly = tagName === "use";
    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
      const nameLower = attr.name.toLowerCase();
      const localLower = attr.localName.toLowerCase();
      if (
        nameLower.startsWith("on") ||
        localLower.startsWith("on") ||
        BLOCKED_ATTRIBUTES.has(nameLower) ||
        BLOCKED_ATTRIBUTES.has(localLower)
      ) {
        removeAttr(el, attr);
        continue;
      }
      if (URL_ATTRIBUTES.has(nameLower) || URL_ATTRIBUTES.has(localLower)) {
        if (!isSafeSvgUrl(attr.value, fragmentOnly)) {
          removeAttr(el, attr);
        }
        continue;
      }
      if (nameLower === "style") {
        const cleanedStyle = stripControlChars(attr.value);
        if (UNSAFE_STYLE_RE.test(cleanedStyle) || !hasOnlyFragmentCssUrls(cleanedStyle)) {
          removeAttr(el, attr);
        }
        continue;
      }
      if (attr.value.toLowerCase().includes("url(") && !hasOnlyFragmentCssUrls(attr.value)) {
        removeAttr(el, attr);
      }
    }

    for (const child of Array.from(el.children)) {
      stack.push(child);
    }
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType !== 1 && child.nodeType !== 3) {
        child.parentNode?.removeChild(child);
      }
    }
  }
}

/**
 * SVG 문자열을 XML 파서(`image/svg+xml`)로 검증·정화한 뒤 대상 문서에 안전하게 임포트한다.
 * 파싱 오류·비SVG 루트·스크립트/이벤트 핸들러/위험 URL을 차단해 DOM XSS 싱크를 제거한다.
 */
export function sanitizeAndParseSvg(targetDoc: Document, markup: string): Element | null {
  if (!markup || typeof DOMParser === "undefined") return null;
  const parsed = new DOMParser().parseFromString(markup, "image/svg+xml");
  if (parsed.getElementsByTagName("parsererror").length > 0) return null;
  const root = parsed.documentElement;
  if (!root || root.namespaceURI !== SVG_NS || root.localName.toLowerCase() !== "svg") {
    return null;
  }
  sanitizeSvgSubtree(root);
  return targetDoc.importNode(root, true);
}
