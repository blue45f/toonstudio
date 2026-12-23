import { decodeNumericCharacterReference } from "./xml-character-reference";

export const SCENARIO_DOCUMENT_LIMITS = Object.freeze({
  archiveBytes: 32_000_000,
  xmlBytes: 16_000_000,
  textBytes: 2_000_000,
  paragraphs: 20_000,
  xmlElements: 200_000,
  xmlDepth: 128,
});

const WORD_NAMESPACES = new Set([
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main",
]);
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?$/u;
const XML_SPACE = /^[\t\r\n ]$/u;
const entities: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function invalid(message: string): never {
  throw new Error(`워드 문서 XML을 읽을 수 없어요: ${message}`);
}

function validXmlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (
      !(
        code === 9 ||
        code === 10 ||
        code === 13 ||
        (code >= 32 && code <= 0xd7ff) ||
        (code >= 0xe000 && code <= 0xfffd) ||
        (code >= 0x10000 && code <= 0x10ffff)
      )
    )
      return false;
  }
  return true;
}

function decodeText(raw: string): string {
  if (!validXmlCharacters(raw)) invalid("허용되지 않는 문자가 있어요.");
  return raw.replace(/&([^&;]*);|&/gu, (full, body: string | undefined) => {
    if (body === undefined) return invalid("닫히지 않은 문자 참조가 있어요.");
    const named = Object.hasOwn(entities, body) ? entities[body] : undefined;
    if (named !== undefined) return named;
    if (!/^#(?:[0-9]+|x[0-9a-fA-F]+)$/u.test(body))
      return invalid("지원하지 않는 문자 참조가 있어요.");
    const decoded = decodeNumericCharacterReference(body);
    if (decoded === null || !validXmlCharacters(decoded))
      return invalid("잘못된 숫자 문자 참조가 있어요.");
    return decoded;
  });
}

interface ElementFrame {
  readonly name: string;
  readonly wordName: string | null;
  readonly namespaces: ReadonlyMap<string, string>;
  readonly excluded: boolean;
}

function readStartTag(raw: string): {
  name: string;
  attributes: ReadonlyMap<string, string>;
  selfClosing: boolean;
} {
  const selfClosing = raw.endsWith("/");
  const body = selfClosing ? raw.slice(0, -1) : raw;
  let position = 0;
  while (position < body.length && !XML_SPACE.test(body[position] ?? ""))
    position += 1;
  const name = body.slice(0, position);
  if (!NAME.test(name)) invalid("요소 이름이 올바르지 않아요.");
  const attributes = new Map<string, string>();
  while (position < body.length) {
    if (!XML_SPACE.test(body[position] ?? ""))
      invalid("속성 사이 공백이 없어요.");
    while (XML_SPACE.test(body[position] ?? "")) position += 1;
    if (position === body.length) break;
    const start = position;
    while (position < body.length && !/[\t\r\n =]/u.test(body[position] ?? ""))
      position += 1;
    const key = body.slice(start, position);
    if (!NAME.test(key) || attributes.has(key))
      invalid("속성 이름이 중복되었거나 올바르지 않아요.");
    while (XML_SPACE.test(body[position] ?? "")) position += 1;
    if (body[position] !== "=") invalid("속성 값이 없어요.");
    position += 1;
    while (XML_SPACE.test(body[position] ?? "")) position += 1;
    const quote = body[position];
    if (quote !== '"' && quote !== "'")
      invalid("속성 값은 따옴표로 감싸야 해요.");
    const end = body.indexOf(quote, position + 1);
    if (end < 0) invalid("속성 따옴표가 닫히지 않았어요.");
    const value = body.slice(position + 1, end);
    if (value.includes("<")) invalid("속성에 잘못된 태그가 있어요.");
    attributes.set(key, decodeText(value));
    if (attributes.size > 256) invalid("요소의 속성이 너무 많아요.");
    position = end + 1;
  }
  return { name, attributes, selfClosing };
}

/** 내용이 있는 문단만 돌려준다. */
export function extractParagraphsFromOoxmlDocumentXml(
  xml: string
): readonly string[] {
  return extractLinesFromOoxmlDocumentXml(xml).filter(Boolean);
}

/** 빈 문단까지 한 줄씩 돌려준다. 네임스페이스를 해석하며 입력을 한 번만 순회한다. 외부 엔티티·DTD는 허용하지 않는다. */
export function extractLinesFromOoxmlDocumentXml(
  xml: string
): readonly string[] {
  if (
    xml.length > SCENARIO_DOCUMENT_LIMITS.xmlBytes ||
    new TextEncoder().encode(xml).byteLength > SCENARIO_DOCUMENT_LIMITS.xmlBytes
  )
    invalid("문서 XML 크기 제한을 넘었어요.");
  const stack: ElementFrame[] = [];
  const paragraphs: string[] = [];
  let pieces: string[] | null = null;
  let textBytes = 0;
  let elements = 0;
  let rootSeen = false;
  let position = 0;
  const append = (text: string): void => {
    if (pieces === null || stack.at(-1)?.excluded) return;
    textBytes += new TextEncoder().encode(text).byteLength;
    if (textBytes > SCENARIO_DOCUMENT_LIMITS.textBytes)
      invalid("추출한 원고 크기 제한을 넘었어요.");
    pieces.push(text);
  };
  const finish = (frame: ElementFrame): void => {
    if (frame.wordName === "p" && !frame.excluded) {
      const paragraph =
        pieces
          ?.join("")
          .replace(/[ \t]+/gu, " ")
          .trim() ?? "";
      paragraphs.push(paragraph);
      if (paragraphs.length > SCENARIO_DOCUMENT_LIMITS.paragraphs)
        invalid("문단 수 제한을 넘었어요.");
      pieces = null;
    }
  };
  while (position < xml.length) {
    if (xml[position] !== "<") {
      const next = xml.indexOf("<", position);
      const end = next < 0 ? xml.length : next;
      const raw = xml.slice(position, end);
      if (raw.includes("]]>")) invalid("잘못된 CDATA 종료 문자가 있어요.");
      const text = decodeText(raw);
      if (stack.length === 0 && text.trim())
        invalid("문서 바깥에 내용이 있어요.");
      if (stack.at(-1)?.wordName === "t") append(text);
      position = end;
      continue;
    }
    if (xml.startsWith("<!--", position)) {
      const end = xml.indexOf("-->", position + 4);
      if (end < 0 || xml.slice(position + 4, end).includes("--"))
        invalid("주석이 올바르지 않아요.");
      position = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", position)) {
      const end = xml.indexOf("]]>", position + 9);
      if (end < 0 || stack.length === 0)
        invalid("CDATA 구간이 올바르지 않아요.");
      const text = xml.slice(position + 9, end);
      if (!validXmlCharacters(text))
        invalid("CDATA 문자 형식이 올바르지 않아요.");
      if (stack.at(-1)?.wordName === "t") append(text);
      position = end + 3;
      continue;
    }
    if (xml.startsWith("<?", position)) {
      const end = xml.indexOf("?>", position + 2);
      if (end < 0) invalid("처리 지시문이 닫히지 않았어요.");
      position = end + 2;
      continue;
    }
    if (xml.startsWith("<!", position))
      invalid("DTD와 외부 엔티티는 지원하지 않아요.");
    let end = position + 1;
    let quote: string | null = null;
    for (; end < xml.length; end += 1) {
      const character = xml[end];
      if (quote) {
        if (character === quote) quote = null;
      } else if (character === '"' || character === "'") quote = character;
      else if (character === ">") break;
      else if (character === "<") invalid("태그가 닫히지 않았어요.");
    }
    if (end === xml.length) invalid("태그가 닫히지 않았어요.");
    const raw = xml.slice(position + 1, end);
    position = end + 1;
    if (raw.startsWith("/")) {
      const name = raw.slice(1).trimEnd();
      const frame = stack.pop();
      if (!frame || !NAME.test(name) || frame.name !== name)
        invalid("요소의 시작과 끝이 맞지 않아요.");
      finish(frame);
      continue;
    }
    elements += 1;
    if (
      elements > SCENARIO_DOCUMENT_LIMITS.xmlElements ||
      stack.length >= SCENARIO_DOCUMENT_LIMITS.xmlDepth
    )
      invalid("문서 요소 또는 중첩 제한을 넘었어요.");
    const tag = readStartTag(raw);
    const parent = stack.at(-1);
    if (parent?.wordName === "t")
      invalid("텍스트 안의 중첩 요소는 지원하지 않아요.");
    const namespaces = new Map(parent?.namespaces ?? [["xml", XML_NAMESPACE]]);
    for (const [key, value] of tag.attributes) {
      if (key === "xmlns") namespaces.set("", value);
      else if (key.startsWith("xmlns:")) {
        const prefix = key.slice(6);
        if (
          prefix === "xmlns" ||
          (prefix === "xml" && value !== XML_NAMESPACE) ||
          !value
        )
          invalid("네임스페이스 선언이 올바르지 않아요.");
        namespaces.set(prefix, value);
      }
    }
    if (namespaces.size > 256) invalid("네임스페이스 선언이 너무 많아요.");
    const parts = tag.name.split(":");
    const prefix = parts.length === 2 ? parts[0] ?? "" : "";
    const localName = parts.at(-1) ?? "";
    if (prefix && !namespaces.has(prefix))
      invalid("선언되지 않은 네임스페이스가 있어요.");
    const wordName = WORD_NAMESPACES.has(namespaces.get(prefix) ?? "")
      ? localName
      : null;
    if (stack.length === 0) {
      if (rootSeen || wordName !== "document")
        invalid("Word 문서 루트가 올바르지 않아요.");
      rootSeen = true;
    }
    const frame: ElementFrame = {
      name: tag.name,
      wordName,
      namespaces,
      excluded:
        parent?.excluded === true ||
        wordName === "del" ||
        wordName === "moveFrom",
    };
    if (wordName === "p" && !frame.excluded) {
      if (pieces !== null)
        invalid(
          "문단 안의 텍스트 상자는 지원하지 않아요. 일반 문단으로 옮겨 주세요."
        );
      pieces = [];
    }
    stack.push(frame);
    if (wordName === "tab") append("\t");
    if (wordName === "br" || wordName === "cr") append("\n");
    if (tag.selfClosing) {
      stack.pop();
      finish(frame);
    }
  }
  if (!rootSeen || stack.length > 0) invalid("문서가 완전히 닫히지 않았어요.");
  return paragraphs;
}
