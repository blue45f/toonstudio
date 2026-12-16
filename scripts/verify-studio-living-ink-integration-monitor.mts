import { type Page } from "playwright";

import { OPTIONAL_STATIC_PREVIEW_API_PATHS, type BrowserDiagnostics, log, APP_SETTINGS_KEY, AUTOSAVE_PREFIX, CLEAN_SESSION_KEY, MOBILE_HINT_KEY, QUICKSTART_KEY } from "./verify-studio-living-ink-integration-receipts.mts";

export function expectedStudioLivingInkVerifierDiagnostic(
  message: string,
  studioUrl: string,
): boolean {
  let previewUrl: URL;
  try {
    previewUrl = new URL(studioUrl);
  } catch {
    return false;
  }
  if (
    previewUrl.protocol !== "http:"
    || previewUrl.hostname !== "127.0.0.1"
    || previewUrl.port.length === 0
  ) return false;
  const httpCandidates = message.match(/https?:\/\/[^\s]+/gu) ?? [];
  if (httpCandidates.some((candidate) => {
    try {
      const url = new URL(candidate.replace(/['"\]})>,.;:]+$/u, ""));
      return url.origin === previewUrl.origin
        && url.search === ""
        && url.hash === ""
        && OPTIONAL_STATIC_PREVIEW_API_PATHS.some((path) => path === url.pathname);
    } catch {
      return false;
    }
  })) return true;
  // Chromium's software/headless GL backend warns when the verifier intentionally performs the
  // receipt-authoritative RGBA8 readback. The WebGPU capability probe also reports its expected
  // no-adapter fallback in headless CI. Suppress only these exact loopback-preview diagnostics;
  // every other warning remains fatal evidence.
  if (message === `No available adapters. @ ${studioUrl}`) return true;
  if (
    /^\[\.WebGL-0x[a-f0-9]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels @ /u
      .test(message)
    && message.endsWith(studioUrl)
  ) return true;
  const socketUrl = `ws://127.0.0.1:${previewUrl.port}/socket.io/?EIO=4&transport=websocket`;
  return message.includes(socketUrl);
}

export function collectBrowserDiagnostics(
  page: Page,
  label: string,
  studioUrl: string,
): BrowserDiagnostics {
  const diagnostics: BrowserDiagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requestFailures: [],
    fiveHundredResponses: [],
  };
  page.on("console", (entry) => {
    if (entry.type() !== "error" && entry.type() !== "warning") return;
    const location = entry.location().url;
    const message = location ? `${entry.text()} @ ${location}` : entry.text();
    if (message.includes("[LEASE_BUSY]")) {
      log(`${label} durable-writer collision: ${message}`);
    }
    if (expectedStudioLivingInkVerifierDiagnostic(message, studioUrl)) return;
    (entry.type() === "error" ? diagnostics.consoleErrors : diagnostics.consoleWarnings)
      .push(`${label}: ${message}`);
  });
  page.on("pageerror", (error) => {
    diagnostics.pageErrors.push(
      `${label}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
    );
  });
  page.on("requestfailed", (request) => {
    const message = `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown"}`;
    if (!expectedStudioLivingInkVerifierDiagnostic(message, studioUrl)) {
      diagnostics.requestFailures.push(`${label}: ${message}`);
    }
  });
  page.on("response", (response) => {
    if (response.status() < 500) return;
    const message = `${response.status()} ${response.url()}`;
    if (!expectedStudioLivingInkVerifierDiagnostic(message, studioUrl)) {
      diagnostics.fiveHundredResponses.push(`${label}: ${message}`);
    }
  });
  return diagnostics;
}

export function mergeDiagnostics(target: BrowserDiagnostics, source: BrowserDiagnostics): void {
  target.consoleErrors.push(...source.consoleErrors);
  target.consoleWarnings.push(...source.consoleWarnings);
  target.pageErrors.push(...source.pageErrors);
  target.requestFailures.push(...source.requestFailures);
  target.fiveHundredResponses.push(...source.fiveHundredResponses);
}

export async function installStudioMonitor(
  page: Page,
  seed?: Readonly<{ key: string; raw: string }>,
): Promise<void> {
  const monitorBootstrap = (input: Readonly<{
    appSettingsKey: string;
    autosavePrefix: string;
    cleanSessionKey: string;
    mobileHintKey: string;
    quickstartKey: string;
    seed: Readonly<{ key: string; raw: string }> | null;
  }>) => {
    type MutableContact = {
      pointerId: number;
      pointerType: string;
      down: readonly [number, number];
      moves: Array<readonly [number, number]>;
      up: readonly [number, number] | null;
      coalescedCalls: number;
      coalescedSamples: number;
      downAtMs: number;
      upAtMs: number | null;
    };
    type MutableMonitor = {
      initSteps: string[];
      sequence: number;
      livingInkInitializes: number;
      livingInkReady: number;
      requests: Array<Record<string, unknown>>;
      frames: Array<Record<string, unknown>>;
      workerErrors: string[];
      competingSpecialistMessages: string[];
      pointerContacts: MutableContact[];
      presentations: Array<Record<string, unknown>>;
      canonicalHandoffs: Array<Record<string, unknown>>;
      controlStates: Array<Record<string, unknown>>;
      controlPresenceStates: Array<Record<string, unknown>>;
      overlayDraws: number;
      statusMessages: string[];
      overlaySurfaces: Array<Record<string, unknown>>;
    };
    const scope = globalThis as typeof globalThis & {
      __studioLivingInkIntegrationMonitor?: MutableMonitor;
    };
    const monitor: MutableMonitor = {
      initSteps: ["monitor-created"],
      sequence: 0,
      livingInkInitializes: 0,
      livingInkReady: 0,
      requests: [],
      frames: [],
      workerErrors: [],
      competingSpecialistMessages: [],
      pointerContacts: [],
      presentations: [],
      canonicalHandoffs: [],
      controlStates: [],
      controlPresenceStates: [],
      overlayDraws: 0,
      statusMessages: [],
      overlaySurfaces: [],
    };
    scope.__studioLivingInkIntegrationMonitor = monitor;
    try {
    const nextSequence = (): number => {
      monitor.sequence += 1;
      return monitor.sequence;
    };

    try {
      window.localStorage.setItem(input.quickstartKey, "1");
      window.localStorage.setItem(input.mobileHintKey, "1");
      let settings: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(window.localStorage.getItem(input.appSettingsKey) ?? "{}");
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) settings = parsed;
      } catch {
        // Replace malformed QA-only settings below.
      }
      const general = settings.general && typeof settings.general === "object"
        && !Array.isArray(settings.general)
        ? settings.general as Record<string, unknown>
        : {};
      window.localStorage.setItem(input.appSettingsKey, JSON.stringify({
        ...settings,
        general: { ...general, brushCursorStyle: "none" },
      }));
      if (input.seed) {
        window.sessionStorage.setItem(input.cleanSessionKey, "1");
        window.localStorage.setItem(input.seed.key, input.seed.raw);
      } else if (window.sessionStorage.getItem(input.cleanSessionKey) !== "1") {
        for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
          const key = window.localStorage.key(index);
          if (key?.startsWith(input.autosavePrefix)) window.localStorage.removeItem(key);
        }
        window.sessionStorage.setItem(input.cleanSessionKey, "1");
      }
    } catch {
      // Product assertions remain strict if local storage is unavailable.
    }
    monitor.initSteps.push("storage-configured");

    const nativeWorker = globalThis.Worker;
    if (typeof nativeWorker === "function") {
      const instrumentedWorker = new Proxy(nativeWorker, {
        construct(target, argumentsList) {
          const worker = Reflect.construct(target, argumentsList, target) as Worker;
          const mutableWorker = worker as unknown as {
            postMessage(message: unknown, transferOrOptions?: unknown): void;
          };
          const nativePostMessage = mutableWorker.postMessage.bind(worker);
          mutableWorker.postMessage = (message: unknown, transferOrOptions?: unknown): void => {
            if (message && typeof message === "object" && !Array.isArray(message)) {
              const value = message as Record<string, unknown>;
              const type = typeof value.type === "string" ? value.type : "";
              if (type === "living-ink/initialize") monitor.livingInkInitializes += 1;
              if (type.startsWith("living-ink/")) {
                const operation = value.operation && typeof value.operation === "object"
                  ? value.operation as Record<string, unknown>
                  : {};
                const options = value.options && typeof value.options === "object"
                  ? value.options as Record<string, unknown>
                  : {};
                monitor.requests.push({
                  requestId: typeof value.requestId === "number" ? value.requestId : null,
                  type,
                  operationKind: typeof operation.kind === "string" ? operation.kind : null,
                  operationSequence: typeof operation.sequence === "number"
                    ? operation.sequence
                    : null,
                  markCount: Array.isArray(operation.marks) ? operation.marks.length : 0,
                  quality: typeof options.quality === "string" ? options.quality : null,
                });
              } else if (
                type === "studio-hokusai-live/begin"
                || type.startsWith("studio-live-ink/")
                || type.startsWith("studio-dynamic-brush/")
              ) {
                monitor.competingSpecialistMessages.push(type);
              }
            }
            if (transferOrOptions === undefined) nativePostMessage(message);
            else nativePostMessage(message, transferOrOptions);
          };
          worker.addEventListener("message", (event: MessageEvent<unknown>) => {
            if (!event.data || typeof event.data !== "object" || Array.isArray(event.data)) return;
            const value = event.data as Record<string, unknown>;
            if (value.type === "living-ink/ready") {
              monitor.livingInkReady += 1;
              return;
            }
            if (value.type === "living-ink/error") {
              monitor.workerErrors.push(
                `${String(value.code ?? "unknown")}:${String(value.message ?? "unknown")}`,
              );
              return;
            }
            if (value.type !== "living-ink/frame") return;
            const frame = value.frame && typeof value.frame === "object"
              ? value.frame as Record<string, unknown>
              : {};
            const receipt = frame.receipt && typeof frame.receipt === "object"
              ? frame.receipt as Record<string, unknown>
              : {};
            monitor.frames.push({
              sequence: nextSequence(),
              requestId: typeof value.requestId === "number" ? value.requestId : null,
              operationKind: typeof receipt.operationKind === "string" ? receipt.operationKind : null,
              revision: typeof receipt.revision === "number" ? receipt.revision : null,
              displaySha256: typeof receipt.displaySha256 === "string"
                ? receipt.displaySha256
                : null,
              operationSha256: typeof receipt.operationSha256 === "string"
                ? receipt.operationSha256
                : null,
              backend: typeof receipt.backend === "string" ? receipt.backend : null,
              gpuError: typeof receipt.gpuError === "number" ? receipt.gpuError : null,
            });
          });
          return worker;
        },
      });
      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        writable: true,
        value: instrumentedWorker,
      });
    }
    monitor.initSteps.push("worker-instrumented");

    let activeContact: MutableContact | null = null;
    const targetsCanvas = (event: PointerEvent): boolean => event.composedPath().some((target) => (
      target instanceof Element && target.classList.contains("konvajs-content")
    ));
    globalThis.addEventListener("pointerdown", (event) => {
      if (!(event instanceof PointerEvent) || event.button !== 0 || !targetsCanvas(event)) return;
      activeContact = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        down: [event.clientX, event.clientY],
        moves: [],
        up: null,
        coalescedCalls: 0,
        coalescedSamples: 0,
        downAtMs: performance.now(),
        upAtMs: null,
      };
      monitor.pointerContacts.push(activeContact);
    }, true);
    globalThis.addEventListener("pointermove", (event) => {
      if (!(event instanceof PointerEvent) || activeContact?.pointerId !== event.pointerId) return;
      activeContact.moves.push([event.clientX, event.clientY]);
    }, true);
    const endContact = (event: Event): void => {
      if (!(event instanceof PointerEvent) || activeContact?.pointerId !== event.pointerId) return;
      activeContact.up = [event.clientX, event.clientY];
      activeContact.upAtMs = performance.now();
      activeContact = null;
    };
    globalThis.addEventListener("pointerup", endContact, true);
    globalThis.addEventListener("pointercancel", endContact, true);
    monitor.initSteps.push("pointer-instrumented");

    const nativeGetCoalescedEvents = PointerEvent.prototype.getCoalescedEvents;
    if (typeof nativeGetCoalescedEvents === "function") {
      Object.defineProperty(PointerEvent.prototype, "getCoalescedEvents", {
        configurable: true,
        writable: true,
        value(this: PointerEvent): PointerEvent[] {
          const coalesced = nativeGetCoalescedEvents.call(this);
          const contact = monitor.pointerContacts.find(({ pointerId }) => pointerId === this.pointerId);
          if (contact) {
            contact.coalescedCalls += 1;
            // An empty native batch is evidence that the API was called, not that one hardware
            // sample existed. Keep those authorities separate so synthetic Playwright input cannot
            // inflate the coalesced sample count.
            contact.coalescedSamples += coalesced.length;
          }
          return coalesced;
        },
      });
    }

    const nativeDrawImage = CanvasRenderingContext2D.prototype.drawImage;
    Object.defineProperty(CanvasRenderingContext2D.prototype, "drawImage", {
      configurable: true,
      writable: true,
      value(this: CanvasRenderingContext2D, ...args: Parameters<CanvasRenderingContext2D["drawImage"]>) {
        const result = Reflect.apply(nativeDrawImage, this, args);
        if (this.canvas.dataset.studioLivingInkOverlay === "true") {
          monitor.overlayDraws += 1;
        }
        return result;
      },
    });
    monitor.initSteps.push("canvas-instrumented");

    const scanProductReceipts = (): void => {
      const overlay = document.querySelector<HTMLCanvasElement>(
        '[data-studio-living-ink-overlay="true"]',
      );
      if (overlay?.dataset.studioLivingInkPresentation === "presented") {
        const routeKey = overlay.dataset.studioLivingInkRouteKey ?? null;
        const displaySha256 = overlay.dataset.studioLivingInkDisplaySha256 ?? null;
        const revision = Number(overlay.dataset.studioLivingInkPresentationRevision);
        const last = monitor.presentations.at(-1);
        if (
          !last
          || last.routeKey !== routeKey
          || last.displaySha256 !== displaySha256
          || last.revision !== revision
        ) {
          monitor.presentations.push({
            sequence: nextSequence(),
            atMs: performance.now(),
            routeKey,
            displaySha256,
            revision: Number.isSafeInteger(revision) ? revision : null,
          });
        }
      }
      if (overlay?.dataset.studioLivingInkCanonicalHandoff === "presented") {
        const pngSha256 = overlay.dataset.studioLivingInkCanonicalPngSha256 ?? null;
        const last = monitor.canonicalHandoffs.at(-1);
        if (!last || last.pngSha256 !== pngSha256) {
          monitor.canonicalHandoffs.push({
            sequence: nextSequence(),
            atMs: performance.now(),
            pngSha256,
          });
        }
      }
      const controls = document.querySelector<HTMLElement>(
        '[data-studio-living-ink-controls="true"]',
      );
      const lastPresence = monitor.controlPresenceStates.at(-1);
      if (!lastPresence || lastPresence.present !== Boolean(controls)) {
        monitor.controlPresenceStates.push({
          sequence: nextSequence(),
          present: Boolean(controls),
        });
      }
      if (controls) {
        const state = controls.dataset.studioLivingInkState ?? "";
        const water = controls.querySelector<HTMLButtonElement>('[aria-label="수채 번짐 물"]');
        const fix = controls.querySelector<HTMLButtonElement>('[data-studio-living-ink-fix="true"]');
        const clear = controls.querySelector<HTMLButtonElement>('[data-studio-living-ink-clear="true"]');
        const next = {
          sequence: nextSequence(),
          state,
          waterDisabled: water?.disabled !== false,
          fixDisabled: fix?.disabled !== false,
          clearDisabled: clear?.disabled !== false,
        };
        const last = monitor.controlStates.at(-1);
        if (
          !last
          || last.state !== next.state
          || last.waterDisabled !== next.waterDisabled
          || last.fixDisabled !== next.fixDisabled
          || last.clearDisabled !== next.clearDisabled
        ) monitor.controlStates.push(next);
      }
      const statusText = document.querySelector<HTMLElement>(
        '[data-studio-global-status-rail] [role="status"]',
      )?.textContent?.trim();
      if (statusText && monitor.statusMessages.at(-1) !== statusText) {
        monitor.statusMessages.push(statusText);
      }
      if (overlay) {
        const nextSurface = {
          sequence: nextSequence(),
          connected: overlay.isConnected,
          width: overlay.width,
          height: overlay.height,
          left: overlay.style.left,
          top: overlay.style.top,
          cssWidth: overlay.style.width,
          cssHeight: overlay.style.height,
        };
        const lastSurface = monitor.overlaySurfaces.at(-1);
        if (
          !lastSurface
          || lastSurface.connected !== nextSurface.connected
          || lastSurface.width !== nextSurface.width
          || lastSurface.height !== nextSurface.height
          || lastSurface.left !== nextSurface.left
          || lastSurface.top !== nextSurface.top
          || lastSurface.cssWidth !== nextSurface.cssWidth
          || lastSurface.cssHeight !== nextSurface.cssHeight
        ) monitor.overlaySurfaces.push(nextSurface);
      }
    };
    const startObserver = (): void => {
      scanProductReceipts();
      const observer = new MutationObserver(() => queueMicrotask(scanProductReceipts));
      observer.observe(document.documentElement, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: [
          "data-studio-living-ink-state",
          "data-studio-living-ink-presentation",
          "data-studio-living-ink-route-key",
          "data-studio-living-ink-display-sha256",
          "data-studio-living-ink-presentation-revision",
          "data-studio-living-ink-canonical-handoff",
          "data-studio-living-ink-canonical-png-sha256",
          "disabled",
        ],
      });
    };
    if (document.documentElement) startObserver();
    else globalThis.addEventListener("DOMContentLoaded", startObserver, { once: true });
    monitor.initSteps.push("observer-instrumented");
    } catch (cause) {
      monitor.initSteps.push(
        `init-error:${cause instanceof Error ? `${cause.name}:${cause.message}` : String(cause)}`,
      );
    }
  };
  const input = {
    appSettingsKey: APP_SETTINGS_KEY,
    autosavePrefix: AUTOSAVE_PREFIX,
    cleanSessionKey: CLEAN_SESSION_KEY,
    mobileHintKey: MOBILE_HINT_KEY,
    quickstartKey: QUICKSTART_KEY,
    seed: seed ?? null,
  };
  // tsx preserves nested function names with an esbuild `__name` helper. Playwright serializes
  // only the callback body, so that module-scoped helper would otherwise be missing in Chromium.
  // Install a local no-op name helper in the same init script; it affects QA instrumentation only.
  await page.addInitScript({
    content: [
      "var __name = function(target) { return target; };",
      `(${monitorBootstrap.toString()})(${JSON.stringify(input)});`,
    ].join("\n"),
  });
}
