import { apiFetch, apiPath } from "@/platform/api";
import { SERVICE_CAPABILITY_RECOVERY_EVENT } from "@/platform/api-error";
import { useCallback, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

import { withCsrfProtection } from "@/shared/lib/csrf";
import { TOONSPECTRUM_SHARE_EVENT } from "@/shared/lib/share";

import { parseShareAnalyticsDetail } from "./share-analytics-event";
import {
  buildWebVitalsPayload,
  isPublicVitalsPath,
  startWebVitalsCollection,
  type WebVitalsCollector,
} from "./web-vitals";

const VISITOR_STORAGE_KEY = "toonstudio-traffic-visitor-v1";
const SESSION_STORAGE_KEY = "toonstudio-traffic-session-v1";
const TRAFFIC_CIRCUIT_STORAGE_KEY = "toonstudio-traffic-circuit-until-v1";
const TRAFFIC_CIRCUIT_COOLDOWN_MS = 10 * 60_000;
const HEARTBEAT_INTERVAL_MS = 60_000;
const MIN_HEARTBEAT_SECONDS = 5;

type NavigatorWithPrivacy = Navigator & {
  globalPrivacyControl?: boolean;
};

let lastPageViewSignature = "";
let lastPageViewAt = 0;
let navigationTimingConsumed = false;

function randomIdentifier(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(24);
  globalThis.crypto?.getRandomValues?.(bytes);
  if (bytes.some((value) => value !== 0)) {
    return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random()
    .toString(36)
    .slice(2)}`;
}

function storageIdentifier(storage: Storage, key: string): string {
  try {
    const existing = storage.getItem(key);
    if (existing && /^[A-Za-z0-9_-]{16,128}$/u.test(existing)) return existing;
    const created = randomIdentifier();
    storage.setItem(key, created);
    return created;
  } catch {
    return randomIdentifier();
  }
}

function browserPrivacyOptOut(): boolean {
  const currentNavigator = navigator as NavigatorWithPrivacy;
  return (
    currentNavigator.globalPrivacyControl === true
    || currentNavigator.doNotTrack === "1"
  );
}

function excludedPath(pathname: string): boolean {
  return (
    pathname === "/admin"
    || pathname.startsWith("/admin/")
    || pathname === "/auth/callback"
    || pathname.startsWith("/auth/callback/")
  );
}

function analyticsEnabled(pathname: string): boolean {
  if (!import.meta.env.PROD) return false;
  if (import.meta.env.VITE_TRAFFIC_ANALYTICS_ENABLED === "false") return false;
  if (excludedPath(pathname)) return false;
  return !browserPrivacyOptOut();
}

function navigationLoadTimeMs(): number | null {
  if (navigationTimingConsumed) return null;
  navigationTimingConsumed = true;
  const entry = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (!entry) return null;
  // 프리렌더 뒤 활성화된 문서는 activationStart 이전이 사용자가 기다리지 않은 시간이다.
  const activationStart = (entry as PerformanceNavigationTiming & { readonly activationStart?: number }).activationStart ?? 0;
  return Math.max(0, Math.round(entry.duration - activationStart)) || null;
}

function coarseScreenClass(): string {
  const longest = Math.max(window.screen.width, window.screen.height);
  const shortest = Math.min(window.screen.width, window.screen.height);
  if (shortest <= 0 || longest <= 0) return "unknown";
  if (shortest < 600) return "small";
  if (shortest < 900) return "medium";
  if (longest >= 1_920) return "large";
  return "desktop";
}

function campaign(search: string): {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
} {
  const params = new URLSearchParams(search);
  const token = (key: string): string | null => {
    const value = params.get(key)?.trim();
    return value ? value.slice(0, 96) : null;
  };
  return {
    utmSource: token("utm_source"),
    utmMedium: token("utm_medium"),
    utmCampaign: token("utm_campaign"),
  };
}

/**
 * Set once the collector answers 5xx or the request fails outright. Persisted with a bounded
 * cooldown in sessionStorage so reloads and route transitions while local API/DB is stopped
 * never keep emitting 503 console errors.
 */
let trafficEndpointUnavailable = false;
let recoveryListenersAttached = false;

function clearTrafficCircuit(): void {
  trafficEndpointUnavailable = false;
  try {
    sessionStorage.removeItem(TRAFFIC_CIRCUIT_STORAGE_KEY);
  } catch {
    // Ignore restricted sessionStorage environments.
  }
}

function ensureTrafficCircuitListeners(): void {
  if (recoveryListenersAttached || typeof globalThis.addEventListener !== "function") return;
  recoveryListenersAttached = true;
  globalThis.addEventListener("online", clearTrafficCircuit);
  globalThis.addEventListener(SERVICE_CAPABILITY_RECOVERY_EVENT, clearTrafficCircuit);
}

function isTrafficCircuitOpen(): boolean {
  if (trafficEndpointUnavailable) return true;
  try {
    const raw = sessionStorage.getItem(TRAFFIC_CIRCUIT_STORAGE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    if (Number.isFinite(until) && Date.now() < until) {
      trafficEndpointUnavailable = true;
      return true;
    }
    sessionStorage.removeItem(TRAFFIC_CIRCUIT_STORAGE_KEY);
  } catch {
    // Ignore restricted sessionStorage environments.
  }
  return false;
}

function tripTrafficCircuit(): void {
  trafficEndpointUnavailable = true;
  try {
    sessionStorage.setItem(TRAFFIC_CIRCUIT_STORAGE_KEY, String(Date.now() + TRAFFIC_CIRCUIT_COOLDOWN_MS));
  } catch {
    // Ignore restricted sessionStorage environments.
  }
}

function postTrafficEvent(
  endpoint: "page-view" | "heartbeat" | "share-event" | "web-vitals",
  body: Record<string, unknown>,
): boolean {
  if ((typeof document !== "undefined" && (document as Document & { readonly prerendering?: boolean }).prerendering === true)) {
    return false;
  }
  ensureTrafficCircuitListeners();
  const init = withCsrfProtection({
    method: "POST",
    cache: "no-store",
    credentials: "include",
    keepalive: true,
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (
    isTrafficCircuitOpen()
    || (typeof navigator !== "undefined" && navigator.onLine === false)
  ) return false;
  void apiFetch(apiPath(`/api/analytics/traffic/${endpoint}`), init)
    .then((response) => {
      if (response.status >= 500) tripTrafficCircuit();
    })
    .catch(() => {
      tripTrafficCircuit();
    });
  return true;
}

function createRuntimeIdentifiers(): {
  visitorId: string;
  sessionId: string;
} {
  return {
    visitorId: storageIdentifier(localStorage, VISITOR_STORAGE_KEY),
    sessionId: storageIdentifier(sessionStorage, SESSION_STORAGE_KEY),
  };
}

export function TrafficAnalyticsBridge() {
  const location = useLocation();
  const currentPathRef = useRef(location.pathname);
  const identifiersRef =
    useRef<ReturnType<typeof createRuntimeIdentifiers> | null>(null);
  const engagedMsRef = useRef(0);
  const lastHeartbeatRef = useRef<{
    sessionId: string;
    engagedSeconds: number;
    paths: Set<string>;
  } | null>(null);
  // `performance.now()` is impure, so it cannot run during render. Start empty and stamp the clock
  // in an effect — the first visible interval begins when the bridge mounts, which is the moment
  // the old initialiser was trying to capture.
  const visibleSinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (visibleSinceRef.current === null && document.visibilityState === "visible") {
      visibleSinceRef.current = performance.now();
    }
  }, []);

  const accumulateVisibleTime = useCallback(() => {
    const visibleSince = visibleSinceRef.current;
    if (visibleSince === null) return;
    const now = performance.now();
    engagedMsRef.current += Math.max(0, now - visibleSince);
    visibleSinceRef.current = now;
  }, []);

  const sendEngagementSnapshot = useCallback((path: string) => {
    if (!analyticsEnabled(path)) return;
    const engagedSeconds = Math.floor(engagedMsRef.current / 1_000);
    if (engagedSeconds < MIN_HEARTBEAT_SECONDS) return;
    identifiersRef.current ??= createRuntimeIdentifiers();
    const { sessionId } = identifiersRef.current;
    const previous = lastHeartbeatRef.current;
    const sameSnapshot = previous?.sessionId === sessionId && previous.engagedSeconds === engagedSeconds
      ? previous
      : null;
    if (sameSnapshot?.paths.has(path)) return;
    const dispatched = postTrafficEvent("heartbeat", {
      ...identifiersRef.current,
      path,
      engagedSeconds,
    });
    // 참여 시간이 늘면 이전 경로 집합을 버리고, 같은 스냅샷의 재방문·종료 전송만 합친다.
    if (dispatched) {
      if (sameSnapshot) sameSnapshot.paths.add(path);
      else lastHeartbeatRef.current = { sessionId, engagedSeconds, paths: new Set([path]) };
    }
  }, []);

  useEffect(() => {
    const previousPath = currentPathRef.current;
    const previousEnabled = analyticsEnabled(previousPath);
    const nextEnabled = analyticsEnabled(location.pathname);
    if (previousEnabled) accumulateVisibleTime();
    if (previousEnabled && !nextEnabled) {
      sendEngagementSnapshot(previousPath);
    }
    currentPathRef.current = location.pathname;
    visibleSinceRef.current =
      nextEnabled && document.visibilityState === "visible"
        ? performance.now()
        : null;
  }, [accumulateVisibleTime, location.pathname, sendEngagementSnapshot]);

  useEffect(() => {
    if (!analyticsEnabled(location.pathname)) return;

    identifiersRef.current ??= createRuntimeIdentifiers();
    const identifiers = identifiersRef.current;
    const signature = `${location.key}:${location.pathname}:${location.search}`;
    const now = Date.now();
    if (
      signature === lastPageViewSignature
      && now - lastPageViewAt < 2_000
    ) {
      return;
    }
    lastPageViewSignature = signature;
    lastPageViewAt = now;

    const timer = globalThis.setTimeout(() => {
      postTrafficEvent("page-view", {
        ...identifiers,
        path: location.pathname,
        referrer: document.referrer || null,
        screenClass: coarseScreenClass(),
        loadTimeMs: navigationLoadTimeMs(),
        ...campaign(location.search),
      });
    }, 0);

    return () => globalThis.clearTimeout(timer);
  }, [location.key, location.pathname, location.search]);

  // Core Web Vitals field collection (BLUEPRINT §6.4, perf finding 5). Only the public
  // home and /discover feed the public p75 pool, and the beacon is a single snapshot per
  // distinct value set: CLS and INP keep growing while the page is open, so the flush
  // points are the moments the values become final — page hide, tab hidden, and leaving
  // the public surface. `keepalive` on postTrafficEvent keeps the hide-time send alive.
  useEffect(() => {
    if (!analyticsEnabled(location.pathname) || !isPublicVitalsPath(location.pathname)) {
      return;
    }
    const path = location.pathname;
    const collector: WebVitalsCollector = startWebVitalsCollection();
    let lastSentSignature = "";
    const flush = () => {
      const payload = buildWebVitalsPayload({ path, snapshot: collector.snapshot() });
      if (!payload) return;
      const signature = JSON.stringify(payload);
      if (signature === lastSentSignature) return;
      lastSentSignature = signature;
      identifiersRef.current ??= createRuntimeIdentifiers();
      postTrafficEvent("web-vitals", { ...identifiersRef.current, ...payload });
    };
    const handleVitalsVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", handleVitalsVisibility);
    globalThis.addEventListener("pagehide", flush);
    return () => {
      flush();
      document.removeEventListener("visibilitychange", handleVitalsVisibility);
      globalThis.removeEventListener("pagehide", flush);
      collector.stop();
    };
  }, [location.pathname]);

  useEffect(() => {
    const handleShare = (event: Event) => {
      const detail = parseShareAnalyticsDetail(
        (event as CustomEvent<unknown>).detail,
      );
      if (!detail || !analyticsEnabled(detail.path)) return;
      identifiersRef.current ??= createRuntimeIdentifiers();
      postTrafficEvent("share-event", {
        ...identifiersRef.current,
        path: detail.path,
        channel: detail.channel,
        outcome: detail.outcome,
      });
    };
    globalThis.addEventListener(TOONSPECTRUM_SHARE_EVENT, handleShare);
    return () => globalThis.removeEventListener(TOONSPECTRUM_SHARE_EVENT, handleShare);
  }, []);

  useEffect(() => {
    let interval: ReturnType<typeof globalThis.setInterval> | null = null;
    const sendHeartbeat = () => {
      const path = currentPathRef.current;
      if (!analyticsEnabled(path)) return;
      accumulateVisibleTime();
      sendEngagementSnapshot(path);
    };

    const stopHeartbeat = () => {
      if (interval !== null) globalThis.clearInterval(interval);
      interval = null;
    };

    const resumeHeartbeat = () => {
      if (document.visibilityState !== "visible") return;
      if (visibleSinceRef.current === null) {
        visibleSinceRef.current = analyticsEnabled(currentPathRef.current)
          ? performance.now()
          : null;
      }
      if (interval !== null) return;
      interval = globalThis.setInterval(() => {
        if (document.visibilityState === "visible") sendHeartbeat();
      }, HEARTBEAT_INTERVAL_MS);
    };

    const pauseHeartbeat = () => {
      stopHeartbeat();
      sendHeartbeat();
      visibleSinceRef.current = null;
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") resumeHeartbeat();
      else pauseHeartbeat();
    };

    resumeHeartbeat();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    globalThis.addEventListener("pagehide", pauseHeartbeat);
    globalThis.addEventListener("pageshow", resumeHeartbeat);

    return () => {
      stopHeartbeat();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      globalThis.removeEventListener("pagehide", pauseHeartbeat);
      globalThis.removeEventListener("pageshow", resumeHeartbeat);
      sendHeartbeat();
      visibleSinceRef.current = null;
    };
  }, [accumulateVisibleTime, sendEngagementSnapshot]);

  return null;
}
