import { z } from "zod";

import {
  getServiceCapabilitySnapshot,
  probeServiceCapabilities,
  startServiceCapabilityRuntime,
  subscribeServiceCapabilityState,
  type ServiceCapabilitySnapshot,
} from "@/platform/service-capability-state";

export const STUDIO_CONNECTIVITY_EVENT = "toonspectrum:studio-connectivity";

export type StudioConnectivityMode =
  | "online"
  | "reconnecting"
  | "server-unavailable"
  | "offline";

export interface StudioConnectivitySnapshot {
  readonly browserOnline: boolean;
  readonly serverReachable: boolean | null;
  readonly checking: boolean;
  readonly mode: StudioConnectivityMode;
  /** Unknown reachability stays optimistic until the first bounded probe fails. */
  readonly serverAvailable: boolean;
  readonly localOnly: boolean;
  readonly lastCheckedAt: number | null;
  readonly consecutiveFailures: number;
}

export interface StudioConnectivityInput {
  readonly browserOnline: boolean;
  readonly serverReachable: boolean | null;
  readonly checking: boolean;
  readonly lastCheckedAt?: number | null;
  readonly consecutiveFailures?: number;
}

// 전역 서비스 상태(service-capability-state) 런타임이 /health/capabilities 폴링과 재시도를 단일화해 담당한다.
function onlineFromNavigator(): boolean {
  try {
    return typeof navigator === "undefined" || navigator.onLine !== false;
  } catch {
    return true;
  }
}

export function resolveStudioConnectivitySnapshot(
  input: StudioConnectivityInput,
): StudioConnectivitySnapshot {
  const mode: StudioConnectivityMode = !input.browserOnline
    ? "offline"
    : input.checking && input.serverReachable !== true
      ? "reconnecting"
      : input.serverReachable === false
        ? "server-unavailable"
        : "online";
  const verifiedReconnectPending = input.checking
    && input.serverReachable !== true
    && input.lastCheckedAt !== null
    && input.lastCheckedAt !== undefined;
  const serverAvailable = input.browserOnline
    && input.serverReachable !== false
    && !verifiedReconnectPending;
  return Object.freeze({
    browserOnline: input.browserOnline,
    serverReachable: input.serverReachable,
    checking: input.checking,
    mode,
    serverAvailable,
    localOnly: !serverAvailable,
    lastCheckedAt: input.lastCheckedAt ?? null,
    consecutiveFailures: Math.max(0, Math.trunc(input.consecutiveFailures ?? 0)),
  });
}

let snapshot = resolveStudioConnectivitySnapshot({
  browserOnline: onlineFromNavigator(),
  serverReachable: null,
  checking: false,
});
const listeners = new Set<() => void>();
let runtimeUsers = 0;
let runtimeEpoch = 0;
let stopCapabilityRuntime: (() => void) | null = null;
let unsubscribeCapabilities: (() => void) | null = null;
let removeRuntimeListeners: (() => void) | null = null;
let removePassiveNetworkListeners: (() => void) | null = null;
let lastObservedChecking = false;
let manualReachableOverride: boolean | null = null;

export function getStudioConnectivitySnapshot(): StudioConnectivitySnapshot {
  const browserOnline = onlineFromNavigator();
  if (browserOnline !== snapshot.browserOnline) {
    snapshot = resolveStudioConnectivitySnapshot({
      browserOnline,
      serverReachable: browserOnline ? null : false,
      checking: false,
      lastCheckedAt: snapshot.lastCheckedAt,
      consecutiveFailures: snapshot.consecutiveFailures,
    });
  }
  return snapshot;
}

export function getStudioConnectivityServerSnapshot(): StudioConnectivitySnapshot {
  return resolveStudioConnectivitySnapshot({
    browserOnline: true,
    serverReachable: null,
    checking: false,
  });
}

export function subscribeStudioConnectivity(listener: () => void): () => void {
  listeners.add(listener);
  if (!removePassiveNetworkListeners && typeof window !== "undefined") {
    const syncBrowserConnection = (): void => {
      const browserOnline = onlineFromNavigator();
      update({
        browserOnline,
        serverReachable: browserOnline ? null : false,
        checking: browserOnline && runtimeUsers > 0,
        lastCheckedAt: Date.now(),
      });
    };
    window.addEventListener("online", syncBrowserConnection);
    window.addEventListener("offline", syncBrowserConnection);
    removePassiveNetworkListeners = () => {
      window.removeEventListener("online", syncBrowserConnection);
      window.removeEventListener("offline", syncBrowserConnection);
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      removePassiveNetworkListeners?.();
      removePassiveNetworkListeners = null;
    }
  };
}

function publish(next: StudioConnectivitySnapshot): void {
  if (
    next.browserOnline === snapshot.browserOnline
    && next.serverReachable === snapshot.serverReachable
    && next.checking === snapshot.checking
    && next.mode === snapshot.mode
    && next.lastCheckedAt === snapshot.lastCheckedAt
    && next.consecutiveFailures === snapshot.consecutiveFailures
  ) return;
  snapshot = next;
  if (typeof document !== "undefined") {
    document.documentElement.dataset.studioConnectivity = next.mode;
    document.documentElement.dataset.studioNetworkFeatures = next.serverAvailable ? "enabled" : "local-only";
  }
  if (typeof globalThis.dispatchEvent === "function" && typeof CustomEvent !== "undefined") {
    globalThis.dispatchEvent(new CustomEvent(STUDIO_CONNECTIVITY_EVENT, { detail: next }));
  }
  for (const listener of listeners) listener();
}

function update(input: Partial<StudioConnectivityInput>): void {
  publish(resolveStudioConnectivitySnapshot({
    browserOnline: input.browserOnline ?? snapshot.browserOnline,
    serverReachable: input.serverReachable !== undefined
      ? input.serverReachable
      : snapshot.serverReachable,
    checking: input.checking ?? snapshot.checking,
    lastCheckedAt: input.lastCheckedAt !== undefined
      ? input.lastCheckedAt
      : snapshot.lastCheckedAt,
    consecutiveFailures: input.consecutiveFailures ?? snapshot.consecutiveFailures,
  }));
}

// 누락된 값이나 잘못된 JSON을 온라인 복구로 오인하지 않되, 명시적 degraded는 유지한다.
const StudioCapabilityProbeSchema = z.object({
  capabilities: z.object({
    studioProjectRead: z.enum(["available", "degraded", "unavailable"]),
    studioCloudSave: z.enum(["available", "degraded", "unavailable"]),
  }),
});

export async function isStudioServerCapabilityAvailable(
  response: Response,
): Promise<boolean> {
  if (!response.ok) return false;
  try {
    const parsed = StudioCapabilityProbeSchema.safeParse(await response.json());
    if (!parsed.success) return false;
    return parsed.data.capabilities.studioProjectRead !== "unavailable"
      && parsed.data.capabilities.studioCloudSave !== "unavailable";
  } catch {
    return false;
  }
}

function resolveReachableFromCapability(cap: ServiceCapabilitySnapshot): boolean | null {
  if (cap.report) {
    return cap.report.capabilities.studioProjectRead !== "unavailable"
      && cap.report.capabilities.studioCloudSave !== "unavailable";
  }
  if (cap.status === "degraded") return false;
  if (cap.status === "available") return true;
  return null;
}

function syncFromCapabilityState(cap: ServiceCapabilitySnapshot): void {
  const browserOnline = onlineFromNavigator();
  const startedNewProbe = cap.checking && !lastObservedChecking;
  lastObservedChecking = cap.checking;
  if (startedNewProbe) {
    manualReachableOverride = null;
  }
  if (!browserOnline) {
    update({
      browserOnline: false,
      serverReachable: false,
      checking: false,
      lastCheckedAt: Date.now(),
    });
    return;
  }
  if (manualReachableOverride !== null) {
    return;
  }
  const nextReachable = resolveReachableFromCapability(cap);
  const parsedCheckedAt = cap.report ? Date.parse(cap.report.checkedAt) : Number.NaN;
  const lastCheckedAt = Number.isFinite(parsedCheckedAt)
    ? parsedCheckedAt
    : (cap.status === "degraded" && !cap.checking ? Date.now() : snapshot.lastCheckedAt);
  const consecutiveFailures = nextReachable === true
    ? 0
    : nextReachable === false && !cap.checking
      ? (snapshot.serverReachable === false && snapshot.lastCheckedAt === lastCheckedAt
          ? snapshot.consecutiveFailures
          : snapshot.consecutiveFailures + 1)
      : snapshot.consecutiveFailures;
  update({
    browserOnline: true,
    serverReachable: nextReachable,
    checking: cap.checking,
    lastCheckedAt,
    consecutiveFailures,
  });
}

export function isStudioServerUnavailableError(error: unknown): boolean {
  if (!onlineFromNavigator()) return true;
  if (error instanceof TypeError) {
    const message = error.message.trim().toLowerCase();
    return /failed to fetch|fetch failed|networkerror|network request failed|load failed/u.test(message);
  }
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    return error.name === "NetworkError" || error.name === "TimeoutError";
  }
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { readonly response?: unknown }).response;
    if (response && typeof response === "object" && "status" in response) {
      const status = (response as { readonly status?: unknown }).status;
      return typeof status === "number" && status >= 500;
    }
  }
  return false;
}

export function reportStudioServerRequestSuccess(): void {
  if (!onlineFromNavigator()) return;
  manualReachableOverride = true;
  update({
    browserOnline: true,
    serverReachable: true,
    checking: false,
    lastCheckedAt: Date.now(),
    consecutiveFailures: 0,
  });
}

export function reportStudioServerRequestFailure(error: unknown): boolean {
  if (!isStudioServerUnavailableError(error)) return false;
  manualReachableOverride = false;
  update({
    browserOnline: onlineFromNavigator(),
    serverReachable: false,
    checking: false,
    lastCheckedAt: Date.now(),
    consecutiveFailures: snapshot.consecutiveFailures + 1,
  });
  return true;
}

/**
 * Manual recheck for the save/recovery UI ("연결 다시 확인" action).
 * Delegates to the shared service-capability-state singleflight probe instead of
 * issuing duplicate `/health/capabilities` polling from Studio.
 */
export function requestStudioConnectivityRecheck(): void {
  if (!onlineFromNavigator()) {
    update({
      browserOnline: false,
      serverReachable: false,
      checking: false,
      lastCheckedAt: Date.now(),
    });
    return;
  }
  const epoch = runtimeEpoch;
  manualReachableOverride = null;
  update({ browserOnline: true, checking: true });
  void probeServiceCapabilities(true).then((cap) => {
    if (epoch === runtimeEpoch) syncFromCapabilityState(cap);
  });
}

/** Starts shared server-health monitoring while a Studio document is mounted. */
export function startStudioConnectivityRuntime(): () => void {
  runtimeUsers += 1;
  if (runtimeUsers > 1) return stopStudioConnectivityRuntime;

  const epoch = runtimeEpoch;
  const onOffline = (): void => {
    manualReachableOverride = null;
    update({
      browserOnline: false,
      serverReachable: false,
      checking: false,
      lastCheckedAt: Date.now(),
    });
  };
  const onOnline = (): void => {
    manualReachableOverride = null;
    update({ browserOnline: true, checking: true });
    void probeServiceCapabilities(true).then((cap) => {
      if (epoch === runtimeEpoch && runtimeUsers > 0) syncFromCapabilityState(cap);
    });
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    removeRuntimeListeners = () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }
  stopCapabilityRuntime = startServiceCapabilityRuntime();
  unsubscribeCapabilities = subscribeServiceCapabilityState(() => {
    if (epoch === runtimeEpoch && runtimeUsers > 0) {
      syncFromCapabilityState(getServiceCapabilitySnapshot());
    }
  });
  if (onlineFromNavigator()) {
    syncFromCapabilityState(getServiceCapabilitySnapshot());
  } else {
    onOffline();
  }
  return stopStudioConnectivityRuntime;
}

function stopStudioConnectivityRuntime(): void {
  runtimeUsers = Math.max(0, runtimeUsers - 1);
  if (runtimeUsers > 0) return;
  runtimeEpoch += 1;
  removeRuntimeListeners?.();
  removeRuntimeListeners = null;
  unsubscribeCapabilities?.();
  unsubscribeCapabilities = null;
  stopCapabilityRuntime?.();
  stopCapabilityRuntime = null;
}
