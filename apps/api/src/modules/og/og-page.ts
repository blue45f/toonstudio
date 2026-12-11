import { getTitle } from "../../../../../packages/core/src/catalog";
import { canonicalCatalogSlug } from "../../../../../packages/core/src/public-share-path";
import { publicShareImageUrl } from "@toonstudio/contracts/public-share-policy";

import {
  resolvePublicShareOg,
  type PublicShareOgReaders,
  type PublicShareOgSource,
} from "./og-public-share";
import {
  resolvePublicOgPage,
  type PublicOgReaders,
} from "./og-public-pages";
import { assertPublicOgCatalogReady, PublicOgReadUnavailable, readPublicOgMetadata } from "./og-read";

const DEFAULT_CANONICAL_HOST = "www.toonstudio.cloud";
const NOINDEX_PRIVATE_ROBOTS = "noindex,nofollow,noarchive";
const CANONICAL_HOST_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/iu;
const CRAWLER_USER_AGENT_PATTERN =
  /bot|crawl|spider|Google-InspectionTool|facebookexternalhit|kakaotalk|slack|twitter|discord|whatsapp|telegram|line|pinterest|embedly|preview|naver|daum|skype|vkshare/iu;
const MARKET_RESOURCE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?![\s\S])/iu;

const MARKET_KIND_LABEL = Object.freeze({
  asset: "소재",
  brush: "브러시",
  filter: "필터",
  palette: "팔레트",
  template: "템플릿",
  "3d-preset": "3D 프리셋",
});

type OgQuery = Readonly<Record<string, unknown>>;

type TitleMetadata = Readonly<{
  title: string;
  slug?: string;
  synopsis?: string;
  coverImage?: string;
  ageRating?: string;
  author?: string;
  genres?: readonly string[];
  releaseYear?: string | number;
  stats?: Readonly<{
    ratingCount?: number;
    ratingAvg?: number;
  }>;
}>;

type MarketplaceMetadata = Readonly<{
  id: string;
  name: string;
  description?: string;
  kind: keyof typeof MARKET_KIND_LABEL;
  resourceVersion?: string;
  license?: string;
  tags?: readonly string[];
  publisher: Readonly<{
    name: string;
  }>;
  createdAt?: string;
  updatedAt?: string;
}>;

type OgReaders = PublicShareOgReaders & PublicOgReaders & Readonly<{
  readTitle?: (identifier: string) => TitleMetadata | null | Promise<TitleMetadata | null>;
  readMarketResource?: (identifier: string) => unknown | Promise<unknown>;
}>;

export type OgPageResult = Readonly<{
  status: 200 | 404 | 503;
  html: string;
  cacheControl: string;
  robots?: string;
  source:
    | "site"
    | "title"
    | "market"
    | "market-resource"
    | "public"
    | "fallback"
    | PublicShareOgSource;
}>;

type OgPageInput = Readonly<{
  query?: OgQuery;
  userAgent?: string;
  canonicalHost?: string;
  readers?: OgReaders;
}>;

type PageMetadata = Readonly<{
  title: string;
  description: string;
  url: string;
  image: string;
  imageAlt: string;
  type: string;
  robots?: string;
  details?: readonly Readonly<{ label: string; value: string }>[];
}>;

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function cleanText(value: unknown, maximumLength: number): string {
  return typeof value === "string"
    ? value.replace(/\s+/gu, " ").trim().slice(0, maximumLength)
    : "";
}

function queryValue(value: unknown): string {
  if (Array.isArray(value)) return queryValue(value[0]);
  return typeof value === "string" ? value : "";
}

function canonicalTitleSlug(value: unknown): string | null {
  if (
    typeof value !== "string"
    || !value.trim()
    || value === "." || value === ".."
    || value.length > 1_024
    || value.includes("/") || value.includes("\\")
    || Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  ) return null;
  try {
    encodeURIComponent(value);
    return value;
  } catch {
    return null;
  }
}

function canonicalHost(value: string | undefined): string {
  const candidate = value?.trim().toLowerCase() ?? "";
  return CANONICAL_HOST_PATTERN.test(candidate)
    ? candidate
    : DEFAULT_CANONICAL_HOST;
}

function renderHtml(metadata: PageMetadata, structuredData?: unknown): string {
  // 본문은 공개 여부를 확인한 메타데이터만 사용한다. 원본 문서·비공개 필드는 전달받지 않는다.
  const heading = metadata.title.replace(/ · 툰스튜디오$/u, "");
  const details = metadata.details?.filter(({ value }) => value.trim()) ?? [];
  const image = safePublicImage(metadata.image);
  const body = `<main>
      <h1>${escapeHtml(heading)}</h1>
      <p>${escapeHtml(metadata.description)}</p>
      ${details.length ? `<dl>${details.map(({ label, value }) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join("")}</dl>` : ""}
      ${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(metadata.imageAlt)}" />` : ""}
      ${metadata.url ? `<p><a href="${escapeHtml(metadata.url)}">툰스튜디오에서 보기</a></p>` : ""}
    </main>`;
  const jsonLd = structuredData === undefined
    ? ""
    : `<script type="application/ld+json">${JSON.stringify(structuredData).replace(/</gu, "\\u003c")}</script>`;
  return `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(metadata.title)}</title>
    <meta name="description" content="${escapeHtml(metadata.description)}" />
    ${metadata.robots ? `<meta name="robots" content="${escapeHtml(metadata.robots)}" />` : ""}
    ${metadata.url ? `<link rel="canonical" href="${escapeHtml(metadata.url)}" />` : ""}
    <meta property="og:type" content="${escapeHtml(metadata.type)}" />
    <meta property="og:site_name" content="툰스튜디오" />
    <meta property="og:title" content="${escapeHtml(metadata.title)}" />
    <meta property="og:description" content="${escapeHtml(metadata.description)}" />
    ${image ? `<meta property="og:image" content="${escapeHtml(image)}" />` : ""}
    <meta property="og:image:alt" content="${escapeHtml(metadata.imageAlt)}" />
    ${metadata.url ? `<meta property="og:url" content="${escapeHtml(metadata.url)}" />` : ""}
    <meta property="og:locale" content="ko_KR" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(metadata.title)}" />
    <meta name="twitter:description" content="${escapeHtml(metadata.description)}" />
    ${image ? `<meta name="twitter:image" content="${escapeHtml(image)}" />` : ""}
    ${jsonLd}
  </head>
  <body>${body}</body>
</html>`;
}

function safePublicImage(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function unavailablePage(status: 404 | 503): OgPageResult {
  const temporary = status === 503;
  return {
    status,
    html: renderHtml({
      title: temporary ? "페이지를 잠시 불러올 수 없어요 · 툰스튜디오" : "페이지를 찾을 수 없어요 · 툰스튜디오",
      description: temporary ? "잠시 후 다시 확인해 주세요." : "요청한 공개 페이지를 찾을 수 없습니다.",
      url: "",
      image: "",
      imageAlt: "",
      type: "website",
      robots: NOINDEX_PRIVATE_ROBOTS,
    }),
    cacheControl: "no-store",
    robots: NOINDEX_PRIVATE_ROBOTS,
    source: "fallback",
  };
}

function siteMetadata(origin: string): PageMetadata {
  return {
    title: "툰스튜디오 · 웹툰을 그리는 전문 작업실",
    description:
      "한 획에서 한 편의 웹툰까지. 펜선과 채색, 컷·말풍선·페이지 구성을 연결하는 브라우저 웹툰 드로잉 툴, 툰스튜디오.",
    url: `${origin}/`,
    image: `${origin}/brand/toonstudio-og.png`,
    imageAlt: "툰스튜디오, 웹툰 작가의 전문 드로잉 작업실",
    type: "website",
  };
}

function validTitleMetadata(value: unknown): value is TitleMetadata {
  return Boolean(
    value
      && typeof value === "object"
      && typeof (value as { title?: unknown }).title === "string"
      && (value as { title: string }).title.trim(),
  );
}

function validMarketplaceMetadata(value: unknown): value is MarketplaceMetadata {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const publisher = record.publisher;
  return Boolean(
    typeof record.id === "string"
      && typeof record.name === "string"
      && typeof record.kind === "string"
      && Object.hasOwn(MARKET_KIND_LABEL, record.kind)
      && publisher
      && typeof publisher === "object"
      && typeof (publisher as Record<string, unknown>).name === "string",
  );
}

function titleImage(coverImage: unknown, origin: string): string {
  const value = publicShareImageUrl(cleanText(coverImage, 2_048));
  return value ? new URL(value, origin).toString() : `${origin}/og-web.png`;
}

function marketLicenseUrl(license: string | undefined, origin: string): string {
  if (license === "cc0-1.0") return "https://creativecommons.org/publicdomain/zero/1.0/";
  if (license === "cc-by-4.0") return "https://creativecommons.org/licenses/by/4.0/";
  if (license === "cc-by-nc-4.0") return "https://creativecommons.org/licenses/by-nc/4.0/";
  return `${origin}/terms`;
}

function renderMarketLanding(origin: string, marketPage: string): OgPageResult {
  const isBrowse = marketPage === "browse";
  const title = isBrowse ? "마켓 탐색 · 툰스튜디오" : "창작 마켓 · 툰스튜디오";
  const description = isBrowse
    ? "웹툰 제작에 필요한 브러시, 팔레트, 필터, 장면 템플릿, 3D 프리셋과 소재를 종류와 사용권으로 찾아보세요."
    : "브러시, 팔레트, 필터, 장면 템플릿, 3D 프리셋과 소재를 살펴보고 ToonStudio에서 바로 활용하세요.";
  const url = `${origin}${isBrowse ? "/market/browse" : "/market"}`;
  const metadata: PageMetadata = {
    title,
    description,
    url,
    image: `${origin}/og-web.png`,
    imageAlt: "툰스튜디오 창작 마켓",
    type: "website",
  };
  return {
    status: 200,
    html: renderHtml(metadata, {
      "@context": "https://schema.org",
      "@type": isBrowse ? "SearchResultsPage" : "CollectionPage",
      name: title.replace(" · 툰스튜디오", ""),
      description,
      url,
      isPartOf: {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        name: "툰스튜디오",
        url: `${origin}/`,
      },
    }),
    cacheControl: "public, max-age=300, s-maxage=86400",
    source: "market",
  };
}

async function renderMarketResource(
  origin: string,
  identifier: string,
  reader: OgReaders["readMarketResource"],
): Promise<OgPageResult> {
  let resource: MarketplaceMetadata | null = null;
  if (MARKET_RESOURCE_ID_PATTERN.test(identifier) && reader) {
    const candidate = await readPublicOgMetadata(reader, identifier);
    resource = validMarketplaceMetadata(candidate) ? candidate : null;
  }
  if (!resource) return unavailablePage(404);

  const name = cleanText(resource.name, 80);
  const publisher = cleanText(resource.publisher.name, 120);
  const kind = MARKET_KIND_LABEL[resource.kind];
  const description = cleanText(resource.description, 160)
    || `${name}의 구성, 사용권, 호환성과 Studio 적용 방법을 확인하세요.`;
  const fullDescription = `${publisher} · ${kind} · 무료 공유 — ${description}`.slice(0, 200);
  const url = `${origin}/market/resource/${encodeURIComponent(identifier)}`;
  const metadata: PageMetadata = {
    title: `${name} · 툰스튜디오`,
    description: fullDescription,
    url,
    image: `${origin}/og-web.png`,
    imageAlt: `${name} 창작 리소스`,
    type: "article",
    details: [
      { label: "종류", value: kind },
      { label: "제작자", value: publisher },
      { label: "사용권", value: cleanText(resource.license, 80) },
      { label: "버전", value: cleanText(resource.resourceVersion, 40) },
    ],
  };
  const tags = Array.isArray(resource.tags)
    ? resource.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 8)
    : [];
  return {
    status: 200,
    html: renderHtml(metadata, {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "CreativeWork",
          "@id": `${url}#resource`,
          name,
          description,
          url,
          version: cleanText(resource.resourceVersion, 40) || undefined,
          author: { "@type": "Person", name: publisher },
          publisher: { "@type": "Person", name: publisher },
          datePublished: cleanText(resource.createdAt, 40) || undefined,
          dateModified: cleanText(resource.updatedAt, 40) || undefined,
          license: marketLicenseUrl(resource.license, origin),
          isAccessibleForFree: true,
          keywords: tags.length > 0 ? tags.join(", ") : undefined,
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: "창작 마켓",
              item: `${origin}/market`,
            },
            {
              "@type": "ListItem",
              position: 2,
              name,
              item: url,
            },
          ],
        },
      ],
    }),
    cacheControl: "no-store",
    source: "market-resource",
  };
}

async function renderTitle(
  origin: string,
  slug: string,
  reader: NonNullable<OgReaders["readTitle"]>,
): Promise<OgPageResult> {
  const candidate = await readPublicOgMetadata(reader, slug);
  const title = validTitleMetadata(candidate) ? candidate : null;
  if (!title) return unavailablePage(404);

  const synopsis = cleanText(title.synopsis, 160)
    || `툰스튜디오에서 ${title.title}의 평점, 연재 플랫폼, 가격을 확인하세요.`;
  const subheading = [
    cleanText(title.author, 120),
    ...(Array.isArray(title.genres)
      ? title.genres.filter((genre): genre is string => typeof genre === "string").slice(0, 2)
      : []),
  ].filter(Boolean).join(" · ");
  const description = subheading ? `${subheading} — ${synopsis}` : synopsis;
  // 먼저 실제 판본을 조회한 다음 검색용 대표 주소만 웹과 동일하게 맞춘다.
  const canonicalSlug = canonicalCatalogSlug(canonicalTitleSlug(title.slug) ?? slug);
  const url = `${origin}/title/${encodeURIComponent(canonicalSlug)}`;
  // HTML만 받는 크롤러에게도 작품 상세 화면과 같은 성인물 색인 제외 정책을 적용한다.
  const robots = title.ageRating === "19" ? NOINDEX_PRIVATE_ROBOTS : undefined;
  const image = titleImage(title.coverImage, origin);
  const ratingCount = Number(title.stats?.ratingCount) || 0;
  const ratingValue = Number(title.stats?.ratingAvg) || 0;
  const work: Record<string, unknown> = {
    "@type": "Book",
    "@id": `${url}#work`,
    name: title.title,
    url,
    inLanguage: "ko",
  };
  if (title.author) work.author = { "@type": "Person", name: title.author };
  if (description) work.description = description;
  if (image) work.image = image;
  if (Array.isArray(title.genres) && title.genres.length > 0) work.genre = title.genres;
  if (title.releaseYear) work.datePublished = String(title.releaseYear);
  if (ratingCount > 0 && ratingValue > 0) {
    work.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Math.round(ratingValue * 10) / 10,
      ratingCount,
      bestRating: 5,
      worstRating: 1,
    };
  }
  return {
    status: 200,
    html: renderHtml({
      title: `${title.title} · 툰스튜디오`,
      description,
      url,
      image,
      imageAlt: `${title.title} 작품 표지`,
      type: "book",
      robots,
      details: [
        { label: "작가", value: cleanText(title.author, 120) },
        { label: "장르", value: Array.isArray(title.genres) ? title.genres.filter((genre): genre is string => typeof genre === "string").slice(0, 8).map((genre) => cleanText(genre, 40)).join(" · ") : "" },
        { label: "공개 연도", value: title.releaseYear ? String(title.releaseYear) : "" },
        { label: "평점", value: ratingCount > 0 && ratingValue > 0 ? `${Math.round(ratingValue * 10) / 10} / 5 (${ratingCount}명 참여)` : "" },
      ],
    }, {
      "@context": "https://schema.org",
      "@graph": [
        work,
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "홈", item: `${origin}/` },
            { "@type": "ListItem", position: 2, name: title.title, item: url },
          ],
        },
      ],
    }),
    cacheControl: "public, max-age=300, s-maxage=86400",
    ...(robots ? { robots } : {}),
    source: "title",
  };
}

export function isCrawlerUserAgent(userAgent: string | undefined): boolean {
  return CRAWLER_USER_AGENT_PATTERN.test(userAgent ?? "");
}

export async function renderOgPage(input: OgPageInput = {}): Promise<OgPageResult> {
  const host = canonicalHost(input.canonicalHost);
  const origin = `https://${host}`;
  const query = input.query ?? {};

  if (!isCrawlerUserAgent(input.userAgent)) {
    return {
      status: 200,
      html: renderHtml(siteMetadata(origin)),
      cacheControl: "no-store",
      source: "site",
    };
  }

  try {
    return await renderCrawlerPage(origin, query, input.readers ?? {});
  } catch (error) {
    if (error instanceof PublicOgReadUnavailable) return unavailablePage(503);
    throw error;
  }
}

async function renderCrawlerPage(origin: string, query: OgQuery, readers: OgReaders): Promise<OgPageResult> {
  const marketPage = cleanText(query.marketPage, 16);
  if (marketPage === "home" || marketPage === "browse") {
    return renderMarketLanding(origin, marketPage);
  }

  if (Object.hasOwn(query, "marketResourceId")) {
    return renderMarketResource(
      origin,
      queryValue(query.marketResourceId),
      readers.readMarketResource,
    );
  }

  if (Object.hasOwn(query, "publicPath")) {
    const rawPath = queryValue(query.publicPath);
    const publicPage = await resolvePublicOgPage(origin, rawPath, {
      readAuthor: readers.readAuthor ?? readers.readCatalogAuthor,
      readCreatorProfile: readers.readCreatorProfile,
      readCreatorWork: readers.readCreatorWork,
      readCreatorSeries: readers.readCreatorSeries,
      readCommunityPost: readers.readCommunityPost,
      readCommunityCafe: readers.readCommunityCafe,
      readCollaboration: readers.readCollaboration ?? readers.readCollaborationPost,
      readPromotion: readers.readPromotion ?? readers.readPromotionPost,
    });
    if (publicPage) {
      return {
        status: 200,
        html: renderHtml(publicPage.metadata, publicPage.structuredData),
        cacheControl: publicPage.cacheControl,
        source: "public",
      };
    }
    return unavailablePage(404);
  }

  const publicShare = await resolvePublicShareOg({
    origin,
    query,
    readers,
  });
  if (publicShare.status === "resolved") {
    return {
      status: 200,
      html: renderHtml(publicShare.metadata, publicShare.structuredData),
      cacheControl: publicShare.cacheControl,
      source: publicShare.source,
    };
  }
  if (publicShare.status === "fallback" || !Object.hasOwn(query, "slug")) {
    return unavailablePage(404);
  }

  // Nest가 이미 파싱한 query를 재디코딩하면 이름의 '%' 또는 '%20'이 바뀐다.
  const slug = canonicalTitleSlug(queryValue(query.slug));
  if (!slug) return unavailablePage(404);
  const readTitle = readers.readTitle ?? ((identifier: string) => {
    assertPublicOgCatalogReady();
    return getTitle(identifier) ?? null;
  });
  return renderTitle(origin, slug, readTitle);
}
