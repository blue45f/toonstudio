import type { IncomingMessage, ServerResponse } from "node:http";
import type { ProxyOptions } from "vite";

const OFFLINE_STUDIO_AI_STATUS_BODY = JSON.stringify({
  configured: false,
  provider: "none",
  model: "",
  providers: [],
  selection: {
    default: "auto",
    order: [],
    fallback: false,
  },
  capabilities: [],
  requiresAuth: true,
  operatorFunded: false,
  freePool: false,
});

const OFFLINE_AUTH_SESSION_BODY = JSON.stringify({
  authenticated: false,
  user: null,
  session: null,
  offlineFallback: true,
});

const OFFLINE_APP_CONFIG_BODY = JSON.stringify({
  offlineFallback: true,
  monetizationEnabled: false,
  showCovers: true,
  showPricing: true,
  showAvailability: true,
  showSynopsis: true,
  showRelatedInfo: true,
});

const OFFLINE_COMMERCE_CONFIG_BODY = JSON.stringify({
  operationMode: "free",
  provider: "mock",
  providerMode: null,
  checkoutEnabled: false,
  disabledReason: "로컬 프리뷰 오프라인 모드에서는 결제가 비활성화되어 있어요.",
  clientKey: null,
  currency: "KRW",
  paymentMethods: [],
  defaultMarketPriceKrw: 0,
  policyNotice: "",
  termsVersion: "offline",
});

const OFFLINE_COMMUNITY_LIST_BODY = JSON.stringify({
  items: [],
  nextCursor: null,
  hasMore: false,
  total: 0,
});

const OFFLINE_WORKS_LIST_BODY = JSON.stringify({
  items: [],
  works: [],
  projects: [],
  revisions: [],
  comments: [],
  links: [],
  sessions: [],
  total: 0,
  hasMore: false,
  nextCursor: null,
});

const OFFLINE_DISCOVER_BODY = JSON.stringify({
  items: [],
  results: [],
  spotlight: null,
  featured: [],
  todayReleases: [],
  topRated: [],
  waitFree: [],
  newest: [],
  tags: [],
  total: 0,
  showCount: 40,
  pageSize: 40,
  offlineFallback: true,
});

function buildOfflineHealthCapabilitiesBody(): string {
  return JSON.stringify({
    status: "available",
    incidentId: null,
    retryAfterSeconds: null,
    checkedAt: new Date().toISOString(),
    offlineFallback: true,
    capabilities: {
      publicCatalog: "available",
      authSession: "degraded",
      communityRead: "degraded",
      communityWrite: "unavailable",
      marketplaceRead: "degraded",
      studioLocalEditing: "available",
      studioProjectRead: "degraded",
      studioCloudSave: "degraded",
      realtimeCollaboration: "unavailable",
      publishing: "unavailable",
      serverAi: "unavailable",
    },
  });
}

function parsePageLimit(rawUrl: string, fallback = 12): number {
  const queryStart = rawUrl.indexOf("?");
  if (queryStart < 0) return fallback;
  const params = new URLSearchParams(rawUrl.slice(queryStart + 1));
  const parsed = Number.parseInt(params.get("limit") ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(50, parsed);
}

function buildOfflineMarketplaceListBody(rawUrl: string): string {
  return JSON.stringify({
    items: [],
    limit: parsePageLimit(rawUrl, 12),
    hasMore: false,
    nextCursor: null,
  });
}

function buildOfflineWorkDetailBody(workId: string): string {
  return JSON.stringify({
    id: workId,
    title: "",
    description: "",
    cover: "",
    tags: [],
    format: "cuttoon",
    pagesCount: 1,
    titleId: null,
    status: "draft",
    author: { id: "offline-guest", name: "게스트", avatar: "" },
    likes: 0,
    comments: 0,
    views: 0,
    liked: false,
    createdAt: new Date().toISOString(),
    pages: [],
    doc: {},
    isOwner: true,
    offlineFallback: true,
  });
}

function sendOfflineJson(
  res: ServerResponse<IncomingMessage>,
  fallbackTag: string,
  body: string,
): void {
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Toonstudio-Offline-Fallback": fallbackTag,
  });
  res.end(body);
}

const OFFLINE_STUDIO_AI_ACTION_BODY = JSON.stringify({
  code: "CAPABILITY_UNAVAILABLE",
  capability: "studio-ai",
  retryable: true,
  message: "로컬 AI 서버가 꺼져 있어 내 클라우드 AI 키 또는 기기 내 도구로 계속 작업할 수 있어요.",
});

const OFFLINE_API_FALLBACK_BODY = JSON.stringify({
  code: "SERVICE_NOT_READY",
  retryable: true,
  message: "로컬 API 서버가 꺼져 있어 기기 내 오프라인 모드로 동작합니다.",
});

function isServerResponse(target: unknown): target is ServerResponse<IncomingMessage> {
  return Boolean(target && typeof target === "object" && "writeHead" in target && typeof (target as ServerResponse).writeHead === "function");
}

function handleOfflineApiProxyError(req: IncomingMessage, resOrSocket: unknown): void {
  if (!isServerResponse(resOrSocket)) {
    if (resOrSocket && typeof resOrSocket === "object" && "destroy" in resOrSocket && typeof (resOrSocket as { destroy?: () => void }).destroy === "function") {
      (resOrSocket as { destroy: () => void }).destroy();
    }
    return;
  }
  if (resOrSocket.headersSent || resOrSocket.writableEnded) return;

  const rawUrl = req.url ?? "/";
  const pathname = rawUrl.split("?")[0] ?? "/";
  const method = (req.method ?? "GET").toUpperCase();

  if (pathname === "/api/analytics" || pathname.startsWith("/api/analytics/")) {
    resOrSocket.writeHead(204, {
      "Cache-Control": "no-store",
      "X-Toonstudio-Offline-Fallback": "analytics-noop",
    });
    resOrSocket.end();
    return;
  }

  if (pathname === "/api/studio-realtime/tickets") {
    sendOfflineJson(
      resOrSocket,
      "realtime-offline",
      JSON.stringify({ enabled: false, ticket: null, offlineFallback: true }),
    );
    return;
  }

  if (method === "GET") {
    if (pathname === "/api/studio-ai/status") {
      sendOfflineJson(resOrSocket, "studio-ai-status", OFFLINE_STUDIO_AI_STATUS_BODY);
      return;
    }

    if (pathname === "/api/auth/session") {
      sendOfflineJson(resOrSocket, "auth-session-guest", OFFLINE_AUTH_SESSION_BODY);
      return;
    }

    if (pathname === "/api/health/capabilities") {
      sendOfflineJson(resOrSocket, "health-capabilities", buildOfflineHealthCapabilitiesBody());
      return;
    }

    if (pathname === "/api/health" || pathname === "/api/health/live" || pathname === "/api/health/ready") {
      sendOfflineJson(
        resOrSocket,
        "health-ok",
        JSON.stringify({ ok: true, status: "ok", offlineFallback: true }),
      );
      return;
    }

    if (pathname === "/api/config") {
      sendOfflineJson(resOrSocket, "app-config", OFFLINE_APP_CONFIG_BODY);
      return;
    }

    if (pathname === "/api/commerce/config") {
      sendOfflineJson(resOrSocket, "commerce-config", OFFLINE_COMMERCE_CONFIG_BODY);
      return;
    }

    if (pathname === "/api/commerce/orders") {
      sendOfflineJson(resOrSocket, "commerce-orders-empty", JSON.stringify({ items: [] }));
      return;
    }

    if (
      pathname === "/api/market"
      || pathname.startsWith("/api/market/")
      || pathname === "/api/creator/marketplace"
      || pathname.startsWith("/api/creator/marketplace/")
    ) {
      sendOfflineJson(resOrSocket, "market-empty", buildOfflineMarketplaceListBody(rawUrl));
      return;
    }

    if (
      pathname === "/api/community"
      || pathname.startsWith("/api/community/")
      || pathname === "/api/reviews"
      || pathname.startsWith("/api/reviews/")
    ) {
      sendOfflineJson(resOrSocket, "community-empty", OFFLINE_COMMUNITY_LIST_BODY);
      return;
    }

    if (pathname === "/api/discover" || pathname.startsWith("/api/discover/")) {
      sendOfflineJson(resOrSocket, "discover-empty", OFFLINE_DISCOVER_BODY);
      return;
    }

    if (
      pathname === "/api/works"
      || pathname === "/api/creator/works"
      || pathname.startsWith("/api/creator/production/")
    ) {
      sendOfflineJson(resOrSocket, "works-list-empty", OFFLINE_WORKS_LIST_BODY);
      return;
    }

    const workMatch = /^\/api\/(?:creator\/)?works\/([^/]+)(\/.*)?$/u.exec(pathname);
    if (workMatch) {
      const workId = decodeURIComponent(workMatch[1] ?? "offline-draft");
      const subPath = workMatch[2] ?? "";
      if (!subPath) {
        sendOfflineJson(resOrSocket, "creator-work-offline", buildOfflineWorkDetailBody(workId));
        return;
      }
      sendOfflineJson(resOrSocket, "creator-work-subresource-empty", OFFLINE_WORKS_LIST_BODY);
      return;
    }
  }

  const body = pathname.startsWith("/api/studio-ai/")
    ? OFFLINE_STUDIO_AI_ACTION_BODY
    : OFFLINE_API_FALLBACK_BODY;
  resOrSocket.writeHead(503, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Retry-After": "30",
    "X-Toonstudio-Offline-Fallback": "service-unavailable",
  });
  resOrSocket.end(body);
}

function attachSilentSocketErrorHandler(proxy: { on: (event: string, listener: (...args: unknown[]) => void) => void }): void {
  proxy.on("error", (_err, _req, resOrSocket) => {
    if (resOrSocket && typeof resOrSocket === "object" && "destroy" in resOrSocket && typeof (resOrSocket as { destroy?: () => void }).destroy === "function") {
      (resOrSocket as { destroy: () => void }).destroy();
    }
  });
}

/**
 * 로컬 개발 서버(Vite)에서 백엔드 API/DB가 꺼져 있을 때 콘솔·터미널 503 폭주를 막고
 * 트래픽 분석과 AI 풀 상태 조회를 조용한 오프라인 응답으로 폴백한다.
 */
export function createLocalApiProxyConfig(apiTarget: string, nativeRealtimeTarget = apiTarget): Record<string, ProxyOptions> {
  return {
    "/api": {
      target: apiTarget,
      changeOrigin: true,
      configure(proxy) {
        proxy.on("error", (_err, req, res) => {
          handleOfflineApiProxyError(req, res);
        });
      },
    },
    "/socket.io": {
      target: apiTarget,
      changeOrigin: false,
      ws: true,
      configure: attachSilentSocketErrorHandler,
    },
    "/studio-live": {
      target: nativeRealtimeTarget,
      changeOrigin: false,
      ws: true,
      configure: attachSilentSocketErrorHandler,
    },
  };
}
