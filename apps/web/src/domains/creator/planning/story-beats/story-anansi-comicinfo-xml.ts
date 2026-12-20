/**
 * Kavita · Komga · Apple Books · YACReader 호환 Anansi Project `ComicInfo.xml` v2.1 메타데이터 생성기.
 * 순수 리프 모듈로 분리해 ZIP 패키저 및 CBZ 아카이버에서 순환 참조 없이 공유한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import type { MangaReadingDirection } from "./story-print-manga-page-compositor";

export interface ComicBookPageMeta {
  readonly imageIndex: number;
  readonly isCover: boolean;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly byteLength: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}

/**
 * 회차 문서와 페이지 메타데이터로부터 Anansi Project `ComicInfo.xml` v2.1 XML 문자열을 생성한다.
 */
export function buildAnansiComicInfoXml(
  doc: PlotrDocumentState,
  options: {
    readonly readingDirection: MangaReadingDirection;
    readonly pages: readonly ComicBookPageMeta[];
    readonly provenanceSignatureHex: string;
  },
): string {
  const title = escapeXml(doc.title.trim() || "제목 없는 회차");
  const genre = escapeXml(doc.helper.genre.trim() || "웹툰");
  const summary = escapeXml(
    doc.helper.logline.trim() ||
      doc.cuts
        .map((c) => c.actionSummary)
        .filter(Boolean)
        .slice(0, 3)
        .join(" ") ||
      "ToonStudio Story Atelier에서 제작된 디지털 만화 회차입니다.",
  );
  const characters = escapeXml(
    doc.assets
      .filter((a) => a.category === "character" && a.name.trim())
      .map((a) => a.name.trim())
      .join(", "),
  );
  const mangaTag = options.readingDirection === "rtl" ? "YesAndRightToLeft" : "No";

  const pageLines = options.pages.map((pg) => {
    const typeAttr = pg.isCover ? ' Type="FrontCover"' : ' Type="Story"';
    return `    <Page Image="${pg.imageIndex}"${typeAttr} ImageSize="${pg.byteLength}" ImageWidth="${pg.widthPx}" ImageHeight="${pg.heightPx}" />`;
  });

  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`,
    `  <Title>${title}</Title>`,
    `  <Series>${title}</Series>`,
    `  <Number>1</Number>`,
    `  <Summary>${summary}</Summary>`,
    `  <Notes>Provenance-Signature: ${escapeXml(options.provenanceSignatureHex)}</Notes>`,
    `  <Genre>${genre}</Genre>`,
    characters ? `  <Characters>${characters}</Characters>` : `  <Characters />`,
    `  <LanguageISO>ko</LanguageISO>`,
    `  <Format>Digital</Format>`,
    `  <BlackAndWhite>${doc.artStyle.coloringTone === "monochrome" ? "Yes" : "No"}</BlackAndWhite>`,
    `  <Manga>${mangaTag}</Manga>`,
    `  <PageCount>${options.pages.length}</PageCount>`,
    `  <Pages>`,
    ...pageLines,
    `  </Pages>`,
    `</ComicInfo>`,
  ].join("\n");
}
