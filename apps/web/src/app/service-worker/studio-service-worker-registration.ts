/**
 * Client half of the Service Worker contract: registration, the update prompt,
 * and the field-recovery kill switch.
 *
 * Loaded through a dynamic `import()` from `main.tsx` after `load`, so none of
 * this joins the app entry chunk or competes with first paint.
 *
 * Update UX, stated plainly, because a creative tool gets exactly one chance to
 * get this right:
 *
 *  1. A new worker installs in the background and *parks in `waiting`*. It
 *     controls nothing, purges nothing, and the running build keeps every lazy
 *     chunk it already had. There is no mid-stroke swap, ever.
 *  2. The artist is told with a dismissible prompt. Nothing is forced.
 *  3. The apply action reads Studio's live update-safety registry first. Unsaved ink, an active
 *     save receipt, or a pending collaboration boundary disables the action before a reload is
 *     attempted. `beforeunload` remains a final browser-level backstop, not the primary safeguard.
 */
import {
  STUDIO_SERVICE_WORKER_CACHE_PREFIX,
  STUDIO_SERVICE_WORKER_MESSAGE,
} from "./studio-service-worker-policy";
import {
  getStudioUpdateSafetySnapshot,
  subscribeStudioUpdateSafety,
  type StudioUpdateSafetySnapshot,
} from "../../domains/creator/studio-update-safety";

const SERVICE_WORKER_URL = "/sw.js";
/** Append to any URL to recover from a bad worker. Documented in DEPLOY.md. */
export const STUDIO_SERVICE_WORKER_RESET_QUERY = "__toonspectrumSwReset";
const RESET_SESSION_KEY = "toonspectrum:sw-reset:v1";
const UPDATE_ATTRIBUTE = "data-studio-sw-update";
const UPDATE_PROMPT_ID = "toonstudio-sw-update";
const UPDATE_PROMPT_OPEN_DATASET_KEY = "studioSwUpdateOpen";
const UPDATE_MESSAGE_TIMEOUT_MS = 5_000;
const UPDATE_ACTIVATION_TIMEOUT_MS = 10_000;
const RELOAD_CANCELLED_FEEDBACK_MS = 1_500;

export type StudioServiceWorkerClientStatus =
  | "unsupported"
  | "registering"
  | "active"
  | "update-waiting"
  | "reset"
  | "failed";

interface StudioServiceWorkerClientApi {
  readonly status: StudioServiceWorkerClientStatus;
  applyUpdate(): Promise<void>;
  reset(): Promise<void>;
  inspect(): Promise<unknown>;
}

interface UpdatePromptCopy {
  readonly readyTitle: string;
  readonly readyDescription: string;
  readonly applyingTitle: string;
  readonly applyingDescription: string;
  readonly cancelledTitle: string;
  readonly cancelledDescription: string;
  readonly failedTitle: string;
  readonly failedDescription: string;
  readonly blockedTitle: string;
  readonly apply: string;
  readonly blockedApply: string;
  readonly retry: string;
  readonly dismiss: string;
}

let current: StudioServiceWorkerClientStatus = "registering";
let waitingWorker: ServiceWorker | null = null;

function publishStatus(next: StudioServiceWorkerClientStatus): void {
  current = next;
  document.documentElement.setAttribute(UPDATE_ATTRIBUTE, next);
  globalThis.dispatchEvent(
    new CustomEvent("toonspectrum:service-worker", { detail: { status: next } }),
  );
}

/** Purges every cache this app owns. Safe: no artist data lives in the Cache
 * API — documents are in OPFS/SQLite, which this never touches. */
async function purgeOwnedCaches(): Promise<void> {
  if (!("caches" in globalThis)) return;
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter(
        (key) =>
          key.startsWith(STUDIO_SERVICE_WORKER_CACHE_PREFIX)
          || key.startsWith("toonstudio-pwa-")
          || key.startsWith("toonstudio-covers-"),
      )
      .map((key) => caches.delete(key)),
  );
}

/**
 * Unregisters every worker on this origin and drops our caches. Reachable
 * without any application code running, which is what makes it a real recovery
 * path rather than a debug affordance.
 */
export async function resetStudioServiceWorker(): Promise<void> {
  const registrations = await navigator.serviceWorker
    .getRegistrations()
    .catch(() => []);
  await Promise.all(registrations.map((entry) => entry.unregister()));
  await purgeOwnedCaches();
  publishStatus("reset");
}

function consumeResetRequest(): boolean {
  const url = new URL(globalThis.location.href);
  if (url.searchParams.get(STUDIO_SERVICE_WORKER_RESET_QUERY) !== "1") {
    return false;
  }
  url.searchParams.delete(STUDIO_SERVICE_WORKER_RESET_QUERY);
  try {
    // One reload per session: a reset that somehow does not stick must not
    // trap the browser in a loop.
    if (sessionStorage.getItem(RESET_SESSION_KEY) === "done") return true;
    sessionStorage.setItem(RESET_SESSION_KEY, "done");
  } catch {
    return true;
  }
  void resetStudioServiceWorker().finally(() => {
    globalThis.location.replace(url.toString());
  });
  return true;
}

async function messageWorker(
  worker: ServiceWorker,
  type: string,
): Promise<unknown> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(undefined), UPDATE_MESSAGE_TIMEOUT_MS);
    channel.port1.onmessage = (event: MessageEvent) => {
      clearTimeout(timer);
      resolve(event.data);
    };
    worker.postMessage({ type }, [channel.port2]);
  });
}

function updatePromptCopy(): UpdatePromptCopy {
  const english = document.documentElement.lang.toLowerCase().startsWith("en");
  return english
    ? {
        readyTitle: "A new version is ready",
        readyDescription: "Update now to use the latest features and stability improvements.",
        applyingTitle: "Applying the update…",
        applyingDescription: "This usually takes only a moment. Unsaved work stays protected by the browser reload guard.",
        cancelledTitle: "The reload was cancelled",
        cancelledDescription: "Save your work, then try the update again when you are ready.",
        failedTitle: "The update could not be applied",
        failedDescription: "Your current session is unchanged. You can safely try again.",
        blockedTitle: "Finish saving before updating",
        apply: "Update now",
        blockedApply: "Waiting for a safe state",
        retry: "Try again",
        dismiss: "Later",
      }
    : {
        readyTitle: "새 버전이 준비됐어요",
        readyDescription: "지금 업데이트하면 새 기능과 안정성 개선을 바로 적용할 수 있어요.",
        applyingTitle: "업데이트 적용 중…",
        applyingDescription: "잠시만 기다려 주세요. 저장하지 않은 작업은 새로고침 보호 기능이 지켜 줘요.",
        cancelledTitle: "새로고침이 취소됐어요",
        cancelledDescription: "작업을 저장한 뒤 준비되었을 때 다시 업데이트해 주세요.",
        failedTitle: "업데이트를 적용하지 못했어요",
        failedDescription: "현재 작업은 그대로 있어요. 안심하고 다시 시도해 주세요.",
        blockedTitle: "저장과 동기화가 끝나면 업데이트할 수 있어요",
        apply: "지금 업데이트",
        blockedApply: "안전 상태 대기 중",
        retry: "다시 시도",
        dismiss: "나중에",
      };
}

function syncUpdatePromptOpenState(): void {
  if (document.getElementById(UPDATE_PROMPT_ID)) {
    document.documentElement.dataset[UPDATE_PROMPT_OPEN_DATASET_KEY] = "true";
  } else {
    delete document.documentElement.dataset[UPDATE_PROMPT_OPEN_DATASET_KEY];
  }
}

export function renderStudioServiceWorkerUpdatePrompt(onApply: () => Promise<void>): void {
  if (document.getElementById(UPDATE_PROMPT_ID)) {
    syncUpdatePromptOpenState();
    return;
  }
  const copy = updatePromptCopy();
  const host = document.createElement("div");
  host.id = UPDATE_PROMPT_ID;
  // A shadow root keeps this prompt out of reach of the app's cascade — and
  // keeps it from perturbing Studio's own layout.
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
      :host { color-scheme: inherit; }
      .card {
        position: fixed; inset-block-end: 16px; inset-inline-start: 16px;
        z-index: 2147483000; display: grid; grid-template-columns: auto minmax(0, 1fr) auto;
        gap: 12px; align-items: center; width: min(520px, calc(100vw - 32px));
        padding: 14px; border: 1px solid var(--color-control-border, #64748b); border-radius: 14px;
        font: 500 13px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: var(--color-fg, #f8fafc); background: var(--color-panel, #0f172a);
        background: color-mix(in oklch, var(--color-panel, #0f172a) 96%, transparent);
        box-shadow: 0 14px 38px rgb(0 0 0 / 42%);
      }
      .status-dot {
        width: 10px; height: 10px; border-radius: 999px; background: var(--color-accent, #818cf8);
        box-shadow: 0 0 0 5px color-mix(in oklch, var(--color-accent, #818cf8) 18%, transparent);
      }
      .copy { min-width: 0; }
      .title { display: block; font-weight: 750; letter-spacing: -0.01em; }
      .description { display: block; margin-top: 2px; color: var(--color-fg-2, #cbd5e1); font-size: 12px; }
      .actions { display: flex; gap: 7px; align-items: center; }
      button {
        min-height: 44px; font: inherit; font-weight: 700; cursor: pointer;
        border-radius: 8px; border: 1px solid transparent; padding: 7px 11px;
        transition: transform 90ms ease, filter 120ms ease, opacity 120ms ease, background 120ms ease;
      }
      button:hover:not(:disabled) { filter: brightness(1.08); }
      button:active:not(:disabled) { transform: translateY(1px) scale(.985); }
      button:focus-visible { outline: 3px solid var(--color-focus-ring, #a5b4fc); outline-offset: 2px; }
      button:disabled { cursor: wait; opacity: .68; }
      .apply { min-width: 104px; background: var(--color-accent, #6366f1); color: var(--color-on-accent, #fff); }
      .dismiss { background: var(--color-card, transparent); color: var(--color-fg-2, #cbd5e1); border-color: var(--color-control-border, #475569); }
      .spinner {
        display: none; width: 13px; height: 13px; margin-inline-end: 6px; vertical-align: -2px;
        border: 2px solid color-mix(in oklch, var(--color-on-accent, #fff) 35%, transparent); border-top-color: var(--color-on-accent, #fff); border-radius: 999px;
        animation: spin .7s linear infinite;
      }
      .card[data-state="applying"] .spinner { display: inline-block; }
      .card[data-state="error"] .status-dot { background: var(--color-bad, #fb7185); box-shadow: 0 0 0 5px color-mix(in oklch, var(--color-bad, #fb7185) 18%, transparent); }
      .card[data-state="blocked"] .status-dot { background: var(--color-warn, #fbbf24); box-shadow: 0 0 0 5px color-mix(in oklch, var(--color-warn, #fbbf24) 18%, transparent); }
      .card[data-state="blocked"] .apply { cursor: not-allowed; }
      @keyframes spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) {
        button, .status-dot, .spinner { animation: none !important; transition: none !important; }
      }
      @media (prefers-contrast: more) {
        .card { border-width: 2px; border-color: var(--color-line-strong, #cbd5e1); box-shadow: none; backdrop-filter: none; }
        button { border-color: var(--color-line-strong, #cbd5e1); }
      }
      @media (forced-colors: active) {
        .card { border: 2px solid CanvasText; color: CanvasText; background: Canvas; box-shadow: none; backdrop-filter: none; }
        .status-dot { background: Highlight; box-shadow: none; }
        button { border: 2px solid ButtonText; color: ButtonText; background: ButtonFace; forced-color-adjust: auto; }
        button:focus-visible { outline-color: Highlight; }
      }
      @media (max-width: 640px) {
        .card { inset-inline: 12px; inset-block-end: calc(4.75rem + env(safe-area-inset-bottom, 0px)); width: auto; grid-template-columns: auto minmax(0, 1fr); }
        .actions { grid-column: 1 / -1; width: 100%; }
        .apply { flex: 1; }
      }
    `;

  const card = document.createElement("div");
  card.className = "card";
  card.setAttribute("part", "card");
  card.setAttribute("data-state", "ready");
  card.setAttribute("role", "region");
  card.setAttribute("aria-labelledby", "toonstudio-sw-update-title");

  const statusDot = document.createElement("span");
  statusDot.className = "status-dot";
  statusDot.setAttribute("aria-hidden", "true");

  const copyEl = document.createElement("span");
  copyEl.className = "copy";
  copyEl.setAttribute("part", "copy");
  copyEl.setAttribute("role", "status");
  copyEl.setAttribute("aria-live", "polite");
  copyEl.setAttribute("aria-atomic", "true");

  const title = document.createElement("strong");
  title.className = "title";
  title.id = "toonstudio-sw-update-title";

  const description = document.createElement("span");
  description.className = "description";
  copyEl.append(title, description);

  const actions = document.createElement("span");
  actions.className = "actions";
  actions.setAttribute("part", "actions");

  const apply = document.createElement("button");
  apply.className = "apply";
  apply.type = "button";
  const spinner = document.createElement("span");
  spinner.className = "spinner";
  spinner.setAttribute("aria-hidden", "true");
  const applyLabel = document.createElement("span");
  applyLabel.className = "apply-label";
  apply.append(spinner, applyLabel);

  const dismiss = document.createElement("button");
  dismiss.className = "dismiss";
  dismiss.type = "button";

  actions.append(apply, dismiss);
  card.append(statusDot, copyEl, actions);
  root.append(style, card);

  const setReady = (variant: "ready" | "cancelled" = "ready"): void => {
    card.dataset.state = "ready";
    title.textContent = variant === "cancelled" ? copy.cancelledTitle : copy.readyTitle;
    description.textContent = variant === "cancelled" ? copy.cancelledDescription : copy.readyDescription;
    applyLabel.textContent = variant === "cancelled" ? copy.retry : copy.apply;
    apply.disabled = false;
    apply.removeAttribute("aria-busy");
    apply.removeAttribute("aria-disabled");
    dismiss.disabled = false;
  };
  const setBlocked = (snapshot: StudioUpdateSafetySnapshot): void => {
    card.dataset.state = "blocked";
    title.textContent = copy.blockedTitle;
    description.textContent = snapshot.message;
    applyLabel.textContent = copy.blockedApply;
    apply.disabled = true;
    apply.setAttribute("aria-disabled", "true");
    apply.removeAttribute("aria-busy");
    dismiss.disabled = false;
  };
  const setApplying = (): void => {
    card.dataset.state = "applying";
    title.textContent = copy.applyingTitle;
    description.textContent = copy.applyingDescription;
    applyLabel.textContent = copy.applyingTitle;
    apply.disabled = true;
    apply.setAttribute("aria-busy", "true");
    dismiss.disabled = true;
  };
  const setFailed = (): void => {
    card.dataset.state = "error";
    title.textContent = copy.failedTitle;
    description.textContent = copy.failedDescription;
    applyLabel.textContent = copy.retry;
    apply.disabled = false;
    apply.removeAttribute("aria-busy");
    apply.removeAttribute("aria-disabled");
    dismiss.disabled = false;
  };

  const refreshSafety = (snapshot = getStudioUpdateSafetySnapshot()): void => {
    if (card.dataset.state === "applying") return;
    if (snapshot.safe) setReady();
    else setBlocked(snapshot);
  };
  refreshSafety();
  const unsubscribeSafety = subscribeStudioUpdateSafety(refreshSafety);
  const safetyTimer = globalThis.setInterval(refreshSafety, 1_000);
  let removalObserver: MutationObserver | null = null;
  const dispose = () => {
    unsubscribeSafety();
    globalThis.clearInterval(safetyTimer);
    removalObserver?.disconnect();
    removalObserver = null;
    syncUpdatePromptOpenState();
  };
  dismiss.textContent = copy.dismiss;
  apply.addEventListener("click", () => {
    const safety = getStudioUpdateSafetySnapshot();
    if (!safety.safe) {
      setBlocked(safety);
      return;
    }
    if (apply.disabled) return;
    setApplying();
    void onApply().then(
      () => {
        // If navigation succeeds this context disappears before the timer fires.
        // If another unload guard kept the artist on the page, restore an actionable prompt.
        globalThis.setTimeout(() => {
          if (document.getElementById(host.id) !== host) return;
          const latest = getStudioUpdateSafetySnapshot();
          if (latest.safe) setReady("cancelled");
          else setBlocked(latest);
        }, RELOAD_CANCELLED_FEEDBACK_MS);
      },
      () => {
        const latest = getStudioUpdateSafetySnapshot();
        if (latest.safe) setFailed();
        else setBlocked(latest);
      },
    );
  });
  dismiss.addEventListener("click", () => {
    host.remove();
    dispose();
  });
  document.body.append(host);
  syncUpdatePromptOpenState();
  if (typeof MutationObserver === "function") {
    removalObserver = new MutationObserver(() => {
      if (!host.isConnected) dispose();
    });
    removalObserver.observe(document.body, { childList: true });
  }
}

/** 새 워커의 활성화 작업과 현재 문서의 제어권 교체가 모두 끝날 때까지 기다린다. */
function waitForUpdatedController(worker: ServiceWorker): Promise<void> {
  const container = navigator.serviceWorker;
  return new Promise((resolve, reject) => {
    const dispose = (): void => {
      globalThis.clearTimeout(timer);
      worker.removeEventListener("statechange", check);
      container.removeEventListener("controllerchange", check);
    };
    const check = (): void => {
      if (worker.state === "redundant") {
        dispose();
        reject(new Error("service-worker-update-redundant"));
      } else if (worker.state === "activated" && container.controller === worker) {
        dispose();
        resolve();
      }
    };
    const timer = globalThis.setTimeout(() => {
      dispose();
      reject(new Error("service-worker-activation-timeout"));
    }, UPDATE_ACTIVATION_TIMEOUT_MS);
    worker.addEventListener("statechange", check);
    container.addEventListener("controllerchange", check);
    // skipWaiting 응답 전에 전환이 끝난 경우도 놓치지 않는다.
    check();
  });
}

/** 저장 상태를 확인하고 워커 전환이 완료된 뒤 새 문서를 연다. beforeunload 보호도 유지한다. */
export async function applyStudioServiceWorkerUpdate(): Promise<void> {
  const worker = waitingWorker;
  if (!worker) return;
  const safety = getStudioUpdateSafetySnapshot();
  if (!safety.safe) {
    throw new Error(`studio-update-blocked:${safety.reason ?? "unsafe"}:${safety.message}`);
  }
  const response = await messageWorker(worker, STUDIO_SERVICE_WORKER_MESSAGE.applyUpdate);
  if (
    response
    && typeof response === "object"
    && "ok" in response
    && (response as { readonly ok?: unknown }).ok === false
  ) {
    throw new Error(String((response as { readonly error?: unknown }).error ?? "service worker update failed"));
  }
  // skipWaiting 응답은 activate 작업 완료를 보장하지 않는다. 캐시 정리·제어권 교체가
  // 진행 중인 WebKit 문서를 닫으면 새 문서의 워커가 activating에 남을 수 있다.
  await waitForUpdatedController(worker);
  const latestSafety = getStudioUpdateSafetySnapshot();
  if (!latestSafety.safe) {
    throw new Error(`studio-update-blocked:${latestSafety.reason ?? "unsafe"}:${latestSafety.message}`);
  }
  globalThis.location.reload();
}

/**
 * 서비스 워커 업데이트를 주기적으로 확인한다.
 *
 * 브라우저는 기본적으로 네비게이션 시점에만 새 워커를 체크하는데, SPA에서는
 * 전체 네비게이션이 드물어 업데이트 팝업이 늦게 뜨거나 안 뜰 수 있다.
 * - 30분마다 `registration.update()` 호출
 * - 탭이 다시 보이거나 포커스를 받을 때, 온라인 복귀 시 즉시 체크
 * - 체크 중 에러는 조용히 무시 (다음 주기에 재시도)
 */
function scheduleUpdateChecks(registration: ServiceWorkerRegistration): void {
  let checking = false;
  let checkAfterResume = false;
  let intervalId: number | undefined;

  const checkForUpdate = async (): Promise<void> => {
    if (intervalId === undefined || checking || document.visibilityState === "hidden") return;
    checking = true;
    try {
      await registration.update();
    } catch {
      // 오프라인에서도 다음 포커스·온라인·주기 확인을 계속한다.
    } finally {
      checking = false;
      if (checkAfterResume) {
        checkAfterResume = false;
        void checkForUpdate();
      }
    }
  };

  const start = (): void => {
    intervalId = window.setInterval(checkForUpdate, 30 * 60 * 1_000);
    document.addEventListener("visibilitychange", checkForUpdate);
    window.addEventListener("focus", checkForUpdate);
    window.addEventListener("online", checkForUpdate);
  };
  const onPageShow = (event: PageTransitionEvent): void => {
    if (!event.persisted || intervalId !== undefined) return;
    start();
    if (checking) checkAfterResume = true;
    else void checkForUpdate();
  };
  const onPageHide = (event: PageTransitionEvent): void => {
    window.clearInterval(intervalId);
    intervalId = undefined;
    checkAfterResume = false;
    document.removeEventListener("visibilitychange", checkForUpdate);
    window.removeEventListener("focus", checkForUpdate);
    window.removeEventListener("online", checkForUpdate);
    if (!event.persisted) {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("pagehide", onPageHide);
    }
  };

  start();
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("pagehide", onPageHide);
}

function watchForUpdate(registration: ServiceWorkerRegistration): void {
  const announce = (worker: ServiceWorker | null): void => {
    // `controller` being present is what distinguishes "an update is waiting"
    // from "this is the very first install", which must stay silent.
    if (!worker || !navigator.serviceWorker.controller) return;
    waitingWorker = worker;
    publishStatus("update-waiting");
    renderStudioServiceWorkerUpdatePrompt(applyStudioServiceWorkerUpdate);
  };

  announce(registration.waiting);
  registration.addEventListener("updatefound", () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener("statechange", () => {
      if (installing.state === "installed") announce(registration.waiting);
    });
  });
}

export function registerStudioServiceWorker(): void {
  if (!("serviceWorker" in navigator)) {
    publishStatus("unsupported");
    return;
  }
  if (consumeResetRequest()) return;

  const api: StudioServiceWorkerClientApi = {
    get status() {
      return current;
    },
    applyUpdate: applyStudioServiceWorkerUpdate,
    reset: resetStudioServiceWorker,
    inspect: async () => {
      const worker = navigator.serviceWorker.controller;
      return worker
        ? messageWorker(worker, STUDIO_SERVICE_WORKER_MESSAGE.inspect)
        : undefined;
    },
  };
  Object.defineProperty(globalThis, "__toonspectrumServiceWorker", {
    value: api,
    configurable: true,
  });

  publishStatus("registering");
  navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: "/" }).then(
    (registration) => {
      if (!registration) {
        publishStatus("failed");
        return;
      }
      publishStatus(
        navigator.serviceWorker.controller ? "active" : "registering",
      );
      watchForUpdate(registration);
      scheduleUpdateChecks(registration);
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        publishStatus("active");
      });
    },
    () => {
      publishStatus("failed");
    },
  );
}
