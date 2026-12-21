/**
 * 글로벌 전자책·디지털 코믹 뷰어(Apple Books · Komga · Kavita · Calibre · Mihon) 표준
 * `.cbz`(Comic Book ZIP Archive) + ACBF 1.1(`Advanced Comic Book Format` 컷·말풍선 폴리곤 가이드 뷰) +
 * Readium Web Publication / OPDS 2.0(`publication.opds2.json`) 매니페스트 통합 컴파일러.
 */
import { buildAnansiComicInfoXml } from "./story-anansi-comicinfo-xml";
import { solveEpisodeBalloonAndGuidedEpub } from "./story-balloon-spring-and-guided-epub";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  computeIEEE8023Crc32,
  encodePkzipStoreArchive,
  inspectPkzipCentralDirectory,
  type ParsedZipDirectoryEntry,
  type ZipArchiveInputEntry,
} from "./story-platform-submission-zip";
import { compositeEpisodePlatformThumbnails } from "./story-platform-thumbnail-compositor";
import { compositeVerticalWebtoonEpisodeStrip } from "./story-vertical-webtoon-strip-compositor";

export interface ComicBookPageSliceDim {
  readonly sliceIndex: number;
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface EpisodeComicBookCbzResult {
  readonly cbzBytes: Uint8Array;
  readonly entries: readonly ParsedZipDirectoryEntry[];
  readonly pageCount: number;
  readonly acbfXml: string;
  readonly opds2ManifestJson: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function pngDataUrlToBinaryBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1).trim() : dataUrl.trim();
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
}

function rectToPolygonPoints(x: number, y: number, w: number, h: number): string {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.max(x0 + 4, Math.round(x + w));
  const y1 = Math.max(y0 + 4, Math.round(y + h));
  return `${x0},${y0} ${x1},${y0} ${x1},${y1} ${x0},${y1}`;
}

/**
 * 컷별 프레임 영역(`<frame points="...">`)과 스프링 말풍선 다각형(`<text-area points="...">`)을 담은
 * ACBF v1.1(`http://www.acbf.info/xml/acbf/1.1`) 가이드 뷰 XML 문서를 생성한다.
 */
export function buildAcbf11GuidedPanelXml(
  doc: PlotrDocumentState,
  slices: readonly ComicBookPageSliceDim[],
): string {
  const balloonLayouts = solveEpisodeBalloonAndGuidedEpub(doc).cuts;
  const textByDialogueId = new Map<string, string>();
  for (const cut of doc.cuts) {
    for (const dlg of cut.dialogues) textByDialogueId.set(dlg.id, dlg.text);
  }
  const cleanTitle = escapeXml(doc.title.trim() || "제목 없는 회차");
  const genreTag = escapeXml(doc.helper.genre.trim() || "fantasy");
  const charactersXml = doc.assets
    .filter((a) => a.category === "character")
    .map((c) => `        <name>${escapeXml(c.name)}</name>`)
    .join("\n");

  const safeSlices =
    slices.length > 0
      ? slices
      : [{ sliceIndex: 1, widthPx: 690, heightPx: 1280 }];

  const cutsPerPage = Math.max(1, Math.ceil(Math.max(1, doc.cuts.length) / safeSlices.length));

  const pagesXml = safeSlices
    .map((sl, pageIdx) => {
      const pageFile = `pages/page-${String(pageIdx + 1).padStart(3, "0")}.png`;
      const startCut = pageIdx * cutsPerPage;
      const pageCuts = balloonLayouts.slice(startCut, startCut + cutsPerPage);
      const bandCount = Math.max(1, pageCuts.length);
      const bandH = Math.floor(sl.heightPx / bandCount);

      const framesXml = pageCuts
        .map((_, localIdx) => {
          const fy = localIdx * bandH + 8;
          const fh = Math.max(32, bandH - 16);
          return `      <frame points="${rectToPolygonPoints(12, fy, sl.widthPx - 24, fh)}" />`;
        })
        .join("\n");

      const textAreasXml = pageCuts
        .flatMap((cutLayout, localIdx) => {
          const bandTop = localIdx * bandH;
          const scaleX = sl.widthPx / Math.max(1, cutLayout.panelWidthPx);
          const scaleY = bandH / Math.max(1, cutLayout.panelHeightPx);
          return cutLayout.balloons.map((b) => {
            const bx = b.x * scaleX;
            const by = bandTop + b.y * scaleY;
            const bw = b.width * scaleX;
            const bh = b.height * scaleY;
            const spoken = textByDialogueId.get(b.dialogueId) ?? "";
            const label = b.speaker ? `${b.speaker}: ${spoken}` : spoken;
            return `        <text-area points="${rectToPolygonPoints(bx, by, bw, bh)}"><p>${escapeXml(label)}</p></text-area>`;
          });
        })
        .join("\n");

      return [
        `    <page>`,
        `      <image href="${pageFile}" />`,
        framesXml,
        textAreasXml ? `      <text-layer lang="ko">\n${textAreasXml}\n      </text-layer>` : "",
        `    </page>`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<ACBF xmlns="http://www.acbf.info/xml/acbf/1.1">`,
    `  <meta-data>`,
    `    <book-info>`,
    `      <book-title>${cleanTitle}</book-title>`,
    `      <genre>${genreTag}</genre>`,
    `      <annotation><p>${escapeXml(doc.helper.logline.trim() || cleanTitle)}</p></annotation>`,
    `      <languages><text-layer lang="ko" show="False" /></languages>`,
    charactersXml ? `      <characters>\n${charactersXml}\n      </characters>` : "",
    `    </book-info>`,
    `    <publish-info>`,
    `      <publish-date value="${escapeXml(doc.updatedAtIso.slice(0, 10))}">${escapeXml(doc.updatedAtIso.slice(0, 10))}</publish-date>`,
    `    </publish-info>`,
    `    <document-info>`,
    `      <id>${escapeXml(doc.projectId)}</id>`,
    `      <version>1.1</version>`,
    `    </document-info>`,
    `  </meta-data>`,
    `  <body>`,
    pagesXml,
    `  </body>`,
    `</ACBF>`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Readium Web Publication Manifest / OPDS 2.0 표준(`https://readium.org/webpub-manifest/context.jsonld`)
 * 디지털 코믹 메타데이터·리딩 오더·컷 목차 JSON을 생성한다.
 */
export function buildReadiumOpds2WebPubManifestJson(
  doc: PlotrDocumentState,
  slices: readonly ComicBookPageSliceDim[],
): string {
  const readingProgression =
    doc.format === "webtoon" || doc.format === "promo-shorts" ? "ttb" : "ltr";

  const readingOrder = slices.map((sl, idx) => ({
    href: `pages/page-${String(idx + 1).padStart(3, "0")}.png`,
    type: "image/png",
    width: sl.widthPx,
    height: sl.heightPx,
    title: `Slice ${idx + 1}`,
  }));

  const cutsPerSlice = Math.max(1, Math.ceil(Math.max(1, doc.cuts.length) / Math.max(1, slices.length)));
  const toc = doc.cuts.map((cut, idx) => {
    const pageNum = Math.min(Math.max(1, slices.length), Math.floor(idx / cutsPerSlice) + 1);
    return {
      href: `pages/page-${String(pageNum).padStart(3, "0")}.png`,
      title: `${idx + 1}. ${cut.sceneTitle}`,
    };
  });

  const payload = {
    "@context": "https://readium.org/webpub-manifest/context.jsonld",
    metadata: {
      "@type": "http://schema.org/ComicIssue",
      identifier: `urn:toonstudio:episode:${doc.projectId}`,
      title: doc.title.trim() || "제목 없는 회차",
      language: "ko",
      modified: doc.updatedAtIso,
      readingProgression,
      numberOfPages: slices.length,
      subject: [doc.helper.genre, ...doc.helper.trendTags].filter(Boolean),
      description: doc.helper.logline.trim() || doc.helper.worldSettingNote.trim(),
    },
    links: [
      {
        rel: "self",
        href: "publication.opds2.json",
        type: "application/webpub+json",
      },
    ],
    readingOrder,
    resources: [
      { href: "cover.png", type: "image/png", rel: "cover" },
      { href: "ComicInfo.xml", type: "application/xml" },
      { href: "episode.acbf", type: "application/x-acbf+xml" },
    ],
    toc,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * 상용 코믹 리더 앱에서 즉시 열람 가능한 표준 `.cbz` 바이너리(표지 PNG + 순번 페이지 PNG + `ComicInfo.xml` + `episode.acbf` + `publication.opds2.json`)를 빌드한다.
 */
export function buildEpisodeComicBookCbzBytes(
  doc: PlotrDocumentState,
  options?: { readonly previewScaleFactor?: number; readonly targetSliceHeightPx?: number },
): EpisodeComicBookCbzResult {
  const strip = compositeVerticalWebtoonEpisodeStrip(doc, {
    scaleFactor: options?.previewScaleFactor ?? 0.42,
    targetSliceHeightPx: options?.targetSliceHeightPx ?? 1280,
  });
  const thumbs = compositeEpisodePlatformThumbnails(doc);
  const coverThumb = thumbs.thumbnails[0];
  const encoder = new TextEncoder();

  const acbfXml = buildAcbf11GuidedPanelXml(doc, strip.slices);
  const opds2ManifestJson = buildReadiumOpds2WebPubManifestJson(doc, strip.slices);
  const comicInfoXml = buildAnansiComicInfoXml(doc, {
    readingDirection: "ltr",
    pages: strip.slices.map((sl, idx) => ({
      imageIndex: idx,
      isCover: idx === 0,
      widthPx: sl.widthPx,
      heightPx: sl.heightPx,
      byteLength: sl.dataUrl.length,
    })),
    provenanceSignatureHex: computeIEEE8023Crc32(
      encoder.encode(`${doc.projectId}:${doc.title}:cbz`),
    )
      .toString(16)
      .padStart(8, "0"),
  });

  const files: ZipArchiveInputEntry[] = [
    ...(coverThumb
      ? [{ path: "cover.png", bytes: pngDataUrlToBinaryBytes(coverThumb.dataUrl) }]
      : []),
    ...strip.slices.map((sl, idx) => ({
      path: `pages/page-${String(idx + 1).padStart(3, "0")}.png`,
      bytes: pngDataUrlToBinaryBytes(sl.dataUrl),
    })),
    { path: "ComicInfo.xml", bytes: encoder.encode(comicInfoXml) },
    { path: "episode.acbf", bytes: encoder.encode(acbfXml) },
    { path: "publication.opds2.json", bytes: encoder.encode(opds2ManifestJson) },
  ];

  const cbzBytes = encodePkzipStoreArchive(files);
  const entries = inspectPkzipCentralDirectory(cbzBytes);

  return Object.freeze({
    cbzBytes,
    entries,
    pageCount: strip.slices.length,
    acbfXml,
    opds2ManifestJson,
  });
}

export function triggerStoryCbzDownload(filename: string, cbzBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const safeBuffer = new Uint8Array(cbzBytes.byteLength);
    safeBuffer.set(cbzBytes);
    const blob = new Blob([safeBuffer.buffer], { type: "application/vnd.comicbook+zip" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
