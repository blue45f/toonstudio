const CRAWLER_USER_AGENT_PATTERN =
  /bot|crawl|spider|google-inspectiontool|facebookexternalhit|kakaotalk|slack|twitter|discord|whatsapp|telegram|line|pinterest|embedly|preview|naver|daum|skype|vkshare/iu;

export function isCrawlerRequest(request: Request): boolean {
  const method = request.method.toUpperCase();
  return (method === "GET" || method === "HEAD")
    && CRAWLER_USER_AGENT_PATTERN.test(request.headers.get("user-agent") ?? "");
}

/** 같은 URL의 앱 문서와 크롤러 문서를 중간 캐시에서 구분한다. */
export function withCrawlerVary(response: Response): Response {
  const headers = new Headers(response.headers);
  const vary = (headers.get("vary") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (vary.some((value) => value === "*" || value.toLowerCase() === "user-agent")) return response;
  headers.set("vary", [...vary, "User-Agent"].join(", "));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
