import type { CreatorResource } from "@/shared/lib/creator-resources";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeReferenceCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildReferenceAssetsCsv(
  items: readonly CreatorResource[],
  savedIds: ReadonlySet<string> = new Set(),
): string {
  const header = [
    "자료ID",
    "제목",
    "제작자",
    "부서",
    "문화권",
    "분류",
    "시대연도",
    "재료기법",
    "대표작여부",
    "보드저장",
    "권리표시",
    "원문URL",
    "조회시각",
  ];
  const rows = items.map((item) => [
    item.id,
    item.title,
    item.creator || "",
    item.asset?.department || "",
    item.asset?.culture || "",
    item.asset?.classification || item.asset?.objectName || "",
    item.dateLabel || item.asset?.period || "",
    item.asset?.medium || "",
    item.asset?.isHighlight ? "대표작" : "일반",
    savedIds.has(item.id) ? "저장됨" : "미저장",
    item.license,
    item.sourceUrl,
    item.fetchedAt,
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeReferenceCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
