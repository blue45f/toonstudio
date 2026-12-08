#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_ROUTES = [
  { route: "/", label: "Home" },
  { route: "/discover", label: "Discover" },
  { route: "/explore", label: "Explore" },
  { route: "/ranking", label: "Ranking" },
  { route: "/search", label: "Search" },
  { route: "/library", label: "Library" },
  { route: "/studio", label: "Studio Home" },
  { route: "/studio/canvas", label: "Studio 2D Canvas" },
  { route: "/studio/space", label: "Virtual Studio" },
  { route: "/studio/bg3d", label: "Studio BG3D Stage" },
  { route: "/studio/poser", label: "Studio 3D Poser" },
  { route: "/studio/3d/dcc/model", label: "Studio 3D DCC" },
  { route: "/studio/lift3d", label: "Studio 2D-to-3D" },
  { route: "/studio/anchor-lab", label: "Studio Anchor Lab" },
  { route: "/studio/motion-webtoon", label: "Studio Motion Webtoon" },
  { route: "/showcase/promo", label: "Studio Promo Trailer" },
  { route: "/publish", label: "Publish Center" },
  { route: "/my", label: "My Space" },
];

export const VIEWPORTS = {
  desktop: { width: 1440, height: 900, hasTouch: false, isMobile: false },
  mobile: { width: 375, height: 812, hasTouch: true, isMobile: true },
};

function parseCliArgs(argv) {
  const opts = {
    baseUrl: process.env.PERF_BASE_URL || "http://127.0.0.1:4176",
    spawnPreview: false,
    previewPort: 4176,
    outDir: path.join(ROOT, ".qa/performance"),
    label: "current",
    comparePath: "",
    routesFilter: null,
    viewportsFilter: null,
    coldMs: 3000,
    interactionMs: 2000,
    rafMs: 1500,
    navTimeoutMs: 45000,
  };
  for (const arg of argv) {
    if (arg.startsWith("--base-url=")) opts.baseUrl = arg.slice("--base-url=".length);
    else if (arg === "--spawn-preview") opts.spawnPreview = true;
    else if (arg.startsWith("--port=")) {
      opts.previewPort = Number.parseInt(arg.slice("--port=".length), 10) || 4176;
      opts.baseUrl = `http://127.0.0.1:${opts.previewPort}`;
    } else if (arg.startsWith("--out-dir=")) opts.outDir = path.resolve(arg.slice("--out-dir=".length));
    else if (arg.startsWith("--label=")) opts.label = arg.slice("--label=".length).replace(/[^a-zA-Z0-9_-]/g, "_");
    else if (arg.startsWith("--compare=")) opts.comparePath = path.resolve(arg.slice("--compare=".length));
    else if (arg.startsWith("--routes=")) {
      opts.routesFilter = new Set(arg.slice("--routes=".length).split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith("--viewports=")) {
      opts.viewportsFilter = new Set(arg.slice("--viewports=".length).split(",").map((s) => s.trim()).filter(Boolean));
    }
  }
  return opts;
}

async function waitForHttpReady(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { method: "GET" });
      if (response.ok) return;
    } catch {
      // retry until preview binds
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not become ready at ${url} within ${timeoutMs}ms`);
}

function startPreviewServer(port) {
  const viteBin = path.join(ROOT, "node_modules/.bin/vite");
  const child = spawn(
    viteBin,
    ["preview", "--config", "apps/web/vite.config.ts", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: ROOT,
      env: { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout?.on("data", () => {});
  child.stderr?.on("data", () => {});
  return child;
}

function createPerfInitScript() {
  return () => {
    const state = {
      fcpMs: null,
      lcpMs: null,
      lcpElement: null,
      clsTotal: 0,
      clsMaxSession: 0,
      sessionValue: 0,
      sessionEntries: [],
      longTasks: [],
      loaf: [],
      routeReadyMs: null,
      routeReadyState: null,
    };

    Object.defineProperty(window, "__perfAudit", {
      value: state,
      writable: false,
      configurable: true,
    });

    try {
      const paintObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === "first-contentful-paint" && state.fcpMs === null) {
            state.fcpMs = Math.round(entry.startTime * 10) / 10;
          }
        }
      });
      paintObserver.observe({ type: "paint", buffered: true });
    } catch { /* entryType unsupported */ }

    try {
      const lcpObserver = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries.at(-1);
        if (last) {
          state.lcpMs = Math.round(last.startTime * 10) / 10;
          const el = last.element;
          state.lcpElement = el
            ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`
            : null;
        }
      });
      lcpObserver.observe({ type: "largest-contentful-paint", buffered: true });
    } catch { /* entryType unsupported */ }

    try {
      const clsObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          state.clsTotal += entry.value;
          const first = state.sessionEntries[0];
          const prev = state.sessionEntries.at(-1);
          if (
            state.sessionValue &&
            prev &&
            entry.startTime - prev.startTime < 1000 &&
            first &&
            entry.startTime - first.startTime < 5000
          ) {
            state.sessionValue += entry.value;
            state.sessionEntries.push(entry);
          } else {
            state.sessionValue = entry.value;
            state.sessionEntries = [entry];
          }
          if (state.sessionValue > state.clsMaxSession) {
            state.clsMaxSession = state.sessionValue;
          }
        }
      });
      clsObserver.observe({ type: "layout-shift", buffered: true });
    } catch { /* entryType unsupported */ }

    try {
      const longTaskObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const attribution = Array.isArray(entry.attribution)
            ? entry.attribution.map((attr) => ({
                name: attr.name || "",
                containerType: attr.containerType || "",
                containerSrc: attr.containerSrc || "",
                containerId: attr.containerId || "",
                containerName: attr.containerName || "",
              }))
            : [];
          state.longTasks.push({
            startTime: Math.round(entry.startTime * 10) / 10,
            duration: Math.round(entry.duration * 10) / 10,
            name: entry.name || "self",
            attribution,
          });
        }
      });
      longTaskObserver.observe({ type: "longtask", buffered: true });
    } catch { /* entryType unsupported */ }

    try {
      const loafObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const scripts = Array.isArray(entry.scripts)
            ? entry.scripts
                .map((s) => ({
                  invoker: s.invoker || "",
                  invokerType: s.invokerType || "",
                  sourceURL: s.sourceURL || "",
                  sourceFunctionName: s.sourceFunctionName || "",
                  duration: Math.round((s.duration || 0) * 10) / 10,
                }))
                .sort((a, b) => b.duration - a.duration)
                .slice(0, 4)
            : [];
          state.loaf.push({
            startTime: Math.round(entry.startTime * 10) / 10,
            duration: Math.round(entry.duration * 10) / 10,
            blockingDuration: Math.round((entry.blockingDuration || 0) * 10) / 10,
            scripts,
          });
        }
      });
      loafObserver.observe({ type: "long-animation-frame", buffered: true });
    } catch { /* entryType unsupported */ }

    const checkReady = () => {
      if (state.routeReadyMs !== null) return true;
      const stage = document.querySelector(".route-stage");
      const routeState = stage?.getAttribute("data-route-state");
      if (routeState && ["ready", "degraded", "blocked", "error", "stalled"].includes(routeState)) {
        state.routeReadyMs = Math.round(performance.now() * 10) / 10;
        state.routeReadyState = routeState;
        return true;
      }
      return false;
    };

    const observer = new MutationObserver(() => {
      if (checkReady()) observer.disconnect();
    });
    if (document.documentElement) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-route-state"],
      });
    } else {
      document.addEventListener("DOMContentLoaded", () => {
        if (!checkReady() && document.documentElement) {
          observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["data-route-state"],
          });
        }
      });
    }
  };
}

function summarizeLongTasks(tasks, loafEntries, origin) {
  let maxLongTaskMs = 0;
  let totalBlockingTimeApproxMs = 0;
  const sourceHits = new Map();

  for (const t of tasks) {
    if (t.duration > maxLongTaskMs) maxLongTaskMs = t.duration;
    if (t.duration > 50) totalBlockingTimeApproxMs += t.duration - 50;
  }

  for (const frame of loafEntries) {
    for (const s of frame.scripts || []) {
      const rawUrl = s.sourceURL || s.invoker || "self";
      const cleanUrl = rawUrl.startsWith(origin) ? rawUrl.slice(origin.length) : rawUrl;
      const fn = s.sourceFunctionName ? `#${s.sourceFunctionName}` : "";
      const key = `${cleanUrl}${fn}`.slice(0, 120);
      const prev = sourceHits.get(key) || { source: key, count: 0, totalMs: 0, maxMs: 0 };
      prev.count += 1;
      prev.totalMs += s.duration || frame.duration;
      prev.maxMs = Math.max(prev.maxMs, s.duration || frame.duration);
      sourceHits.set(key, prev);
    }
  }

  if (sourceHits.size === 0 && tasks.length > 0) {
    for (const t of tasks) {
      const key = t.attribution?.[0]?.containerSrc || t.attribution?.[0]?.name || t.name || "self";
      const prev = sourceHits.get(key) || { source: key, count: 0, totalMs: 0, maxMs: 0 };
      prev.count += 1;
      prev.totalMs += t.duration;
      prev.maxMs = Math.max(prev.maxMs, t.duration);
      sourceHits.set(key, prev);
    }
  }

  const longTaskSources = [...sourceHits.values()]
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 5)
    .map((x) => `${x.source} (${x.count}x, max ${Math.round(x.maxMs)}ms)`);

  return {
    longTaskCount: tasks.length,
    maxLongTaskMs: Math.round(maxLongTaskMs * 10) / 10,
    totalBlockingTimeApproxMs: Math.round(totalBlockingTimeApproxMs * 10) / 10,
    longTaskSources,
  };
}

async function auditSingleRoute(browser, baseUrl, routeEntry, viewportName, viewport, opts) {
  const targetUrl = new URL(routeEntry.route, baseUrl).href;
  const origin = new URL(baseUrl).origin;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    locale: "ko-KR",
    hasTouch: viewport.hasTouch,
    isMobile: viewport.isMobile,
    serviceWorkers: "block",
  });

  await context.addInitScript(createPerfInitScript());

  const page = await context.newPage();
  const cdp = await context.newCDPSession(page).catch(() => null);
  if (cdp) {
    await cdp.send("Performance.enable").catch(() => {});
  }

  const failedRequests = [];
  const consoleErrors = [];
  const pageErrors = [];

  page.on("requestfailed", (req) => {
    const reqUrl = req.url();
    const errText = req.failure()?.errorText || "failed";
    if (errText === "net::ERR_ABORTED") return;
    failedRequests.push({ url: reqUrl.startsWith(origin) ? reqUrl.slice(origin.length) : reqUrl, reason: errText });
  });
  page.on("response", (res) => {
    const status = res.status();
    if (status >= 400) {
      const resUrl = res.url();
      failedRequests.push({ url: resUrl.startsWith(origin) ? resUrl.slice(origin.length) : resUrl, status });
    }
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 200));
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message.slice(0, 200));
  });

  const navStart = Date.now();
  await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: opts.navTimeoutMs });

  await page.waitForFunction(
    () => {
      const stage = document.querySelector(".route-stage");
      const s = stage?.getAttribute("data-route-state");
      return Boolean(s && ["ready", "degraded", "blocked", "error", "stalled"].includes(s));
    },
    null,
    { timeout: 25000 },
  ).catch(() => {});

  // Ensure initial 3 seconds window from navigation start completes
  const elapsedSinceStart = Date.now() - navStart;
  if (elapsedSinceStart < opts.coldMs) {
    await page.waitForTimeout(opts.coldMs - elapsedSinceStart);
  }
  await page.waitForTimeout(150);

  const phase1Snap = await page.evaluate(() => {
    const audit = window.__perfAudit;
    const nav = performance.getEntriesByType("navigation")[0];
    return {
      finalPathname: window.location.pathname,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd * 10) / 10 : null,
      loadEventMs: nav ? Math.round(nav.loadEventEnd * 10) / 10 : null,
      routeReadyMs: audit?.routeReadyMs ?? Math.round(performance.now() * 10) / 10,
      routeReadyState: audit?.routeReadyState ?? document.querySelector(".route-stage")?.getAttribute("data-route-state") ?? "unknown",
      firstContentfulPaintMs: audit?.fcpMs ?? null,
      largestContentfulPaintMs: audit?.lcpMs ?? null,
      lcpElement: audit?.lcpElement ?? null,
      cls: Math.round((audit?.clsMaxSession ?? 0) * 10000) / 10000,
      longTaskIndex: audit?.longTasks.length ?? 0,
      loafIndex: audit?.loaf.length ?? 0,
      longTasks: audit?.longTasks.slice() ?? [],
      loaf: audit?.loaf.slice() ?? [],
    };
  });

  // Phase 2: Scroll + safe tab/toggle interaction for 2 seconds
  await page.evaluate(async (durationMs) => {
    const start = performance.now();
    const scrollRoot = document.scrollingElement || document.documentElement;
    const maxScroll = Math.max(0, scrollRoot.scrollHeight - window.innerHeight);

    const candidateTabs = [...document.querySelectorAll('[role="tab"]:not([aria-selected="true"]):not([disabled])')]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && !el.closest("a[href]");
      });
    if (candidateTabs.length > 0) {
      try { candidateTabs[0].click(); } catch { /* tab interaction ignored */ }
    }

    const nestedScrollables = [...document.querySelectorAll("#main-content *")]
      .filter((el) => {
        const style = getComputedStyle(el);
        return /^(auto|scroll)$/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 80;
      })
      .slice(0, 4);

    const steps = 6;
    const stepMs = Math.max(80, Math.floor(durationMs / (steps + 2)));
    for (let i = 1; i <= steps; i++) {
      const ratio = i <= steps / 2 ? i / (steps / 2) : (steps - i) / (steps / 2);
      if (maxScroll > 0) {
        window.scrollTo({ top: Math.round(maxScroll * ratio), behavior: "instant" });
      }
      for (const nested of nestedScrollables) {
        nested.scrollTop = Math.round((nested.scrollHeight - nested.clientHeight) * ratio);
      }
      await new Promise((r) => setTimeout(r, stepMs));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    for (const nested of nestedScrollables) nested.scrollTop = 0;

    const remaining = durationMs - (performance.now() - start);
    if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));
  }, opts.interactionMs);

  // Phase 3: 1.5s rAF framerate & input latency sampling (with gentle scroll motion)
  const rafMetrics = await page.evaluate(async (rafMs) => {
    return await new Promise((resolve) => {
      const deltas = [];
      let start = 0;
      let prev = 0;
      const scrollRoot = document.scrollingElement || document.documentElement;
      const maxScroll = Math.max(0, scrollRoot.scrollHeight - window.innerHeight);
      const tick = (now) => {
        if (!start) {
          start = now;
          prev = now;
          requestAnimationFrame(tick);
          return;
        }
        const dt = now - prev;
        deltas.push(dt);
        prev = now;
        const elapsed = now - start;
        if (maxScroll > 0) {
          const phase = Math.sin((elapsed / rafMs) * Math.PI);
          window.scrollTo({ top: Math.round(Math.min(480, maxScroll) * Math.max(0, phase)), behavior: "instant" });
        }
        if (elapsed >= rafMs) {
          window.scrollTo({ top: 0, behavior: "instant" });
          const sorted = deltas.slice().sort((a, b) => a - b);
          const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
          const p95FrameMs = sorted.length > 0 ? Math.round(sorted[p95Index] * 10) / 10 : 0;
          const maxFrameMs = sorted.length > 0 ? Math.round(sorted[sorted.length - 1] * 10) / 10 : 0;
          const avgFps = elapsed > 0 ? Math.round((deltas.length / (elapsed / 1000)) * 10) / 10 : 0;
          const droppedFramesOver33ms = deltas.filter((d) => d > 33.33).length;
          resolve({ avgFps, p95FrameMs, maxFrameMs, droppedFramesOver33ms, totalFrames: deltas.length });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, opts.rafMs);

  // Final snapshot: DOM, Memory, Overflow, Resources, LongTask totals
  const finalSnap = await page.evaluate((p1) => {
    const audit = window.__perfAudit;
    const allLongTasks = audit?.longTasks ?? [];
    const allLoaf = audit?.loaf ?? [];
    const phase2LongTasks = allLongTasks.slice(p1.longTaskIndex);
    const phase2Loaf = allLoaf.slice(p1.loafIndex);

    const resources = performance.getEntriesByType("resource");
    let jsDecodedKB = 0;
    let jsTransferKB = 0;
    let cssTransferKB = 0;
    let imgTransferKB = 0;
    let jsCount = 0;
    for (const r of resources) {
      const name = r.name || "";
      const decoded = (r.decodedBodySize || 0) / 1024;
      const transfer = (r.transferSize || r.encodedBodySize || 0) / 1024;
      if (r.initiatorType === "script" || /\.m?js(\?|$)/.test(name)) {
        jsDecodedKB += decoded;
        jsTransferKB += transfer;
        jsCount += 1;
      } else if (r.initiatorType === "link" || /\.css(\?|$)/.test(name)) {
        cssTransferKB += transfer;
      } else if (r.initiatorType === "img" || /\.(png|jpe?g|webp|avif|svg|gif)(\?|$)/i.test(name)) {
        imgTransferKB += transfer;
      }
    }

    const mem = performance.memory;
    const usedJSHeapMB = mem ? Math.round((mem.usedJSHeapSize / 1048576) * 100) / 100 : null;
    const totalJSHeapMB = mem ? Math.round((mem.totalJSHeapSize / 1048576) * 100) / 100 : null;

    return {
      domNodeCount: document.querySelectorAll("*").length,
      usedJSHeapMB,
      totalJSHeapMB,
      horizontalOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
      clsFinal: Math.round((audit?.clsMaxSession ?? 0) * 10000) / 10000,
      lcpFinalMs: audit?.lcpMs ?? p1.largestContentfulPaintMs,
      resourceSummary: {
        totalRequests: resources.length,
        jsRequests: jsCount,
        jsDecodedKB: Math.round(jsDecodedKB),
        jsTransferKB: Math.round(jsTransferKB),
        cssTransferKB: Math.round(cssTransferKB),
        imgTransferKB: Math.round(imgTransferKB),
      },
      allLongTasks,
      allLoaf,
      phase2LongTasks,
      phase2Loaf,
    };
  }, phase1Snap);

  let cdpHeapMB = finalSnap.usedJSHeapMB;
  if (cdp && cdpHeapMB === null) {
    const metricsRes = await cdp.send("Performance.getMetrics").catch(() => null);
    const heapMetric = metricsRes?.metrics?.find((m) => m.name === "JSHeapUsedSize");
    if (heapMetric) cdpHeapMB = Math.round((heapMetric.value / 1048576) * 100) / 100;
  }

  const initialLt = summarizeLongTasks(phase1Snap.longTasks, phase1Snap.loaf, origin);
  const interactionLt = summarizeLongTasks(finalSnap.phase2LongTasks, finalSnap.phase2Loaf, origin);
  const combinedLt = summarizeLongTasks(finalSnap.allLongTasks, finalSnap.allLoaf, origin);

  await context.close();

  return {
    route: routeEntry.route,
    label: routeEntry.label,
    viewport: viewportName,
    finalPathname: phase1Snap.finalPathname,
    routeReadyState: phase1Snap.routeReadyState,
    domContentLoadedMs: phase1Snap.domContentLoadedMs,
    loadEventMs: phase1Snap.loadEventMs,
    routeReadyMs: phase1Snap.routeReadyMs,
    firstContentfulPaintMs: phase1Snap.firstContentfulPaintMs,
    largestContentfulPaintMs: finalSnap.lcpFinalMs,
    lcpElement: phase1Snap.lcpElement,
    cls: finalSnap.clsFinal,
    longTaskCount: combinedLt.longTaskCount,
    maxLongTaskMs: combinedLt.maxLongTaskMs,
    totalBlockingTimeApproxMs: combinedLt.totalBlockingTimeApproxMs,
    longTaskSources: combinedLt.longTaskSources,
    initialLongTaskCount: initialLt.longTaskCount,
    initialMaxLongTaskMs: initialLt.maxLongTaskMs,
    initialTbtMs: initialLt.totalBlockingTimeApproxMs,
    interactionLongTaskCount: interactionLt.longTaskCount,
    interactionMaxLongTaskMs: interactionLt.maxLongTaskMs,
    interactionTbtMs: interactionLt.totalBlockingTimeApproxMs,
    avgFps: rafMetrics.avgFps,
    p95FrameMs: rafMetrics.p95FrameMs,
    maxFrameMs: rafMetrics.maxFrameMs,
    droppedFramesOver33ms: rafMetrics.droppedFramesOver33ms,
    domNodeCount: finalSnap.domNodeCount,
    usedJSHeapMB: cdpHeapMB,
    horizontalOverflowPx: finalSnap.horizontalOverflowPx,
    failedRequestsCount: failedRequests.length,
    failedRequests: failedRequests.slice(0, 10),
    consoleErrorCount: consoleErrors.length + pageErrors.length,
    consoleErrors: [...consoleErrors, ...pageErrors].slice(0, 8),
    resourceSummary: finalSnap.resourceSummary,
  };
}

function fmt(val, suffix = "") {
  if (val === null || val === undefined || Number.isNaN(val)) return "-";
  return `${val}${suffix}`;
}

function formatMarkdownTable(results) {
  const header = [
    "| Route | Viewport | DCL(ms) | Ready(ms) | FCP(ms) | LCP(ms) | CLS | LT# | MaxLT(ms) | TBT(ms) | FPS | p95(ms) | Drop>33 | DOM# | Heap(MB) | JS(KB) | Overflow | Err# |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  const rows = results.map((r) =>
    `| ${r.route} | ${r.viewport} | ${fmt(r.domContentLoadedMs)} | ${fmt(r.routeReadyMs)} | ${fmt(r.firstContentfulPaintMs)} | ${fmt(r.largestContentfulPaintMs)} | ${fmt(r.cls)} | ${r.longTaskCount} | ${r.maxLongTaskMs} | ${r.totalBlockingTimeApproxMs} | ${r.avgFps} | ${r.p95FrameMs} | ${r.droppedFramesOver33ms} | ${r.domNodeCount} | ${fmt(r.usedJSHeapMB)} | ${r.resourceSummary.jsTransferKB} | ${r.horizontalOverflowPx} | ${r.failedRequestsCount + r.consoleErrorCount} |`,
  );
  return [...header, ...rows].join("\n");
}

function formatComparisonTable(beforeResults, afterResults) {
  const beforeMap = new Map(beforeResults.map((r) => [`${r.route}::${r.viewport}`, r]));
  const header = [
    "| Route | VP | FCP B→A | LCP B→A | CLS B→A | LT# B→A | MaxLT B→A | TBT B→A | p95(ms) B→A | Heap(MB) B→A | JS(KB) B→A |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  const rows = afterResults.map((a) => {
    const b = beforeMap.get(`${a.route}::${a.viewport}`);
    if (!b) return `| ${a.route} | ${a.viewport} | - | - | - | - | - | - | - | - | - |`;
    return `| ${a.route} | ${a.viewport} | ${fmt(b.firstContentfulPaintMs)}→${fmt(a.firstContentfulPaintMs)} | ${fmt(b.largestContentfulPaintMs)}→${fmt(a.largestContentfulPaintMs)} | ${fmt(b.cls)}→${fmt(a.cls)} | ${b.longTaskCount}→${a.longTaskCount} | ${b.maxLongTaskMs}→${a.maxLongTaskMs} | ${b.totalBlockingTimeApproxMs}→${a.totalBlockingTimeApproxMs} | ${b.p95FrameMs}→${a.p95FrameMs} | ${fmt(b.usedJSHeapMB)}→${fmt(a.usedJSHeapMB)} | ${b.resourceSummary.jsTransferKB}→${a.resourceSummary.jsTransferKB} |`;
  });
  return [...header, ...rows].join("\n");
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  await fsp.mkdir(opts.outDir, { recursive: true });

  const routes = DEFAULT_ROUTES.filter((r) => !opts.routesFilter || opts.routesFilter.has(r.route));
  const viewportEntries = Object.entries(VIEWPORTS).filter(([name]) => !opts.viewportsFilter || opts.viewportsFilter.has(name));

  let previewProc = null;
  if (opts.spawnPreview) {
    previewProc = startPreviewServer(opts.previewPort);
    await waitForHttpReady(opts.baseUrl, 25000);
  }

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--no-proxy-server",
      "--disable-dev-shm-usage",
      "--enable-precise-memory-info",
    ],
  });

  const results = [];
  try {
    for (const routeEntry of routes) {
      for (const [viewportName, viewport] of viewportEntries) {
        process.stdout.write(`Auditing [${viewportName}] ${routeEntry.route} ... `);
        const metric = await auditSingleRoute(browser, opts.baseUrl, routeEntry, viewportName, viewport, opts);
        results.push(metric);
        process.stdout.write(
          `ready=${metric.routeReadyMs}ms fcp=${metric.firstContentfulPaintMs}ms lcp=${metric.largestContentfulPaintMs}ms cls=${metric.cls} lt=${metric.longTaskCount}(max ${metric.maxLongTaskMs}ms, tbt ${metric.totalBlockingTimeApproxMs}ms) fps=${metric.avgFps} p95=${metric.p95FrameMs}ms heap=${metric.usedJSHeapMB}MB dom=${metric.domNodeCount} err=${metric.failedRequestsCount + metric.consoleErrorCount}\n`,
        );
      }
    }
  } finally {
    await browser.close();
    if (previewProc) {
      previewProc.kill("SIGTERM");
    }
  }

  const payload = {
    label: opts.label,
    capturedAt: new Date().toISOString(),
    baseUrl: opts.baseUrl,
    results,
  };

  const jsonPath = path.join(opts.outDir, `${opts.label}.json`);
  const mdPath = path.join(opts.outDir, `${opts.label}.md`);
  await fsp.writeFile(jsonPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  let mdContent = `# Site-Wide Real-Browser Performance Audit (${opts.label})\n\nBase URL: ${opts.baseUrl}\nCaptured At: ${payload.capturedAt}\n\n${formatMarkdownTable(results)}\n\n## Top Long Task Sources\n\n`;
  for (const r of results) {
    if (r.longTaskSources.length > 0) {
      mdContent += `- **${r.route} (${r.viewport})**: ${r.longTaskSources.join(" | ")}\n`;
    }
  }

  if (opts.comparePath && fs.existsSync(opts.comparePath)) {
    const beforeData = JSON.parse(await fsp.readFile(opts.comparePath, "utf8"));
    mdContent += `\n## Before vs After Comparison\n\n${formatComparisonTable(beforeData.results || [], results)}\n`;
  }

  await fsp.writeFile(mdPath, mdContent, "utf8");
  console.log(`\nSaved performance report:\n  JSON: ${jsonPath}\n  MD:   ${mdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
