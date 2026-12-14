/**
 * Build-time precache planning.
 *
 * `dist/assets` is ~240 MB (123 MB of it WASM, `opencascade.wasm` alone 62.8 MB),
 * so "precache the build" is not an option — it would be hostile to anyone who
 * only came to browse the catalog. Instead two bounded tiers are selected from
 * Vite's manifest:
 *
 *   critical — the app shell every route needs: entry JS closure + CSS. Installed
 *              atomically; if any URL 404s the install fails, the new worker never
 *              activates, and the previous worker keeps serving. That is the
 *              fail-safe, not a bug.
 *   warm     — the two dictionaries the Studio route *blocks* on:
 *              `/i18n/studio/<namespace>/{ko,en}.json` are `Promise.all`-ed with the route
 *              chunk in `AppRouter`, so the route cannot commit without them and
 *              an offline Studio boot dies there. Fetched best-effort the first
 *              time a Studio navigation is seen, so catalog-only visitors never
 *              pay for it.
 *
 * Every function here is pure so the selection and its budgets are unit testable
 * without a build.
 */

export interface StudioViteManifestEntry {
  readonly file: string;
  readonly css?: readonly string[];
  readonly imports?: readonly string[];
  readonly dynamicImports?: readonly string[];
  readonly isEntry?: boolean;
  readonly isDynamicEntry?: boolean;
  readonly src?: string;
  readonly name?: string;
}

export type StudioViteManifest = Readonly<
  Record<string, StudioViteManifestEntry>
>;

/**
 * The static (non-dynamic) import closure of a manifest entry, as public URLs.
 * Dynamic imports are deliberately *not* followed: they are the lazy graph, and
 * pulling them in is exactly what would turn a precache list into a cold-start
 * regression.
 */
export function collectStudioManifestClosure(
  manifest: StudioViteManifest,
  entryKey: string,
): string[] {
  const entry = manifest[entryKey];
  if (!entry) return [];

  const urls: string[] = [];
  const seenKeys = new Set<string>();
  const seenUrls = new Set<string>();

  const pushUrl = (file: string): void => {
    const url = `/${file.replace(/^\/+/u, "")}`;
    if (seenUrls.has(url)) return;
    seenUrls.add(url);
    urls.push(url);
  };

  const walk = (key: string): void => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const node = manifest[key];
    if (!node) return;
    pushUrl(node.file);
    for (const css of node.css ?? []) pushUrl(css);
    for (const next of node.imports ?? []) walk(next);
  };

  walk(entryKey);
  return urls;
}

export interface StudioPrecacheBudget {
  readonly criticalBytes: number;
  readonly warmBytes: number;
}

/**
 * Reference budgets, enforced as a hard build failure.
 *
 * `critical` is paid by every first-time visitor on any route, so it is held
 * near the bytes the entry document already downloads anyway (~437 KB JS +
 * ~398 KB CSS). `warm` is deliberately tight: it exists to stop the Studio
 * route closure from ever being quietly added back to it.
 */
export const STUDIO_PRECACHE_BUDGET: StudioPrecacheBudget = Object.freeze({
  // 2026-10-01 실측: entry 문서 closure가 2,099,509 bytes로 2 MiB를 2,357 bytes
  // (0.11%) 초과했다. 여러 커밋에 걸친 정상 누적이며 단일 기능의 회귀가 아니다
  // (character-lab·brush-lab은 별도 vite 앱이라 이 경로에 들어오지 않는다).
  // 게이트의 목적은 "첫 방문자에게 megabytes를 조용히 shipping하지 않는다"이므로
  // entry closure 실측값에 소폭 여유(2.25 MiB, +12%)만 두어 미세 드리프트로
  // 게이트가 반복적으로 깨지지 않게 하고, MB급 성장만 계속 차단한다.
  // 2026-10-22 사전 이관 후 2.5 MiB로 올렸고, 코어 분리 1차로 2,356,399 B까지 줄였다.
  // 2026-11-02 main 50ef41844의 동일 프로덕션 빌드: 2,590,379 B.
  // 브러시·캔버스 사전을 첫 화면 31키와 패널 전용 79키로 분리한 뒤 2,571,361 B(-19,018 B).
  // URL 81개·복구 안내·고정 정적 파일은 유지한다. 회복한 여유를 잠그려고 2,560 → 2,528 KiB로 낮춘다.
  // 실측 여유는 17,311 B. 2.25 MiB까지 낮추면 현재 셸이 212,065 B 초과하므로 추가 셸 최적화가 필요하다.
  // 2026-11-11 main dbc5a455의 동일 프로덕션 빌드: 2,599,066 B(CI), 로컬 재빌드 2,599,977 B.
  // 2026-11-16 시맨틱 컬러 별칭 22종(@theme 복원, 기존 175+ 호출처 유틸리티 생성)과
  // 전사 모달 스크롤 격리·명암비 보정 반영 후 실측: 2,612,914 B.
  // 약 8.5 KiB 소폭 여유만 두고 2.5 MiB 정합선(2,560 KiB)으로 맞추며 MB급 성장은 계속 차단한다.
  criticalBytes: 2560 * 1024,
  warmBytes: 512 * 1024,
});

/** Stable same-origin files used by the HTML shell and emergency recovery. */
export const STUDIO_SERVICE_WORKER_STATIC_CRITICAL_URLS = Object.freeze([
  "/bootstrap-compat.js", "/bootstrap-theme.js", "/bootstrap-entry.js",
  "/offline-draw/index.html", "/offline-draw/portable.html",
  "/offline-draw/styles.css", "/offline-draw/model.js",
  "/offline-draw/storage.js", "/offline-draw/editor.js",
  "/offline-draw/cache.js", "/offline-draw/bootstrap.js",
  "/brand/jewel-atelier-v1/manifest.webmanifest",
  "/brand/jewel-atelier-v1/favicon.ico",
  "/brand/jewel-atelier-v1/favicon-32.png",
  "/brand/jewel-atelier-v1/favicon-96.png",
  "/brand/jewel-atelier-v1/favicon.svg",
  "/brand/jewel-atelier-v1/safari-pinned-tab.svg",
  "/brand/jewel-atelier-v1/apple-touch-icon.png",
  "/icon-192.png", "/favicon-96.png",
  "/brand/theme-scenes/ink-studio.svg",
  "/brand/theme-scenes/motifs/ink-motifs.svg",
  "/brand/production-os-hero.svg",
  "/brand/production-os-workspace.svg",
] as const);

/** 빌드 HTML이 실제 사용하는 콘텐츠 주소만 오프라인 시작 자원으로 추가한다. */
export function collectStudioBootstrapUrls(html: string): string[] {
  return [...new Set([...html.matchAll(
    /<script\b[^>]*\ssrc="(\/assets\/bootstrap-theme-[a-f0-9]{64}\.js)"[^>]*>/gu,
  )].map((match) => match[1]))];
}

/** 고정 주소의 구 테마와 새 콘텐츠 주소를 함께 내려받지 않는다. */
export function resolveStudioServiceWorkerStaticCriticalUrls(bootstrapUrls: readonly string[]): string[] {
  const versioned = bootstrapUrls.filter((url) => /^\/assets\/bootstrap-theme-[a-f0-9]{64}\.js$/u.test(url));
  return [...new Set([
    ...STUDIO_SERVICE_WORKER_STATIC_CRITICAL_URLS.filter((url) => url !== "/bootstrap-theme.js" || versioned.length === 0),
    ...versioned,
  ])];
}

export interface StudioPrecachePlanInput {
  readonly manifest: StudioViteManifest;
  readonly appEntryKey: string;
  /**
   * Same-origin URLs outside the JS module graph that Studio *blocks* on.
   *
   * Deliberately not the Studio route's import closure: that is 5.4 MB across
   * 194 chunks, and the browser downloads all of it during the very navigation
   * that would trigger the warm-up — so warming it would duplicate the page's
   * own requests rather than save anything. Those chunks land in the immutable
   * runtime cache through plain cache-first, which is why one online Studio
   * visit is enough to make the editor work offline afterwards.
   */
  readonly warmUrls?: readonly string[];
  /** Stable shell/recovery assets outside Vite's hashed module graph. */
  readonly staticCriticalUrls?: readonly string[];
  /** Byte size of a public URL, or `null` when the file is not in the build. */
  readonly sizeOf: (url: string) => number | null;
  /** Content fingerprint used to rotate the worker for stable public URLs. */
  readonly fingerprintOf?: (url: string) => string | null;
  readonly budget?: StudioPrecacheBudget;
}

export interface StudioPrecachePlan {
  /** HTML shells. `/studio` must be fetched with an HTML `Accept` so the origin
   * attaches COOP/COEP and the replayed offline document stays isolated. */
  readonly shellUrls: readonly string[];
  readonly criticalUrls: readonly string[];
  readonly criticalFingerprints: readonly string[];
  readonly warmUrls: readonly string[];
  readonly criticalBytes: number;
  readonly warmBytes: number;
  /** Non-fatal notes (missing sizes); surfaced by the build plugin. */
  readonly warnings: readonly string[];
  /** Budget violations. The build plugin turns these into a hard failure. */
  readonly violations: readonly string[];
}

const SHELL_URLS = ["/", "/studio"] as const;

function sumSizes(
  urls: readonly string[],
  sizeOf: (url: string) => number | null,
  warnings: string[],
): number {
  let total = 0;
  for (const url of urls) {
    const size = sizeOf(url);
    if (size === null) {
      warnings.push(`precache target has no file on disk: ${url}`);
      continue;
    }
    total += size;
  }
  return total;
}

export function planStudioServiceWorkerPrecache(
  input: StudioPrecachePlanInput,
): StudioPrecachePlan {
  const budget = input.budget ?? STUDIO_PRECACHE_BUDGET;
  const warnings: string[] = [];
  const violations: string[] = [];

  const manifestCriticalUrls = collectStudioManifestClosure(
    input.manifest,
    input.appEntryKey,
  );
  if (manifestCriticalUrls.length === 0) {
    violations.push(
      `app entry ${JSON.stringify(input.appEntryKey)} is missing from the Vite manifest`,
    );
  }

  const criticalUrls = [...manifestCriticalUrls];
  const criticalSet = new Set(criticalUrls);
  for (const url of input.staticCriticalUrls ?? []) {
    if (!url.startsWith("/") || url.startsWith("//")) {
      violations.push(`critical precache URL must be same-origin rooted: ${url}`);
      continue;
    }
    if (criticalSet.has(url)) continue;
    criticalSet.add(url);
    criticalUrls.push(url);
    if (input.sizeOf(url) === null) {
      violations.push(`critical precache target has no file on disk: ${url}`);
    }
  }
  const criticalFingerprints = criticalUrls.map((url) =>
    `${url}:${input.fingerprintOf?.(url) ?? "url-only"}`,
  );
  const warmUrls: string[] = [];
  const warmSeen = new Set<string>();
  for (const url of input.warmUrls ?? []) {
    // Never warm what install already guarantees, and never list a URL twice.
    if (criticalSet.has(url) || warmSeen.has(url)) continue;
    warmSeen.add(url);
    warmUrls.push(url);
  }

  const criticalBytes = sumSizes(criticalUrls, input.sizeOf, warnings);
  const warmBytes = sumSizes(warmUrls, input.sizeOf, warnings);

  if (criticalBytes > budget.criticalBytes) {
    violations.push(
      `critical precache is ${criticalBytes} bytes (budget ${budget.criticalBytes})`,
    );
  }
  if (warmBytes > budget.warmBytes) {
    violations.push(
      `warm precache is ${warmBytes} bytes (budget ${budget.warmBytes})`,
    );
  }

  return {
    shellUrls: SHELL_URLS,
    criticalUrls,
    criticalFingerprints,
    warmUrls,
    criticalBytes,
    warmBytes,
    warnings,
    violations,
  };
}

/**
 * A build id derived from what is actually precached, not from the wall clock.
 * A rebuild that changes nothing observable keeps the same id, so browsers are
 * not told to install a byte-identical worker.
 */
export function studioServiceWorkerBuildId(
  plan: Pick<StudioPrecachePlan, "criticalUrls" | "warmUrls">
    & Partial<Pick<StudioPrecachePlan, "criticalFingerprints">>,
  digest: (value: string) => string,
): string {
  const fingerprint = [
    ...plan.criticalUrls,
    "--critical-content--",
    ...(plan.criticalFingerprints ?? []),
    "--warm--",
    ...plan.warmUrls,
  ].join("\n");
  return digest(fingerprint).slice(0, 12);
}

/** Serialisable shape injected into the worker bundle at build time. */
export interface StudioServiceWorkerManifest {
  readonly buildId: string;
  readonly shellUrls: readonly string[];
  readonly criticalUrls: readonly string[];
  readonly warmUrls: readonly string[];
  readonly offlineUrls?: readonly string[];
}
