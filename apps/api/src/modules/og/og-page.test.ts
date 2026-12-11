import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpException, NotFoundException } from "@nestjs/common";

import { allTitles, getCatalogState, replaceCatalogData, resetCatalogToEmpty } from "../../../../../packages/core/src/catalog";

import { renderOgPage } from "./og-page";

const RESOURCE_ID = "123e4567-e89b-42d3-a456-426614174000";
const crawler = "Googlebot/2.1";

function lastJsonLd(html: string): Record<string, unknown> {
  const openingTag = '<script type="application/ld+json">';
  const start = html.lastIndexOf(openingTag);
  if (start < 0) throw new Error("rendered page has no JSON-LD script");
  const contentStart = start + openingTag.length;
  const end = html.indexOf("</script>", contentStart);
  if (end < 0) throw new Error("rendered JSON-LD script is not closed");
  return JSON.parse(html.slice(contentStart, end)) as Record<string, unknown>;
}

function bodyHtml(html: string): string {
  return html.slice(html.indexOf("<body>"), html.indexOf("</body>") + "</body>".length);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("provider-neutral OG rendering", () => {
  it("keeps ordinary browsers on a no-store shell without metadata reads", async () => {
    const readTitle = vi.fn();
    const readMarketResource = vi.fn();
    const result = await renderOgPage({
      query: { slug: "test" },
      userAgent: "Mozilla/5.0",
      readers: { readTitle, readMarketResource },
    });

    expect(result.source).toBe("site");
    expect(result.cacheControl).toBe("no-store");
    expect(result.html).toContain("<!doctype html>");
    expect(readTitle).not.toHaveBeenCalled();
    expect(readMarketResource).not.toHaveBeenCalled();
  });

  it("renders canonical title metadata without trusting request hosts or using HTTP", async () => {
    const fetch = vi.fn(() => { throw new Error("OG rendering must not call HTTP"); });
    vi.stubGlobal("fetch", fetch);
    const readTitle = vi.fn().mockResolvedValue({
      title: "테스트 웹툰",
      synopsis: "재미있는 웹툰 설명",
      coverImage: "/covers/test.png",
      author: "작가A",
      genres: ["일상", "개그"],
      releaseYear: 2025,
      stats: { ratingCount: 150, ratingAvg: 4.8 },
    });

    const result = await renderOgPage({
      query: { slug: "test-webtoon" },
      userAgent: "facebookexternalhit/1.1",
      canonicalHost: "test-canonical.com",
      readers: { readTitle },
    });

    expect(readTitle).toHaveBeenCalledExactlyOnceWith("test-webtoon");
    expect(fetch).not.toHaveBeenCalled();
    expect(result.cacheControl).toBe("public, max-age=300, s-maxage=86400");
    expect(result.html).toContain("<title>테스트 웹툰 · 툰스튜디오</title>");
    expect(result.html).toContain('content="작가A · 일상 · 개그 — 재미있는 웹툰 설명"');
    expect(result.html).toContain('href="https://test-canonical.com/title/test-webtoon"');
    expect(result.html).toContain('content="https://test-canonical.com/covers/test.png"');
    const graph = lastJsonLd(result.html)["@graph"] as Array<Record<string, unknown>>;
    expect(graph[0]).toMatchObject({
      "@type": "Book",
      name: "테스트 웹툰",
      author: { name: "작가A" },
      aggregateRating: { ratingValue: 4.8, ratingCount: 150 },
    });
  });

  it("falls back to the production canonical host for invalid configuration", async () => {
    const result = await renderOgPage({
      query: { slug: "canonical-probe" },
      userAgent: crawler,
      canonicalHost: "https://attacker.invalid/path",
      readers: { readTitle: () => ({ title: "Canonical" }) },
    });

    expect(result.html).toContain(
      'href="https://www.toonstudio.cloud/title/canonical-probe"',
    );
    expect(result.html).not.toContain("attacker.invalid");
  });

  it("성인 등급 작품의 크롤러 HTML에 상세 화면과 같은 색인 제외 정책을 전달한다", async () => {
    const result = await renderOgPage({
      query: { slug: "adult-title" },
      userAgent: crawler,
      readers: { readTitle: () => ({ title: "성인 등급 작품", ageRating: "19" }) },
    });

    expect(result.source).toBe("title");
    expect(result.robots).toBe("noindex,nofollow,noarchive");
    expect(result.html).toContain('<meta name="robots" content="noindex,nofollow,noarchive" />');
    expect(result.html).toContain('href="https://www.toonstudio.cloud/title/adult-title"');
    expect(result.cacheControl).toBe("public, max-age=300, s-maxage=86400");
  });

  it.each([undefined, "all", "12", "15"])("일반 작품의 등급 %j에는 색인 제외를 추가하지 않는다", async (ageRating) => {
    const result = await renderOgPage({
      query: { slug: "public-title" },
      userAgent: crawler,
      readers: { readTitle: () => ({ title: "공개 작품", ageRating }) },
    });

    expect(result.source).toBe("title");
    expect(result.robots).toBeUndefined();
    expect(result.html).not.toContain('name="robots"');
    expect(result.html).toContain('href="https://www.toonstudio.cloud/title/public-title"');
  });

  it("escapes marketplace metadata and rechecks mutable visibility", async () => {
    const readMarketResource = vi.fn()
      .mockResolvedValueOnce({
        id: RESOURCE_ID,
        name: "먹선 </script><script>alert(1)</script>",
        description: "웹툰 펜선용 브러시",
        kind: "brush",
        resourceVersion: "1.2.0",
        license: "cc-by-4.0",
        tags: ["잉크", "선화"],
        publisher: { name: "김작가" },
        createdAt: "2026-08-20T00:00:00.000Z",
        updatedAt: "2026-08-30T00:00:00.000Z",
      })
      .mockRejectedValueOnce(new NotFoundException("not public"));
    const input = {
      query: { marketResourceId: RESOURCE_ID },
      userAgent: "Twitterbot",
      canonicalHost: "test-canonical.com",
      readers: { readMarketResource },
    } as const;

    const visible = await renderOgPage(input);
    const hidden = await renderOgPage(input);

    expect(readMarketResource).toHaveBeenCalledTimes(2);
    expect(visible.cacheControl).toBe("no-store");
    expect(visible.html).toContain("먹선 &lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(visible.html).not.toContain("</script><script>alert(1)</script>");
    const graph = lastJsonLd(visible.html)["@graph"] as Array<Record<string, unknown>>;
    expect(graph[0]).toMatchObject({
      "@type": "CreativeWork",
      version: "1.2.0",
      isAccessibleForFree: true,
      author: { "@type": "Person", name: "김작가" },
      license: "https://creativecommons.org/licenses/by/4.0/",
    });
    expect(hidden.source).toBe("fallback");
    expect(hidden.status).toBe(404);
    expect(hidden.html).not.toContain("김작가");
  });

  it("renders cacheable marketplace discovery metadata without readers", async () => {
    const result = await renderOgPage({
      query: { marketPage: "browse" },
      userAgent: crawler,
      canonicalHost: "test-canonical.com",
    });

    expect(result.source).toBe("market");
    expect(result.cacheControl).toBe("public, max-age=300, s-maxage=86400");
    expect(result.html).toContain("<title>마켓 탐색 · 툰스튜디오</title>");
    expect(result.html).toContain('href="https://test-canonical.com/market/browse"');
    expect(result.html).toContain('"@type":"SearchResultsPage"');
  });

  it("renders crawler metadata for static public share pages", async () => {
    const readCreatorWork = vi.fn();
    const result = await renderOgPage({
      query: { publicPath: "/ranking" },
      userAgent: "KAKAOTALK-scrap/1.0",
      canonicalHost: "test-canonical.com",
      readers: { readCreatorWork },
    });

    expect(result.source).toBe("public");
    expect(result.cacheControl).toBe("public, max-age=300, s-maxage=86400");
    expect(result.html).toContain("툰스튜디오 통합 랭킹");
    expect(result.html).toContain('href="https://test-canonical.com/ranking"');
    expect(readCreatorWork).not.toHaveBeenCalled();
  });

  it("renders a public creator work and normalizes showcase aliases", async () => {
    const readCreatorWork = vi.fn().mockResolvedValue({
      id: "work-1",
      title: "공개 작품",
      description: "작품 설명",
      status: "published",
      cover: "/covers/work-1.png",
      author: { id: "author-1", name: "김작가" },
      doc: { publication: { visibility: "unlisted", socialTitle: "공유 제목" } },
    });
    const result = await renderOgPage({
      query: { publicPath: "/showcase/work/work-1" },
      userAgent: "facebookexternalhit/1.1",
      canonicalHost: "test-canonical.com",
      readers: { readCreatorWork },
    });

    expect(readCreatorWork).toHaveBeenCalledExactlyOnceWith("work-1");
    expect(result.source).toBe("public");
    expect(result.cacheControl).toBe("no-store");
    expect(result.html).toContain("공유 제목 · 툰스튜디오");
    expect(result.html).toContain('href="https://test-canonical.com/create/work-1"');
    expect(result.html).toContain("https://test-canonical.com/covers/work-1.png");
  });

  it.each([
    {
      publicPath: "/author/%EA%B9%80%EC%9E%91%EA%B0%80",
      readerName: "readAuthor",
      value: {
        author: "김작가",
        genres: ["판타지", "드라마"],
        works: [{ coverImage: "/covers/author.png" }],
      },
      expected: "김작가 작가",
      canonicalPath: "/author/%EA%B9%80%EC%9E%91%EA%B0%80",
    },
    {
      publicPath: "/u/creator-1",
      readerName: "readCreatorProfile",
      value: { id: "creator-1", name: "희준", bio: "웹툰 창작자", avatar: "/avatars/creator.png" },
      expected: "희준 창작자 프로필",
      canonicalPath: "/u/creator-1",
    },
    {
      publicPath: "/create/series/series-1",
      readerName: "readCreatorSeries",
      value: {
        id: "series-1",
        title: "연재 작품",
        description: "공개 연재 소개",
        author: { name: "시리즈 작가" },
        episodeList: [{ id: "episode-1", status: "published" }],
      },
      expected: "연재 작품",
      canonicalPath: "/create/series/series-1",
    },
    {
      publicPath: "/community/post/post-1",
      readerName: "readCommunityPost",
      value: { id: "post-1", title: "공개 토론", text: "함께 이야기해요", scope: "title" },
      expected: "공개 토론",
      canonicalPath: "/community/post/post-1",
    },
    {
      publicPath: "/community/cafes/open-cafe",
      readerName: "readCommunityCafe",
      value: { id: "cafe-1", name: "공개 카페", description: "누구나 읽는 카페", visibility: "public", status: "active" },
      expected: "공개 카페",
      canonicalPath: "/community/cafes/open-cafe",
    },
    {
      publicPath: "/collaborate/job-1",
      readerName: "readCollaboration",
      value: { id: "job-1", title: "배경 작가 모집", role: "background", hidden: false, status: "open", expired: false, details: { description: "함께 제작해요" } },
      expected: "배경 작가 모집",
      canonicalPath: "/collaborate/job-1",
    },
    {
      publicPath: "/community/promote/promo-1",
      readerName: "readPromotion",
      value: { post: { id: "promo-1", title: "신작 소개", seriesTitle: "별의 거리", description: "공개 홍보", hidden: false, archived: false, cover: "/covers/promo.png" } },
      expected: "신작 소개 · 별의 거리",
      canonicalPath: "/community/promote/promo-1",
    },
  ] as const)(
    "renders durable public metadata for $publicPath",
    async ({ publicPath, readerName, value, expected, canonicalPath }) => {
      const reader = vi.fn().mockResolvedValue(value);
      const readers = { [readerName]: reader } as NonNullable<
        NonNullable<Parameters<typeof renderOgPage>[0]>["readers"]
      >;
      const result = await renderOgPage({
        query: { publicPath },
        userAgent: crawler,
        canonicalHost: "test-canonical.com",
        readers,
      });

      expect(reader).toHaveBeenCalledOnce();
      expect(result.source).toBe("public");
      expect(result.html).toContain(expected);
      expect(result.html).toContain(`href="https://test-canonical.com${canonicalPath}"`);
    },
  );

  it("renders the public pencafe route without inventing private source data", async () => {
    const result = await renderOgPage({
      query: { publicPath: "/pencafe/%EB%B2%88%EC%97%AD%EC%9E%90" },
      userAgent: crawler,
      canonicalHost: "test-canonical.com",
    });

    expect(result.source).toBe("public");
    expect(result.cacheControl).toBe("public, max-age=300, s-maxage=86400");
    expect(result.html).toContain("번역자 펜카페");
    expect(result.html).toContain(
      'href="https://test-canonical.com/pencafe/%EB%B2%88%EC%97%AD%EC%9E%90"',
    );
  });

  it("rejects editor and moderation aliases before public readers run", async () => {
    const readCollaboration = vi.fn();
    const readPromotion = vi.fn();
    for (const publicPath of [
      "/collaborate/new",
      "/collaborate/moderation",
      "/community/promote/new",
      "/community/promote/moderation",
    ]) {
      const result = await renderOgPage({
        query: { publicPath },
        userAgent: crawler,
        readers: { readCollaboration, readPromotion },
      });
      expect(result.source).toBe("fallback");
      expect(result.status).toBe(404);
      expect(result.cacheControl).toBe("no-store");
    }
    expect(readCollaboration).not.toHaveBeenCalled();
    expect(readPromotion).not.toHaveBeenCalled();
  });

  it.each([
    ["/create/private-work", "readCreatorWork", { title: "비공개 작품", status: "published", doc: { publication: { visibility: "private" } } }],
    ["/community/post/cafe-post", "readCommunityPost", { title: "카페 전용 글", scope: "cafe", text: "비공개" }],
    ["/community/cafes/private-cafe", "readCommunityCafe", { name: "비공개 카페", visibility: "private", status: "active" }],
    ["/collaborate/closed", "readCollaboration", { title: "마감 공고", hidden: false, status: "closed", expired: false }],
    ["/community/promote/hidden", "readPromotion", { post: { title: "숨김 홍보", hidden: true, archived: false } }],
  ] as const)("does not leak non-shareable metadata for %s", async (publicPath, readerName, value) => {
    const reader = vi.fn().mockResolvedValue(value);
    const result = await renderOgPage({
      query: { publicPath },
      userAgent: crawler,
      readers: { [readerName]: reader },
    });

    expect(reader).toHaveBeenCalledOnce();
    expect(result.source).toBe("fallback");
    expect(result.status).toBe(404);
    expect(result.cacheControl).toBe("no-store");
    expect(result.html).not.toContain("비공개 작품");
    expect(result.html).not.toContain("카페 전용 글");
    expect(result.html).not.toContain("비공개 카페");
    expect(result.html).not.toContain("마감 공고");
    expect(result.html).not.toContain("숨김 홍보");
  });

  it.each(["../../metadata", `${RESOURCE_ID}\n`, ""])(
    "rejects malformed marketplace identifiers before the reader: %j",
    async (identifier) => {
      const readMarketResource = vi.fn();
      const result = await renderOgPage({
        query: { marketResourceId: identifier },
        userAgent: crawler,
        readers: { readMarketResource },
      });

      expect(readMarketResource).not.toHaveBeenCalled();
      expect(result.source).toBe("fallback");
      expect(result.status).toBe(404);
      expect(result.cacheControl).toBe("no-store");
    },
  );
});

describe("검색 크롤러의 본문과 HTTP 색인 계약", () => {
  it.each(["Googlebot/2.1", "Mozilla/5.0 (compatible; Google-InspectionTool/1.0)"])(
    "%s에 공개 작품의 제목·설명·표지·사실을 HTML 본문으로 제공한다",
    async (userAgent) => {
      const result = await renderOgPage({
        query: { slug: "public-work" },
        userAgent,
        readers: {
          readTitle: () => ({
            title: "별을 그리는 사람",
            synopsis: "작가가 작은 마을에서 만난 이야기를 그립니다.",
            coverImage: "/covers/public-work.png",
            author: "김 & 별",
            genres: ["일상", "드라마"],
            releaseYear: 2026,
            stats: { ratingAvg: 4.8, ratingCount: 120 },
          }),
        },
      });

      const body = bodyHtml(result.html);
      expect(result.status).toBe(200);
      expect(body).toContain("<main>");
      expect(body).toContain("<h1>별을 그리는 사람</h1>");
      expect(body).toContain("작가가 작은 마을에서 만난 이야기를 그립니다.");
      expect(body).toContain("<dt>작가</dt><dd>김 &amp; 별</dd>");
      expect(body).toContain("<dt>평점</dt><dd>4.8 / 5 (120명 참여)</dd>");
      expect(body).toContain('src="https://www.toonstudio.cloud/covers/public-work.png"');
      expect(body).toContain('href="https://www.toonstudio.cloud/title/public-work"');
    },
  );

  it.each([
    { query: { staticPage: "ranking" }, expected: "웹툰·웹소설 랭킹" },
    { query: { publicPath: "/ranking" }, expected: "툰스튜디오 통합 랭킹" },
    { query: { marketPage: "browse" }, expected: "마켓 탐색" },
    { query: { authorName: "넥스트북 살롱" }, expected: "넥스트북 살롱 작가" },
  ])("공개 허브와 작가 $expected의 본문을 비워 두지 않는다", async ({ query, expected }) => {
    const result = await renderOgPage({
      query,
      userAgent: crawler,
      readers: { readCatalogAuthor: () => ({ author: "넥스트북 살롱", works: [{ title: "작품" }] }) },
    });
    expect(result.status).toBe(200);
    expect(bodyHtml(result.html)).toContain(`<h1>${expected}</h1>`);
    expect(bodyHtml(result.html)).toMatch(/<p>[^<]+<\/p>/u);
  });

  it("본문의 사용자 텍스트와 이미지 속성으로 HTML을 주입할 수 없다", async () => {
    const result = await renderOgPage({
      query: { slug: "escaped-work" },
      userAgent: crawler,
      readers: {
        readTitle: () => ({
          title: '<img src=x onerror="alert(1)">',
          synopsis: "</p><script>alert(2)</script>",
          author: "</dd><iframe src=https://example.test>",
          coverImage: 'https://images.example.test/cover.png?q=" onerror="alert(3)',
        }),
      },
    });
    const body = bodyHtml(result.html);
    expect(body).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(body).toContain("&lt;/p&gt;&lt;script&gt;alert(2)&lt;/script&gt;");
    expect(body).not.toContain("<script>");
    expect(body).not.toContain("<iframe");
    expect(body).not.toContain('" onerror="');
    expect(body).not.toContain("<img src=x");
  });

  it.each(["javascript:alert(1)", "//untrusted.example/cover.png", "https://user:password@example.test/cover.png"])(
    "허용되지 않은 표지 URL %s는 공개 이미지로 대체한다",
    async (coverImage) => {
      const result = await renderOgPage({
        query: { slug: "safe-cover" },
        userAgent: crawler,
        readers: { readTitle: () => ({ title: "공개 작품", coverImage }) },
      });
      expect(bodyHtml(result.html)).toContain('src="https://www.toonstudio.cloud/og-web.png"');
      expect(result.html).not.toContain(coverImage);
    },
  );

  it.each(["mb-C000079357", "mb-C000079359"])("판본 %s을 조회하되 검색 표준과 구조화 데이터는 대표작에 맞춘다", async (slug) => {
    const readTitle = vi.fn().mockResolvedValue({ slug, title: "선택한 판본", synopsis: "이 판본의 소개" });
    const page = await renderOgPage({ userAgent: crawler, query: { slug }, readers: { readTitle } });
    expect(readTitle).toHaveBeenCalledExactlyOnceWith(slug);
    expect(page.status).toBe(200);
    expect(bodyHtml(page.html)).toContain("이 판본의 소개");
    const url = "https://www.toonstudio.cloud/title/rd-505107661";
    expect(page.html).toContain(`rel="canonical" href="${url}"`);
    expect(page.html).toContain(`property="og:url" content="${url}"`);
    expect(page.html).toContain(`"@id":"${url}#work"`);
  });

  it("작품 ID 별칭으로 접근해도 카탈로그의 실제 slug를 표준 주소로 쓴다", async () => {
    const result = await renderOgPage({
      query: { slug: "internal-id" },
      userAgent: crawler,
      readers: { readTitle: () => ({ title: "원문 작품", slug: "canonical-work" }) },
    });
    expect(result.html).toContain('<link rel="canonical" href="https://www.toonstudio.cloud/title/canonical-work"');
    expect(result.html).toContain('"@id":"https://www.toonstudio.cloud/title/canonical-work#work"');
    expect(result.html).not.toContain("/title/internal-id");
  });

  it.each(["한글 100% & 이야기", "작품%20원문"])("이미 디코딩된 작품 식별자 %s를 다시 디코딩하지 않는다", async (slug) => {
    const readTitle = vi.fn().mockResolvedValue({ title: "공개 작품", slug });
    const result = await renderOgPage({ query: { slug }, userAgent: crawler, readers: { readTitle } });
    expect(readTitle).toHaveBeenCalledExactlyOnceWith(slug);
    expect(result.status).toBe(200);
    expect(result.html).toContain(`href="https://www.toonstudio.cloud/title/${encodeURIComponent(slug)}"`);
  });

  it("작가 query의 퍼센트 문자열도 원문으로 조회한다", async () => {
    const name = "작가%20원문";
    const readCatalogAuthor = vi.fn().mockResolvedValue({ author: name, works: [{}] });
    const result = await renderOgPage({ query: { authorName: name }, userAgent: crawler, readers: { readCatalogAuthor } });
    expect(readCatalogAuthor).toHaveBeenCalledExactlyOnceWith(name);
    expect(result.html).toContain(`href="https://www.toonstudio.cloud/author/${encodeURIComponent(name)}"`);
  });

  it.each(["", ".", "..", "../private", "nested/path", "control\u0000", "\\host", "\ud800"])(
    "잘못된 작품 식별자 %j는 조회 전에 404로 닫는다",
    async (slug) => {
      const readTitle = vi.fn();
      const result = await renderOgPage({ query: { slug }, userAgent: crawler, readers: { readTitle } });
      expect(result.status).toBe(404);
      expect(readTitle).not.toHaveBeenCalled();
      expect(result.html).not.toContain('rel="canonical"');
    },
  );

  it("없는 작품은 홈으로 canonical을 바꾸는 성공 응답 대신 색인 불가 404를 반환한다", async () => {
    const result = await renderOgPage({
      query: { slug: "missing-work" }, userAgent: crawler, readers: { readTitle: () => null },
    });
    expect(result).toMatchObject({ status: 404, source: "fallback", cacheControl: "no-store", robots: "noindex,nofollow,noarchive" });
    expect(result.html).not.toContain('rel="canonical"');
    expect(result.html).not.toContain('property="og:url"');
    expect(bodyHtml(result.html)).toContain("요청한 공개 페이지를 찾을 수 없습니다.");
  });

  it("비공개·인증 필요·미존재 항목은 구별할 수 없는 404 본문을 반환한다", async () => {
    const responses = await Promise.all([null, 401, 403, 404, 410].map(async (status) => renderOgPage({
      query: { marketResourceId: RESOURCE_ID },
      userAgent: crawler,
      readers: { readMarketResource: () => {
        if (status !== null) throw new HttpException("숨긴 리소스의 내부 사유", status);
        return null;
      } },
    })));
    for (const result of responses) {
      expect(result).toEqual(responses[0]);
      expect(result.status).toBe(404);
      expect(result.html).not.toContain("내부 사유");
    }
  });

  it.each([
    { query: { slug: "title" }, readerName: "readTitle" },
    { query: { marketResourceId: RESOURCE_ID }, readerName: "readMarketResource" },
    { query: { authorName: "작가" }, readerName: "readCatalogAuthor" },
    { query: { publicPath: "/author/author" }, readerName: "readAuthor" },
  ] as const)("$readerName 조회 장애는 미존재로 숨기지 않고 503으로 전달한다", async ({ query, readerName }) => {
    const reader = vi.fn().mockRejectedValue(new Error("internal reader failure"));
    const result = await renderOgPage({ query, userAgent: crawler, readers: { [readerName]: reader } });
    expect(reader).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: 503, cacheControl: "no-store", robots: "noindex,nofollow,noarchive" });
    expect(result.html).not.toContain("internal reader failure");
    expect(result.html).not.toContain('rel="canonical"');
    expect(bodyHtml(result.html)).toContain("잠시 후 다시 확인해 주세요.");
  });

  it("카탈로그 준비 전은 503이고 준비된 스냅샷의 없는 작품만 404다", async () => {
    const previousTitles = [...allTitles()];
    const previousState = getCatalogState();
    try {
      resetCatalogToEmpty();
      const waiting = await renderOgPage({ query: { slug: "missing" }, userAgent: crawler });
      expect(waiting.status).toBe(503);
      replaceCatalogData([], { source: "file-snapshot" });
      const absent = await renderOgPage({ query: { slug: "missing" }, userAgent: crawler });
      expect(absent.status).toBe(404);
    } finally {
      replaceCatalogData(previousTitles, previousState);
    }
  });
});
