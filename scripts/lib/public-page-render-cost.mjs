import { readdir, readFile } from "node:fs/promises";

const pages = new Map([
  ["http://127.0.0.1:4173/", "home"],
  ["http://127.0.0.1:4173/discover", "discover"],
]);
const amount = (value) => Number.isFinite(value) && value >= 0 ? value : 0;
const time = (value) => Number.isFinite(value) ? Math.round(value) : null;

/** 보고서 형식이 달라도 큰 요소가 이미지인지 제목인지 확인한다. 내용과 선택자는 버린다. */
function largestKind(audits) {
  const types = new Map([
    ["img", "image"], ["picture", "image"], ["video", "video"], ["svg", "vector"],
    ["h1", "heading"], ["h2", "heading"], ["h3", "heading"],
    ["p", "paragraph"], ["div", "block"], ["li", "list"], ["a", "link"], ["span", "text"],
  ]);
  for (const key of ["lcp-breakdown-insight", "largest-contentful-paint-element", "lcp-discovery-insight"]) {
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
  const audits = report.audits ?? {};
  const rows = (key) => audits[key]?.details?.items ?? [];
  const metrics = rows("metrics")[0];
  const requests = rows("network-requests");
  const resources = {};
  for (const type of ["Script", "Stylesheet", "Font", "Image"]) {
    const matches = requests.filter((request) => request.resourceType === type);
    const bytes = matches.reduce((total, request) => total + amount(request.transferSize), 0);
    resources[type] = { count: matches.length, kib: Math.round(bytes / 1024) };
  }
  const mainThread = rows("mainthread-work-breakdown");
  const durations = (group) => Math.round(mainThread.reduce((total, row) =>
    total + (row.group === group ? amount(row.duration) : 0), 0));
  return {
    page,
    observedFcpMs: time(metrics?.observedFirstContentfulPaint),
    simulatedFcpMs: time(audits["first-contentful-paint"]?.numericValue),
    observedLcpMs: time(metrics?.observedLargestContentfulPaint),
    largestKind: largestKind(audits),
    simulatedLcpMs: time(audits["largest-contentful-paint"]?.numericValue),
    blockingMs: time(audits["total-blocking-time"]?.numericValue),
    layoutShift: Number.isFinite(audits["cumulative-layout-shift"]?.numericValue)
      ? Number(audits["cumulative-layout-shift"].numericValue.toFixed(4)) : null,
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
