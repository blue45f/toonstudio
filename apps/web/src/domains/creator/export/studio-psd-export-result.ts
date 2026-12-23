import { resolvePsdExportResultMessage } from "../status-i18n/studio-producer-error-i18n-exports";
import type { PsdExportResult } from "./studio-psd-export";

export function psdExportFileName(title: string): string {
  return `${title.trim() || "toonstudio-comic"}.psd`;
}

/** 내보내기 결과 요약 문구(패널 상태 배너용) — svgExportResultMessage 와 같은 톤. */
export function psdExportResultMessage(result: PsdExportResult): string {
  // 요약 함수는 생산자가 곧 표시 문구 함수라, 해석을 함수 내부로 옮긴
  // 집계 경계 예외로 전환한다(A4 D4, R15 — §3.10).
  const rasterized = result.lossManifest?.decisions
    .filter((decision) => decision.disposition === "rasterized")
    .reduce((total, decision) => total + decision.count, 0) ?? 0;
  const dropped = result.lossManifest?.decisions
    .filter((decision) => decision.disposition === "dropped")
    .reduce((total, decision) => total + decision.count, 0) ?? 0;
  return resolvePsdExportResultMessage({
    layerCount: result.layerCount,
    skippedCount: result.skipped.length,
    rasterizedCount: rasterized,
    droppedCount: dropped,
  });
}
