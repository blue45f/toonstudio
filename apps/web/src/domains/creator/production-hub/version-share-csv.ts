import type { ResolvedVersionShare } from "./production-manuscript-version-share-api";

export type VersionSharePanelFilter = "all" | "details" | "voice";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeVersionShareCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseVersionSharePanelParam(
  raw: string | null,
): VersionSharePanelFilter {
  if (raw === "details" || raw === "voice") {
    return raw;
  }
  return "all";
}

/**
 * 공유 링크 토큰(비밀)은 포함하지 않고 검증된 버전 메타데이터만 CSV로 직렬화한다.
 */
export function buildVersionShareMetadataCsv(
  share: ResolvedVersionShare,
): string {
  const header = [
    "작품제목",
    "원고제목",
    "버전이름",
    "버전메모",
    "생성시각ISO",
    "열람권한",
    "워터마크보호",
    "리비전ID",
    "리비전종류",
    "루트그래프해시",
  ];
  const row = [
    share.workTitle,
    share.artifactTitle,
    share.snapshot.name,
    share.snapshot.memo || "",
    share.snapshot.createdAt,
    share.permission,
    share.watermark ? "활성" : "비활성",
    share.revision.id,
    share.revision.kind,
    share.revision.rootGraphHash,
  ];
  const lines = [header, row].map((cols) =>
    cols.map(escapeVersionShareCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadVersionShareCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
