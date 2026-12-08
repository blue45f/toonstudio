import {
  downloadProductionCsv,
  escapeProductionCsvCell,
  serializeProductionCsvRows,
} from "./production-csv-utils";
import type { ResolvedVersionShare } from "./production-manuscript-version-share-api";

export type VersionSharePanelFilter = "all" | "details" | "voice";

export const escapeVersionShareCsvCell = escapeProductionCsvCell;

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
  return serializeProductionCsvRows([header, row]);
}

export const downloadVersionShareCsv = downloadProductionCsv;
