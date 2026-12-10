import type { AssetsBinding } from "./large-static-assets";

const FILE_NAMESPACE = /^\/(?:assets|brand|data|fonts|icons|vrm|wasm)(?:\/|$)/iu;
const FILE_SUFFIX = /\.[^/]+\/?$/u;

function isDocumentNavigation(request: Request, url: URL): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  if (FILE_NAMESPACE.test(path) || FILE_SUFFIX.test(path)) return false;
  const mode = request.headers.get("sec-fetch-mode");
  const destination = request.headers.get("sec-fetch-dest");
  if (mode !== null || destination !== null) {
    return mode === "navigate" || (mode === null && ["document", "iframe"].includes(destination ?? ""));
  }
  // Fetch Metadata를 보내지 않는 브라우저·크롤러·배포 점검도 문서를 열 수 있다.
  return /(?:^|,)\s*(?:text\/html|application\/xhtml\+xml|\*\/\*)(?=\s*(?:[;,]|$))/iu
    .test(request.headers.get("accept") ?? "*/*");
}

export async function serveStaticNavigation(
  request: Request,
  url: URL,
  assets: AssetsBinding,
): Promise<Response> {
  const response = await assets.fetch(request);
  if (response.status !== 404) return response;
  if (url.pathname !== "/" && isDocumentNavigation(request, url)) {
    const shell = await assets.fetch(new Request(new URL("/", url), { method: request.method }));
    if (shell.ok && /^text\/html(?:\s*;|$)/iu.test(shell.headers.get("content-type") ?? "")) {
      const headers = new Headers(shell.headers);
      headers.set("cache-control", "no-cache");
      headers.append("vary", "Accept, Sec-Fetch-Mode, Sec-Fetch-Dest");
      return new Response(shell.body, { status: shell.status, headers });
    }
  }
  // 존재하지 않는 청크에 HTML이나 장기 캐시를 주면 새로고침으로도 복구되지 않는다.
  return new Response(request.method === "HEAD" ? null : "Not Found", {
    status: 404,
    headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" },
  });
}
