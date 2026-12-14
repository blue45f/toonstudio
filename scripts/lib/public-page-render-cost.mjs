import { readdir, readFile } from "node:fs/promises";

const pages = new Map([
  ["http://127.0.0.1:4173/", "home"],
  ["http://127.0.0.1:4173/discover", "discover"],
]);
const amount = (value) => Number.isFinite(value) && value >= 0 ? value : null;
const time = (value) => amount(value) === null ? null : Math.round(value);
const usableAudit = (audit) => audit && !audit.errorMessage && audit.scoreDisplayMode !== "error";

function measurementContext(report) {
  const settings = report.configSettings ?? {};
  const measuredAt = typeof report.fetchTime === "string" ? Date.parse(report.fetchTime) : NaN;
  const throttlingMethod = ["simulate", "devtools", "provided"].includes(settings.throttlingMethod)
    ? settings.throttlingMethod : null;
  const simulated = throttlingMethod === "simulate";
  const controlledCpu = simulated || throttlingMethod === "devtools";
  const screen = settings.screenEmulation?.disabled === true ? null : settings.screenEmulation;
  return {
    measuredAt: Number.isFinite(measuredAt) ? new Date(measuredAt).toISOString() : null,
    lighthouseVersion: typeof report.lighthouseVersion === "string"
      && /^\d+\.\d+\.\d+$/u.test(report.lighthouseVersion) ? report.lighthouseVersion : null,
    formFactor: ["mobile", "desktop"].includes(settings.formFactor) ? settings.formFactor : null,
    throttlingMethod,
    rttMs: simulated ? amount(settings.throttling?.rttMs) : null,
    throughputKbps: simulated ? amount(settings.throttling?.throughputKbps) : null,
    cpuSlowdownMultiplier: controlledCpu ? amount(settings.throttling?.cpuSlowdownMultiplier) : null,
    viewportWidth: amount(screen?.width),
    viewportHeight: amount(screen?.height),
    deviceScaleFactor: amount(screen?.deviceScaleFactor),
  };
}

/** 보고서 형식이 달라도 큰 요소가 이미지인지 제목인지 확인한다. 내용과 선택자는 버린다. */
function largestKind(audits) {
  const types = new Map([
    ["img", "image"], ["picture", "image"], ["video", "video"], ["svg", "vector"],
    ["h1", "heading"], ["h2", "heading"], ["h3", "heading"],
    ["p", "paragraph"], ["div", "block"], ["li", "list"], ["a", "link"], ["span", "text"],
  ]);
  for (const key of ["lcp-breakdown-insight", "largest-contentful-paint-element", "lcp-discovery-insight"]) {
    if (!usableAudit(audits[key])) continue;
    const items = audits[key]?.details?.items;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const node = item?.node ?? (item?.type === "node" ? item : null);
      const tag = String(node?.snippet ?? "").match(/^\s*<(\w+)(?=[\s/>])/u)?.[1]?.toLowerCase();
      if (tag && types.has(tag)) return types.get(tag);
    }
  }
  return null;
}

/** 화면 텍스트·요청 주소를 출력하지 않고, 실제 브라우저 관찰값과 느린 기기 추정치를 구분한다. */
export function publicRenderCost(report) {
  const page = pages.get(report.requestedUrl);
  if (!page) return null;
  const audits = report.runtimeError ? {} : report.audits ?? {};
  const rows = (key) => usableAudit(audits[key]) && Array.isArray(audits[key].details?.items)
    ? audits[key].details.items : null;
  const numericValue = (key) => usableAudit(audits[key]) ? amount(audits[key].numericValue) : null;
  const metrics = rows("metrics")?.[0];
  const requests = rows("network-requests");
  const resources = {};
  const complete = requests?.every((request) => typeof request?.resourceType === "string") ?? false;
  for (const type of ["Script", "Stylesheet", "Font", "Image"]) {
    const matches = complete ? requests.filter((request) => request.resourceType === type) : null;
    const bytes = matches?.every((request) => amount(request.transferSize) !== null)
      ? matches.reduce((total, request) => total + request.transferSize, 0) : null;
    resources[type] = { count: matches?.length ?? null, kib: bytes === null ? null : Math.round(bytes / 1024) };
  }
  const mainThread = rows("mainthread-work-breakdown");
  const durations = (group) => {
    if (!mainThread?.every((row) => typeof row?.group === "string")) return null;
    const matches = mainThread.filter((row) => row.group === group);
    return matches.every((row) => amount(row.duration) !== null)
      ? Math.round(matches.reduce((total, row) => total + row.duration, 0)) : null;
  };
  const measurement = measurementContext(report);
  const auditedFcpMs = time(numericValue("first-contentful-paint"));
  const auditedLcpMs = time(numericValue("largest-contentful-paint"));
  const layoutShift = numericValue("cumulative-layout-shift");
  return {
    page,
    measurement,
    observedFcpMs: time(metrics?.observedFirstContentfulPaint),
    auditedFcpMs,
    simulatedFcpMs: measurement.throttlingMethod === "simulate" ? auditedFcpMs : null,
    observedLcpMs: time(metrics?.observedLargestContentfulPaint),
    largestKind: largestKind(audits),
    auditedLcpMs,
    simulatedLcpMs: measurement.throttlingMethod === "simulate" ? auditedLcpMs : null,
    blockingMs: time(numericValue("total-blocking-time")),
    layoutShift: layoutShift === null ? null : Number(layoutShift.toFixed(4)),
    evaluateMs: durations("scriptEvaluation"),
    compileMs: durations("scriptParseCompile"),
    renderMs: durations("styleLayout"),
    resources,
  };
}

export async function printPublicRenderCosts() {
  const folder = new URL("../../.lighthouseci/", import.meta.url);
  const files = await readdir(folder, { withFileTypes: true });
  for (const file of files.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    if (!file.isFile() || !file.name.endsWith(".report.json")) continue;
    const result = publicRenderCost(JSON.parse(await readFile(new URL(encodeURIComponent(file.name), folder), "utf8")));
    if (result) console.log("UI timing", JSON.stringify(result));
  }
}
