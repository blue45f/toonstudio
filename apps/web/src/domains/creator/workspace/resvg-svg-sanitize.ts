import {
  cssUrlTargets,
  hasEventHandlerAttribute,
  hasForbiddenSvgElement,
  imageElementTags,
} from "../svg-safety/studio-svg-source-scan";
import {
  STUDIO_RESVG_BUDGETS,
  StudioResvgProviderError,
  type StudioResvgImagePolicy,
} from "./resvg-svg-contract";

const HREF_ATTRIBUTE_PATTERN =
  /\b(?:href|xlink:href)\s*=\s*(["'])([\s\S]*?)\1/giu;
const ANY_HREF_ATTRIBUTE_PATTERN = /\b(?:href|xlink:href)\s*=/giu;
const DATA_RASTER_IMAGE_PATTERN =
  /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/iu;

function invalid(message: string): never {
  throw new StudioResvgProviderError("invalid-request", message);
}
function unsafe(message: string): never {
  throw new StudioResvgProviderError("unsafe-svg", message);
}
function budget(message: string): never {
  throw new StudioResvgProviderError("budget-exceeded", message);
}

function decodeXmlReferences(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-f]+)|#([0-9]+)|amp|lt|gt|quot|apos);/giu,
    (entity, hexadecimal: string | undefined, decimal: string | undefined) => {
      const lower = String(entity).toLowerCase();
      if (lower === "&amp;") return "&";
      if (lower === "&lt;") return "<";
      if (lower === "&gt;") return ">";
      if (lower === "&quot;") return '"';
      if (lower === "&apos;") return "'";
      const codePoint = Number.parseInt(hexadecimal ?? decimal ?? "", hexadecimal ? 16 : 10);
      if (
        !Number.isSafeInteger(codePoint)
        || codePoint < 0
        || codePoint > 0x10ffff
      ) {
        unsafe("SVG contains an invalid character reference.");
      }
      return String.fromCodePoint(codePoint);
    },
  );
}

function allowedHref(value: string, imagePolicy: StudioResvgImagePolicy): boolean {
  const decoded = decodeXmlReferences(value).trim();
  if (decoded.startsWith("#")) return decoded.length > 1;
  return (
    imagePolicy === "embedded-raster-data"
    && DATA_RASTER_IMAGE_PATTERN.test(decoded)
  );
}

function hasForbiddenXmlControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (
      codeUnit < 0x20
      && codeUnit !== 0x09
      && codeUnit !== 0x0a
      && codeUnit !== 0x0d
    ) {
      return true;
    }
  }
  return false;
}

export function hasForbiddenFontFamilyCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit < 0x20 || "\"'<>".includes(value[index] ?? "")) return true;
  }
  return false;
}

export function sanitizeSvg(
  value: string,
  imagePolicy: StudioResvgImagePolicy,
): string {
  if (typeof value !== "string") invalid("svg must be a string.");
  if (value.length === 0) invalid("svg must not be empty.");
  if (value.length > STUDIO_RESVG_BUDGETS.maxSvgCodeUnits) {
    budget("SVG source budget exceeded.");
  }
  if (hasForbiddenXmlControl(value)) {
    unsafe("SVG contains forbidden control characters.");
  }
  const normalized = value
    .replace(/^\uFEFF/u, "")
    .replace(/\r\n?/gu, "\n")
    .trim();
  const withoutDeclaration = normalized.replace(
    /^<\?xml\s+[^?]*\?>\s*/iu,
    "",
  );
  if (!/^<svg(?:\s|>)/iu.test(withoutDeclaration)) {
    invalid("SVG source must have an svg document root.");
  }
  if (
    /<!doctype\b|<!entity\b/iu.test(normalized)
    || /<\?(?!xml\b)/iu.test(normalized)
  ) {
    unsafe("SVG declarations and processing instructions are not allowed.");
  }
  if (
    hasForbiddenSvgElement(normalized)
    || hasEventHandlerAttribute(normalized)
    || /\bxml:base\s*=/iu.test(normalized)
    || /(?:javascript|vbscript)\s*:/iu.test(normalized)
    || /@(?:import|font-face|namespace)\b/iu.test(normalized)
    || /(?:expression|-moz-binding)\s*\(/iu.test(normalized)
  ) {
    unsafe("SVG contains active or externally resolved content.");
  }

  const hrefMatches = [...normalized.matchAll(HREF_ATTRIBUTE_PATTERN)];
  const hrefAttributeCount =
    normalized.match(ANY_HREF_ATTRIBUTE_PATTERN)?.length ?? 0;
  if (hrefMatches.length !== hrefAttributeCount) {
    unsafe("SVG href attributes must use quoted values.");
  }
  for (const match of hrefMatches) {
    if (!allowedHref(match[2] ?? "", imagePolicy)) {
      unsafe("SVG contains a disallowed href resource.");
    }
  }
  for (const rawTarget of cssUrlTargets(normalized)) {
    const target = decodeXmlReferences(rawTarget).trim();
    if (!target.startsWith("#") || target.length === 1) {
      unsafe("SVG contains a disallowed CSS URL resource.");
    }
  }

  const imageElements = imageElementTags(normalized);
  if (imagePolicy === "deny" && imageElements.length > 0) {
    unsafe("SVG image elements are disabled by policy.");
  }
  if (imagePolicy === "embedded-raster-data") {
    for (const tag of imageElements) {
      const href = [...tag.matchAll(HREF_ATTRIBUTE_PATTERN)][0]?.[2];
      if (!href || !allowedHref(href, imagePolicy) || href.trim().startsWith("#")) {
        unsafe("SVG image elements require embedded raster data.");
      }
    }
  }
  return normalized;
}
