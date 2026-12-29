/** 배포 전후 공개 웹의 실제 바이트를 검사한다. 브라우저·원고 복구 검증은 별도다. */
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const RELEASE_SCHEMA = "toonstudio.web-release-transition.v1";
export const TRANSITION_ROUTES = ["/", "/studio/companion/workspace", "/studio/companion/review", "/studio/lift3d", "/studio/projects", "/studio/qa-not-found"];
export const DEFAULT_CONCURRENCY = 24;
export const DEFAULT_BUILD_META_RETRY_DELAYS_MS = Object.freeze([2000, 2000, 3000, 4000]);
// A published Worker can briefly serve the exact previous release metadata while propagating.
export const DEFAULT_STALE_BUILD_META_RETRY_DELAYS_MS = Object.freeze([2000, 2000, 3000, 4000, 9000, 15000, 20000, 25000, 40000]);
const MAX_CONCURRENCY = 64;
const defaultSleep = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs));
const SHA = /^[a-f0-9]{40}$/u;
const DIGEST = /^[a-f0-9]{64}$/u;
const BUILD_ID = /^[a-f0-9]{8,64}$/u;
const MAX_BYTES = 24 * 1024 * 1024;
const MAX_FILES = 8192;
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
const SIDECARS = ["/studio", "/sw.js", "/.vite/manifest.json", "/.vite/build-meta.json"];
const CODE = /\.(?:m?js|css)$/u;
const CF_ANALYTICS_BEACON_SUFFIX_RE =
  /<script(?=(?:\s+[^>]*?\bsrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/[A-Za-z0-9_-]+"))(?:\s+(?:type="module"|defer|async|crossorigin(?:="anonymous")?|integrity="sha512-[A-Za-z0-9+/=]+"|src="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/[A-Za-z0-9_-]+"|data-cf-beacon='[^'<>\r\n]*'))+\s*><\/script>(?:\r?\n)?$/u;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function stripInjectedCloudflareBeacon(bytes) {
  const html = bytes.toString("utf8");
  const bodyCloseIndex = html.lastIndexOf("</body>");
  if (bodyCloseIndex < 0) return bytes;
  const beforeBodyClose = html.slice(0, bodyCloseIndex);
  const match = CF_ANALYTICS_BEACON_SUFFIX_RE.exec(beforeBodyClose);
  if (!match) return bytes;
  return Buffer.from(
    beforeBodyClose.slice(0, match.index) + html.slice(bodyCloseIndex),
    "utf8",
  );
}

function requireCondition(value, message) {
  if (!value) throw new Error(message);
}

export function normalizeReleaseBaseUrl(value) {
  const url = new URL(value);
  requireCondition((url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))
    && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash,
  "검사 주소는 자격증명·경로 없는 HTTPS origin 또는 loopback 주소여야 합니다.");
  return url.origin;
}

function codePath(value) {
  requireCondition(typeof value === "string" && /^assets\/[A-Za-z0-9_./-]+$/u.test(value)
    && !value.split("/").some((part) => !part || part === "." || part === "..") && CODE.test(value),
  "매니페스트의 JS/CSS 경로가 안전한 동일 출처 자산 경로가 아닙니다.");
  return `/${value}`;
}

function parseJson(bytes, label) {
  try { return JSON.parse(bytes.toString("utf8")); }
  catch { throw new Error(`${label} JSON을 읽지 못했습니다.`); }
}

function releaseLayout(meta, manifest, sw, html, expectedSha) {
  requireCondition(SHA.test(meta?.gitSha ?? "") && BUILD_ID.test(meta?.buildId ?? ""), "빌드 메타데이터의 SHA/buildId가 올바르지 않습니다.");
  if (expectedSha !== undefined) requireCondition(SHA.test(expectedSha) && meta.gitSha === expectedSha, "웹 빌드 SHA가 검사 대상 SHA와 다릅니다.");
  requireCondition(manifest && typeof manifest === "object" && !Array.isArray(manifest), "Vite 매니페스트가 객체가 아닙니다.");
  const entry = manifest["index.html"];
  requireCondition(entry?.isEntry === true && /\.m?js$/u.test(entry?.file ?? ""), "Vite index 진입점이 없습니다.");
  const entryPath = codePath(entry.file);
  requireCondition(html.includes(`src="${entryPath}"`) || html.includes(`src='${entryPath}'`), "HTML과 Vite 진입점이 일치하지 않습니다.");
  requireCondition(!/^\s*</u.test(sw), "Service Worker가 HTML 응답입니다.");
  const ids = [...sw.matchAll(/["']?buildId["']?\s*:\s*(["'`])([a-f0-9]{8,64})\1/gu)].map((match) => match[2]);
  requireCondition(ids.length > 0 && ids.every((id) => id === meta.buildId), "Service Worker와 빌드 메타데이터의 buildId가 다릅니다.");
  const paths = new Set();
  const lazyPaths = new Set();
  for (const item of Object.values(manifest)) {
    requireCondition(item && typeof item === "object" && typeof item.file === "string", "Vite 매니페스트 항목이 손상됐습니다.");
    if (/\.(?:m?js|css)(?:[?#]|$)/u.test(item.file)) paths.add(codePath(item.file));
    for (const kind of ["css", "imports", "dynamicImports"]) {
      if (item[kind] === undefined) continue;
      requireCondition(Array.isArray(item[kind]), `Vite ${kind} 목록이 배열이 아닙니다.`);
      for (const value of item[kind]) {
        if (kind === "css") {
          requireCondition(typeof value === "string" && value.endsWith(".css"), "Vite CSS 참조가 손상됐습니다.");
          paths.add(codePath(value));
        } else {
          requireCondition(typeof value === "string" && Object.hasOwn(manifest, value), "Vite 의존 청크 참조가 누락됐습니다.");
          const referenced = codePath(manifest[value].file);
          paths.add(referenced);
          if (kind === "dynamicImports") lazyPaths.add(referenced);
        }
      }
    }
  }
  requireCondition(paths.has(entryPath) && paths.size <= MAX_FILES, "Vite 자산 목록이 비었거나 검사 한도를 초과했습니다.");
  const assetPaths = [...paths].sort();
  return {
    schema: RELEASE_SCHEMA, releaseSha: meta.gitSha, buildId: meta.buildId, entryPath,
    assetPaths, lazyPaths: [...lazyPaths].sort(),
    coverage: { scriptCount: assetPaths.filter((name) => /\.m?js$/u.test(name)).length,
      styleCount: assetPaths.filter((name) => name.endsWith(".css")).length, lazyCount: lazyPaths.size },
  };
}

function fingerprint(path, bytes) { return { path, bytes: bytes.length, sha256: hash(bytes) }; }

function readLocal(root, name) {
  let current = root;
  for (const [index, part] of name.split("/").entries()) {
    requireCondition(part && part !== "." && part !== "..", "로컬 산출물 경로가 올바르지 않습니다.");
    current = join(current, part);
    const info = lstatSync(current);
    requireCondition(!info.isSymbolicLink() && (index === name.split("/").length - 1 ? info.isFile() && info.size > 0 && info.size <= MAX_BYTES : info.isDirectory()),
      "로컬 산출물이 일반 파일이 아니거나 크기 한도를 초과했습니다.");
  }
  return readFileSync(current);
}

export function buildLocalRelease({ distDirectory, releaseSha }) {
  requireCondition(SHA.test(releaseSha ?? ""), "배포 SHA는 소문자 40자리 16진수여야 합니다.");
  const data = new Map(SIDECARS.map((path) => [path, readLocal(distDirectory, path === "/studio" ? "index.html" : path.slice(1))]));
  const layout = releaseLayout(parseJson(data.get("/.vite/build-meta.json"), "빌드 메타데이터"),
    parseJson(data.get("/.vite/manifest.json"), "Vite 매니페스트"), data.get("/sw.js").toString("utf8"), data.get("/studio").toString("utf8"), releaseSha);
  let total = 0;
  const files = [...SIDECARS, ...layout.assetPaths].map((path) => {
    const bytes = data.get(path) ?? readLocal(distDirectory, path.slice(1));
    total += bytes.length;
    requireCondition(total <= MAX_TOTAL_BYTES, "JS/CSS 산출물의 전체 크기 한도를 초과했습니다.");
    return fingerprint(path, bytes);
  });
  return { ...layout, files };
}

function expectedType(path) {
  if (path === "/studio" || TRANSITION_ROUTES.includes(path)) return "html";
  if (path.endsWith(".json")) return "json";
  return path.endsWith(".css") ? "css" : "javascript";
}

function typeMatches(contentType, expected) {
  const mime = (contentType ?? "").split(";", 1)[0].trim().toLowerCase();
  if (expected === "javascript") return ["text/javascript", "application/javascript", "application/ecmascript", "text/ecmascript"].includes(mime);
  return mime === ({ html: "text/html", css: "text/css", json: "application/json" })[expected];
}

function normalizeConcurrency(concurrency = DEFAULT_CONCURRENCY) {
  const numeric = Number(concurrency);
  requireCondition(Number.isFinite(numeric), "동시 요청 수는 유한한 숫자여야 합니다.");
  return Math.min(MAX_CONCURRENCY, Math.max(1, Math.trunc(numeric)));
}

function normalizeRetryDelaysMs(delays = DEFAULT_BUILD_META_RETRY_DELAYS_MS) {
  requireCondition(Array.isArray(delays) && delays.length <= 20, "전파 재시도 지연 배열이 올바르지 않습니다.");
  return delays.map((delay) => {
    const numeric = Number(delay);
    requireCondition(Number.isFinite(numeric) && numeric >= 0 && numeric <= 60_000, "전파 재시도 지연 시간이 올바르지 않습니다.");
    return Math.trunc(numeric);
  });
}

function createReader({ baseUrl, fetchImpl = fetch, timeoutMs = 20_000 }) {
  const base = normalizeReleaseBaseUrl(baseUrl);
  requireCondition(Number.isSafeInteger(timeoutMs) && timeoutMs >= 1 && timeoutMs <= 60_000, "요청 제한 시간은 1~60000ms여야 합니다.");
  let total = 0;
  const observations = [];
  const deadline = Date.now() + 10 * 60 * 1000;
  function discardObservation(observation) {
    const idx = observations.indexOf(observation);
    if (idx >= 0) observations.splice(idx, 1);
  }
  async function readWithObservation(path, mode = "revalidated", missing = false, probeNonce) {
    requireCondition(Date.now() < deadline, "전체 HTTP 검사 제한 시간 10분을 초과했습니다.");
    requireCondition(SIDECARS.includes(path) || TRANSITION_ROUTES.includes(path) || codePath(path.slice(1)) === path, "허용되지 않은 검사 경로입니다.");
    const url = new URL(path, base);
    // Every independent revalidated read starts with a fresh cache key, even after
    // an earlier retry converged. Canonical reads remain completely unchanged.
    if (mode === "revalidated") url.searchParams.set("__toonstudio_release_probe", probeNonce ?? randomUUID());
    const observation = { path, mode, ok: false };
    observations.push(observation);
    const controller = new AbortController();
    let timer;
    try {
      const bytes = await Promise.race([
        (async () => {
          const acceptHeader = !missing && expectedType(path) === "html"
            ? "text/html,application/xhtml+xml,*/*;q=0.8"
            : "*/*";
          const response = await fetchImpl(url.href, { method: "GET", redirect: "manual", signal: controller.signal,
            headers: { accept: acceptHeader, "user-agent": "ToonStudio-Release-Verification/1", ...(mode === "revalidated" ? { "cache-control": "no-cache", pragma: "no-cache" } : {}) } });
          Object.assign(observation, { status: response.status, contentType: response.headers.get("content-type"),
            cacheControl: response.headers.get("cache-control"), edgeCache: response.headers.get("cf-cache-status") });
          if (response.status !== (missing ? 404 : 200)) {
            await response.body?.cancel();
            throw new Error(`HTTP ${response.status}: ${missing ? "누락 자산은 404여야 합니다" : "자산을 읽지 못했습니다"}`);
          }
          const declaredLength = Number(response.headers.get("content-length"));
          if (declaredLength > MAX_BYTES) {
            await response.body?.cancel();
            throw new Error("응답 크기 한도 초과");
          }
          const chunks = [];
          let length = 0;
          if (response.body) {
            const stream = response.body.getReader();
            try {
              for (;;) {
                const next = await stream.read();
                if (next.done) break;
                length += next.value.length;
                total += next.value.length;
                if (length > MAX_BYTES || total > MAX_TOTAL_BYTES) {
                  await stream.cancel();
                  throw new Error("응답 크기 한도 초과");
                }
                chunks.push(next.value);
              }
            } finally { stream.releaseLock(); }
          }
          return Buffer.concat(chunks);
        })(),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("응답 제한 시간 초과")); }, timeoutMs); }),
      ]);
      Object.assign(observation, fingerprint(path, bytes));
      const html = /^\s*</u.test(bytes.toString("utf8", 0, 1024));
      if (missing) {
        requireCondition(!html && !/html/iu.test(observation.contentType ?? ""), "누락 자산이 HTML입니다.");
        requireCondition(/(?:^|,)\s*no-store\s*(?:,|$)/iu.test(observation.cacheControl ?? ""), "누락 자산 응답에 no-store가 없습니다.");
      } else {
        requireCondition(bytes.length > 0 && typeMatches(observation.contentType, expectedType(path)), "자산의 MIME 또는 본문이 올바르지 않습니다.");
        requireCondition(expectedType(path) === "html" || !html, "JS/CSS/JSON MIME으로 HTML이 반환됐습니다.");
        if (SIDECARS.includes(path) || expectedType(path) === "html") {
          const cacheControl = observation.cacheControl ?? "";
          requireCondition(!/\bimmutable\b/iu.test(cacheControl) && !/(?:s-maxage|max-age)\s*=\s*[1-9][0-9]*/iu.test(cacheControl)
            && /\b(?:no-cache|no-store|must-revalidate)\b/iu.test(cacheControl), "HTML·SW·매니페스트가 재검증 없이 장기 캐시됩니다.");
        }
      }
      observation.ok = true;
      return { bytes, observation };
    } catch (error) {
      observation.reason = controller.signal.aborted ? "응답 제한 시간 초과" : (error instanceof Error && /^(?:HTTP|응답|자산|누락|JS\/CSS|HTML·)/u.test(error.message) ? error.message : "네트워크 요청 실패");
      const wrapped = new Error(`${path}: ${observation.reason}`, { cause: error });
      wrapped.observation = observation;
      throw wrapped;
    } finally { clearTimeout(timer); }
  }
  async function read(path, mode = "revalidated", missing = false) {
    return (await readWithObservation(path, mode, missing)).bytes;
  }
  return { base, observations, read, readWithObservation, discardObservation };
}

async function pool(values, callback, concurrency = DEFAULT_CONCURRENCY) {
  const limit = normalizeConcurrency(concurrency);
  let cursor = 0;
  const results = new Array(values.length);
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= values.length) return;
      try { results[index] = { value: await callback(values[index]) }; }
      catch (error) { results[index] = { error }; }
    }
  }));
  return results;
}

function tryParseBuildMetaSha(bytes) {
  try {
    const parsed = JSON.parse(bytes.toString("utf8"));
    return typeof parsed?.gitSha === "string" ? parsed.gitSha : null;
  } catch {
    return null;
  }
}

function isPreviousBuildMetaPayload(bytes, previousMeta, previousReleaseSha) {
  if (previousMeta && bytes.length === previousMeta.bytes && hash(bytes) === previousMeta.sha256) {
    return true;
  }
  return tryParseBuildMetaSha(bytes) === previousReleaseSha;
}

function extractSwBuildIds(swText) {
  return [...swText.matchAll(/["']?buildId["']?\s*:\s*(["'`])([a-f0-9]{8,64})\1/gu)].map((match) => match[2]);
}

function isPreviousSidecarSkew({ meta, manifestBytes, swBytes, studioBytes, previousBuildId, previousEntryPath }) {
  if (!previousBuildId) return { stalePaths: [] };
  const swText = swBytes.toString("utf8");
  if (/^\s*</u.test(swText)) return { stalePaths: [] };
  const swIds = extractSwBuildIds(swText);
  if (swIds.length === 0) return { stalePaths: [] };
  const stalePaths = [];
  if (swIds.every((id) => id === previousBuildId)) {
    stalePaths.push("/sw.js");
  } else if (!swIds.every((id) => id === meta.buildId)) {
    return { stalePaths: [] };
  }

  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString("utf8")); }
  catch { return { stalePaths: [] }; }
  const entry = manifest && typeof manifest === "object" && !Array.isArray(manifest) ? manifest["index.html"] : null;
  if (entry?.isEntry !== true || !/\.m?js$/u.test(entry?.file ?? "")) return { stalePaths: [] };
  const manifestEntryPath = `/${entry.file}`;
  if (previousEntryPath && manifestEntryPath === previousEntryPath) {
    stalePaths.push("/.vite/manifest.json");
  }

  const studioHtml = studioBytes.toString("utf8");
  if (previousEntryPath && (studioHtml.includes(`src="${previousEntryPath}"`) || studioHtml.includes(`src='${previousEntryPath}'`))) {
    stalePaths.push("/studio");
  }
  return { stalePaths };
}

function isTransientNoStoreNotFound(observation) {
  return observation?.status === 404
    && !/html/iu.test(observation?.contentType ?? "")
    && /(?:^|,)\s*no-store\s*(?:,|$)/iu.test(observation?.cacheControl ?? "");
}

async function readInitialBuildMeta(reader, { retryPreviousSha = null, retryDelaysMs = [], sleepImpl = defaultSleep } = {}) {
  let retries = 0;
  let waitedMs = 0;
  for (;;) {
    // 재시도마다 새 probe nonce를 붙여 엣지 캐시 키 재사용으로 인한 오래된 응답을 피한다.
    const probeNonce = retries > 0 ? randomUUID() : undefined;
    let attempt;
    try {
      attempt = await reader.readWithObservation("/.vite/build-meta.json", "revalidated", false, probeNonce);
    } catch (error) {
      const failedObservation = error?.observation;
      if (retryPreviousSha && retries < retryDelaysMs.length && isTransientNoStoreNotFound(failedObservation)) {
        reader.discardObservation(failedObservation);
        const delay = retryDelaysMs[retries];
        await sleepImpl(delay);
        waitedMs += delay;
        retries += 1;
        continue;
      }
      if (retries > 0 && failedObservation) failedObservation.propagationRetries = retries;
      throw error;
    }
    if (retryPreviousSha && tryParseBuildMetaSha(attempt.bytes) === retryPreviousSha) {
      if (retries < retryDelaysMs.length) {
        reader.discardObservation(attempt.observation);
        const delay = retryDelaysMs[retries];
        await sleepImpl(delay);
        waitedMs += delay;
        retries += 1;
        continue;
      }
      attempt.observation.ok = false;
      attempt.observation.reason = `이전 배포 메타데이터가 엣지 캐시에 남아 전파 재시도 한도를 초과했습니다 (${retries}회, ${waitedMs}ms 대기).`;
      if (retries > 0) attempt.observation.propagationRetries = retries;
      throw new Error(`/.vite/build-meta.json: ${attempt.observation.reason}`);
    }
    if (retries > 0) attempt.observation.propagationRetries = retries;
    return { bytes: attempt.bytes, retries };
  }
}

async function readLiveLayout(reader, expectedSha, {
  concurrency = DEFAULT_CONCURRENCY,
  retryPreviousSha = null,
  retryPreviousBuildId = null,
  retryPreviousEntryPath = null,
  retryDelaysMs = [],
  initialMetaRetryDelaysMs = retryDelaysMs,
  sleepImpl = defaultSleep,
} = {}) {
  const initialMeta = await readInitialBuildMeta(reader, { retryPreviousSha, retryDelaysMs: initialMetaRetryDelaysMs, sleepImpl });
  const metaBytes = initialMeta.bytes;
  const parsedMeta = parseJson(metaBytes, "빌드 메타데이터");
  const otherSidecars = SIDECARS.filter((path) => path !== "/.vite/build-meta.json");
  let sidecarRetries = 0;
  for (;;) {
    const entries = new Map();
    const sidecarProbeNonce = randomUUID();
    const result = await pool(otherSidecars, async (path) => {
      entries.set(path, await reader.readWithObservation(path, "revalidated", false, sidecarProbeNonce));
    }, concurrency);
    for (const item of result) if (item.error) throw item.error;
    try {
      const layout = releaseLayout(
        parsedMeta,
        parseJson(entries.get("/.vite/manifest.json").bytes, "Vite 매니페스트"),
        entries.get("/sw.js").bytes.toString("utf8"),
        entries.get("/studio").bytes.toString("utf8"),
        expectedSha,
      );
      if (sidecarRetries > 0) {
        for (const entry of entries.values()) entry.observation.propagationRetries = sidecarRetries;
      }
      const data = new Map([["/.vite/build-meta.json", metaBytes]]);
      for (const [path, entry] of entries) data.set(path, entry.bytes);
      return { layout, data };
    } catch (error) {
      const { stalePaths } = isPreviousSidecarSkew({
        meta: parsedMeta,
        manifestBytes: entries.get("/.vite/manifest.json").bytes,
        swBytes: entries.get("/sw.js").bytes,
        studioBytes: entries.get("/studio").bytes,
        previousBuildId: retryPreviousBuildId,
        previousEntryPath: retryPreviousEntryPath,
      });
      if (stalePaths.length > 0 && sidecarRetries < retryDelaysMs.length) {
        for (const entry of entries.values()) reader.discardObservation(entry.observation);
        await sleepImpl(retryDelaysMs[sidecarRetries]);
        sidecarRetries += 1;
        continue;
      }
      if (stalePaths.length > 0) {
        for (const stalePath of stalePaths) {
          const obs = entries.get(stalePath)?.observation;
          if (!obs) continue;
          obs.ok = false;
          obs.reason = error instanceof Error ? error.message : "이전 배포 사이드카가 엣지에 남아 전파 재시도 한도를 초과했습니다.";
          if (sidecarRetries > 0) obs.propagationRetries = sidecarRetries;
        }
      }
      throw error;
    }
  }
}

function writeArchivedAsset(archiveDirectory, assetPath, bytes) {
  requireCondition(codePath(assetPath.slice(1)) === assetPath, "보관 자산 경로가 올바르지 않습니다.");
  const parts = assetPath.slice(1).split("/");
  let directory = archiveDirectory;
  for (const part of parts.slice(0, -1)) {
    directory = join(directory, part);
    try { mkdirSync(directory); } catch (error) { if (error.code !== "EEXIST") throw error; }
    const info = lstatSync(directory);
    requireCondition(info.isDirectory() && !info.isSymbolicLink(), "보관 경로는 일반 디렉터리여야 합니다.");
  }
  writeFileSync(join(directory, parts.at(-1)), bytes, { flag: "wx" });
}

export async function captureLiveRelease(options) {
  const effectiveConcurrency = normalizeConcurrency(options.concurrency);
  const reader = createReader(options);
  try {
    const { layout, data } = await readLiveLayout(reader, options.expectedSha, { concurrency: effectiveConcurrency });
    requireCondition(layout.releaseSha !== options.targetSha, "대상 SHA가 이미 운영 중입니다. 배포 전후 전환 증거로 사용할 수 없습니다.");
    if (options.archiveDirectory !== undefined) {
      const archiveInfo = lstatSync(options.archiveDirectory);
      requireCondition(archiveInfo.isDirectory() && !archiveInfo.isSymbolicLink(), "이전 빌드 임시 보관본은 일반 디렉터리여야 합니다.");
    }
    const result = await pool(layout.assetPaths, async (path) => {
      const bytes = await reader.read(path);
      if (options.archiveDirectory !== undefined) writeArchivedAsset(options.archiveDirectory, path, bytes);
      return fingerprint(path, bytes);
    }, effectiveConcurrency);
    for (const item of result) if (item.error) throw item.error;
    const end = await reader.read("/.vite/build-meta.json");
    requireCondition(hash(end) === hash(data.get("/.vite/build-meta.json")), "증거 수집 중 운영 배포가 변경됐습니다. 다시 수집하세요.");
    return { ...layout, baseUrl: reader.base, capturedAt: new Date().toISOString(), assetBytesVerified: true,
      files: [...SIDECARS.map((path) => fingerprint(path, data.get(path))), ...result.map((item) => item.value)], observations: reader.observations };
  } catch (error) {
    error.observations = reader.observations;
    throw error;
  }
}

function validateEvidence(release, previous = false) {
  requireCondition(release?.schema === RELEASE_SCHEMA && SHA.test(release.releaseSha ?? "") && BUILD_ID.test(release.buildId ?? ""), "배포 증거의 스키마·SHA·buildId가 올바르지 않습니다.");
  requireCondition(Array.isArray(release.files) && release.files.length > SIDECARS.length && release.files.length <= MAX_FILES + SIDECARS.length, "배포 증거의 자산 목록이 비었거나 너무 큽니다.");
  const paths = new Set();
  for (const file of release.files) {
    requireCondition(file && (SIDECARS.includes(file.path) || codePath(file.path?.slice(1)) === file.path)
      && !paths.has(file.path) && DIGEST.test(file.sha256 ?? "") && Number.isSafeInteger(file.bytes) && file.bytes > 0 && file.bytes <= MAX_BYTES,
    "배포 증거의 경로·크기·해시가 올바르지 않습니다.");
    paths.add(file.path);
  }
  requireCondition(SIDECARS.every((path) => paths.has(path)) && paths.has(release.entryPath) && /\.m?js$/u.test(release.entryPath ?? ""), "배포 증거의 필수 파일이 누락됐습니다.");
  requireCondition(Array.isArray(release.assetPaths) && release.assetPaths.length === paths.size - SIDECARS.length
    && release.assetPaths.every((path) => paths.has(path) && !SIDECARS.includes(path)) && new Set(release.assetPaths).size === release.assetPaths.length,
  "매니페스트 자산 목록과 해시 증거가 일치하지 않습니다.");
  if (previous) {
    const age = Date.now() - Date.parse(release.capturedAt);
    requireCondition(Number.isFinite(age) && age >= -60_000 && age <= 2 * 60 * 60 * 1000, "배포 전 증거가 없거나 2시간보다 오래됐습니다. 다시 수집하세요.");
  }
}

function verifyArchivedFile(previousDist, name, file) {
  const bytes = readLocal(previousDist, name);
  requireCondition(bytes.length === file.bytes && hash(bytes) === file.sha256,
    `${file.path}: 로컬 보관본이 이전 운영 바이트와 다릅니다.`);
  return bytes;
}

/** 이전 빌드 보관본에서 검증된 JS/CSS만 후보에 보존한다. HTML·SW·메타데이터는 복사하지 않는다. */
export function stageRetainedWebAssets({ previous, target, previousDist, distDirectory }) {
  validateEvidence(previous, true);
  validateEvidence(target);
  requireCondition(previous.assetBytesVerified === true && previous.releaseSha !== target.releaseSha,
    "서로 다른 이전 운영·후보 빌드의 검증 증거가 필요합니다.");
  for (const directory of [previousDist, distDirectory]) {
    const info = lstatSync(directory);
    requireCondition(info.isDirectory() && !info.isSymbolicLink(), "보관본과 후보는 일반 디렉터리여야 합니다.");
  }
  const targetByPath = new Map(target.files.map((file) => [file.path, file]));
  const staged = [];
  let retainedBytes = 0;

  for (const previousFile of previous.files) {
    if (SIDECARS.includes(previousFile.path)) continue;
    const name = previousFile.path.slice(1);
    const candidateFile = targetByPath.get(previousFile.path);
    requireCondition(!candidateFile || (candidateFile.sha256 === previousFile.sha256 && candidateFile.bytes === previousFile.bytes),
      `${previousFile.path}: 이전과 새 빌드가 같은 URL에 다른 바이트를 담고 있습니다.`);
    let candidate;
    try { candidate = readLocal(distDirectory, name); }
    catch (error) { if (error?.code !== "ENOENT") throw error; }
    if (candidate) {
      requireCondition(candidate.length === previousFile.bytes && hash(candidate) === previousFile.sha256,
        `${previousFile.path}: 후보에 같은 이름의 다른 파일이 있습니다.`);
      continue;
    }
    requireCondition(!candidateFile, `${previousFile.path}: 후보 매니페스트의 파일이 없습니다.`);
    verifyArchivedFile(previousDist, name, previousFile);
    retainedBytes += previousFile.bytes;
    requireCondition(retainedBytes <= MAX_TOTAL_BYTES, "보존 코드의 크기 한도를 초과했습니다.");
    staged.push({ name, previousFile });
  }

  // 전체 입력을 확인한 뒤에만 쓰고, 파일 하나씩 다시 검증하여 동시에 메모리에 쌓지 않는다.
  for (const { name, previousFile } of staged) {
    const bytes = verifyArchivedFile(previousDist, name, previousFile);
    const parts = name.split("/");
    let directory = distDirectory;
    for (const part of parts.slice(0, -1)) {
      directory = join(directory, part);
      try { mkdirSync(directory); } catch (error) { if (error.code !== "EEXIST") throw error; }
      const info = lstatSync(directory);
      requireCondition(info.isDirectory() && !info.isSymbolicLink(), "보존 경로는 일반 디렉터리여야 합니다.");
    }
    writeFileSync(join(directory, parts.at(-1)), bytes, { flag: "wx" });
  }
  return { retainedAssetCount: previous.assetPaths.length, stagedAssetCount: staged.length, stagedBytes: retainedBytes };
}

function report(reader, fields = {}) {
  return { schema: RELEASE_SCHEMA, scope: "public-http-release-transition", browserVerified: false, fullStudioVerified: false,
    baseUrl: reader.base, checkedAt: new Date().toISOString(), ok: false, checks: [], ...fields };
}

async function missingChecks(reader, releaseSha, concurrency = DEFAULT_CONCURRENCY) {
  return pool(["js", "css"], async (extension) => {
    const path = `/assets/__toonstudio_missing-${releaseSha}.${extension}`;
    for (const mode of ["canonical", "revalidated"]) await reader.read(path, mode, true);
  }, concurrency);
}

async function readAndCompareExpectedAsset(reader, file, mode, {
  preview,
  previousMeta,
  previousFilesByPath,
  previousReleaseSha,
  retryDelaysMs,
  sleepImpl,
}) {
  const canRetryCanonicalBuildMeta = !preview && file.path === "/.vite/build-meta.json" && mode === "canonical";
  const canRetryMutableSidecarOrRoute = !preview
    && file.path !== "/.vite/build-meta.json"
    && (SIDECARS.includes(file.path) || TRANSITION_ROUTES.includes(file.path));
  const previousFile = previousFilesByPath?.get(file.path) ?? null;
  const canRetryNewTargetCodeAsset404 = !preview
    && previousFile === null
    && !SIDECARS.includes(file.path)
    && !TRANSITION_ROUTES.includes(file.path);
  let retries = 0;
  for (;;) {
    let bytes;
    let observation;
    try {
      const probeNonce = mode === "revalidated" && retries > 0 ? randomUUID() : undefined;
      ({ bytes, observation } = await reader.readWithObservation(file.path, mode, false, probeNonce));
    } catch (error) {
      const failedObservation = error?.observation;
      const isTransientNewAsset404 = canRetryNewTargetCodeAsset404
        && retries < retryDelaysMs.length
        && isTransientNoStoreNotFound(failedObservation);
      if (isTransientNewAsset404) {
        reader.discardObservation(failedObservation);
        await sleepImpl(retryDelaysMs[retries]);
        retries += 1;
        continue;
      }
      if (retries > 0 && failedObservation) failedObservation.propagationRetries = retries;
      throw error;
    }
    const comparable = !preview && expectedType(file.path) === "html" && (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
      ? stripInjectedCloudflareBeacon(bytes)
      : bytes;
    if (comparable.length === file.bytes && hash(comparable) === file.sha256) {
      if (retries > 0) observation.propagationRetries = retries;
      return;
    }
    const previousComparableCandidates = !preview && expectedType(file.path) === "html" && previousFile !== null
      ? [bytes, comparable]
      : [comparable];
    const matchesPreviousMutableAsset = canRetryMutableSidecarOrRoute
      && (mode === "revalidated" || observation.edgeCache === "HIT")
      && previousFile !== null
      && previousComparableCandidates.some((candidate) => candidate.length === previousFile.bytes && hash(candidate) === previousFile.sha256);
    const shouldRetry = retries < retryDelaysMs.length && (
      (canRetryCanonicalBuildMeta
        && observation.edgeCache === "HIT"
        && isPreviousBuildMetaPayload(comparable, previousMeta, previousReleaseSha))
      || matchesPreviousMutableAsset
    );
    if (shouldRetry) {
      reader.discardObservation(observation);
      await sleepImpl(retryDelaysMs[retries]);
      retries += 1;
      continue;
    }
    observation.ok = false;
    observation.reason = "배포 전/빌드 산출물과 실제 응답 바이트가 다릅니다.";
    if (retries > 0) observation.propagationRetries = retries;
    throw new Error(`${file.path}: ${observation.reason}`);
  }
}

export async function verifyWebReleaseTransition({
  previous,
  target,
  preview = false,
  concurrency = DEFAULT_CONCURRENCY,
  buildMetaRetryDelaysMs,
  sleepImpl = defaultSleep,
  ...options
}) {
  validateEvidence(previous, true);
  validateEvidence(target);
  requireCondition(previous.releaseSha !== target.releaseSha, "이전 SHA와 대상 SHA가 같습니다. 실제 배포 전환을 증명하지 못합니다.");
  const effectiveConcurrency = normalizeConcurrency(concurrency);
  const retryDelaysMs = normalizeRetryDelaysMs(buildMetaRetryDelaysMs);
  const staleBuildMetaRetryDelaysMs = normalizeRetryDelaysMs(buildMetaRetryDelaysMs ?? DEFAULT_STALE_BUILD_META_RETRY_DELAYS_MS);
  requireCondition(typeof sleepImpl === "function", "sleepImpl은 함수여야 합니다.");
  const reader = createReader(options);
  if (preview) {
    requireCondition(["127.0.0.1", "localhost", "[::1]"].includes(new URL(reader.base).hostname),
      "배포 전 미리보기는 loopback 주소에서만 검사합니다.");
    normalizeReleaseBaseUrl(previous.baseUrl);
    requireCondition(previous.assetBytesVerified === true, "이전 운영 자산의 응답 바이트를 먼저 수집하세요.");
  } else {
    requireCondition(previous.baseUrl === reader.base, "이전 배포 증거의 origin이 검사 대상과 다릅니다.");
  }
  const result = report(reader, { ...(preview ? { scope: "local-http-release-preview" } : {}),
    previousReleaseSha: previous.releaseSha, targetReleaseSha: target.releaseSha,
    previousBuildId: previous.buildId, targetBuildId: target.buildId, coverage: target.coverage, retainedAssetCount: previous.assetPaths.length });
  const expected = new Map(target.files.map((file) => [file.path, file]));
  for (const file of previous.files.filter((file) => previous.assetPaths.includes(file.path))) {
    const current = expected.get(file.path);
    requireCondition(!current || current.sha256 === file.sha256, "동일한 자산 URL의 내용이 변경됐습니다. 새 해시 파일명으로 빌드하세요.");
    expected.set(file.path, file);
  }
  const shell = expected.get("/studio");
  for (const path of TRANSITION_ROUTES) expected.set(path, { ...shell, path });
  const previousMeta = previous.files.find((file) => file.path === "/.vite/build-meta.json") ?? null;
  const previousFilesByPath = new Map(previous.files.map((file) => [file.path, file]));
  const previousShell = previousFilesByPath.get("/studio") ?? null;
  if (previousShell) {
    for (const path of TRANSITION_ROUTES) previousFilesByPath.set(path, { ...previousShell, path });
  }
  try {
    const { layout } = await readLiveLayout(reader, target.releaseSha, {
      concurrency: effectiveConcurrency,
      retryPreviousSha: preview ? null : previous.releaseSha,
      retryPreviousBuildId: preview ? null : previous.buildId,
      retryPreviousEntryPath: preview ? null : previous.entryPath,
      retryDelaysMs,
      initialMetaRetryDelaysMs: staleBuildMetaRetryDelaysMs,
      sleepImpl,
    });
    requireCondition(layout.buildId === target.buildId, "운영 Service Worker buildId가 대상 빌드와 다릅니다.");
    const missing = await missingChecks(reader, target.releaseSha, effectiveConcurrency);
    for (const item of missing) if (item.error) throw item.error;
    const comparisons = await pool([...expected.values()], async (file) => {
      for (const mode of ["canonical", "revalidated"]) {
        await readAndCompareExpectedAsset(reader, file, mode, {
          preview,
          previousMeta,
          previousFilesByPath,
          previousReleaseSha: previous.releaseSha,
          retryDelaysMs: file.path === "/.vite/build-meta.json" ? staleBuildMetaRetryDelaysMs : retryDelaysMs,
          sleepImpl,
        });
      }
    }, effectiveConcurrency);
    for (const item of comparisons) if (item.error) throw item.error;
    const finalMeta = await reader.read("/.vite/build-meta.json");
    requireCondition(hash(finalMeta) === expected.get("/.vite/build-meta.json").sha256, "검사 도중 배포가 다시 변경됐습니다.");
    result.ok = true;
  } catch (error) { result.error = error.message; }
  result.checks = reader.observations;
  return result;
}

export async function auditLiveRelease(options) {
  const effectiveConcurrency = normalizeConcurrency(options.concurrency);
  const reader = createReader(options);
  const result = report(reader, { scope: "public-http-current-release", assetBytesVerified: false });
  try {
    const { layout } = await readLiveLayout(reader, options.expectedSha, { concurrency: effectiveConcurrency });
    Object.assign(result, { releaseSha: layout.releaseSha, buildId: layout.buildId, coverage: layout.coverage });
    const missing = await missingChecks(reader, layout.releaseSha, effectiveConcurrency);
    for (const item of missing) if (item.error) throw item.error;
    result.ok = true;
  } catch (error) { result.error = error.message; }
  result.checks = reader.observations;
  return result;
}
