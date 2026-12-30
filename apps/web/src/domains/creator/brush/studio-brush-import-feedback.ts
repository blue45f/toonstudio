import { createContext } from "react";

import type { ProductBrushLibraryAuthority } from "./studio-brush-library-sqlite-repository";
import type { StudioBrushPackCommitResult, StudioBrushPackImportResult } from "./studio-brush-pack-import-types";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type StudioBrushImportReport = Omit<StudioBrushPackImportResult, "brushes"> &
  StudioBrushPackCommitResult["saved"] & { readonly authority: ProductBrushLibraryAuthority };

export interface StudioBrushImportFeedbackProps {
  readonly report: StudioBrushImportReport | null;
  readonly onDismiss: () => void;
}

export const StudioBrushImportFeedbackContext = createContext<StudioBrushImportFeedbackProps | null>(null);

/** 패널을 열 때까지 표시 정보만 보관한다. 브러시 설정과 원본 파일은 저장소가 관리한다. */
export function createStudioBrushImportReport(
  { saved, result }: Pick<StudioBrushPackCommitResult, "saved" | "result">,
  authority: ProductBrushLibraryAuthority,
): StudioBrushImportReport {
  const { format, warnings, unmapped, unsupported, rights, preservation } = result;
  return {
    ...saved, authority, format, warnings, unmapped,
    ...(unsupported && { unsupported }),
    ...(rights && { rights }),
    ...(preservation && { preservation }),
  };
}

type Localize = (ko: string, en: string) => string;

export function studioBrushImportSummary(
  report: StudioBrushImportReport,
  bt: Localize = (ko, en) => translateBilingualPair("StudioBrushImportFeedback", ko, en),
): string {
  const { savedCount, skippedDuplicateCount: skipped } = report;
  const parts = [
    bt("브러시 {count}개 추가", savedCount === 1 ? "Added {count} brush" : "Added {count} brushes")
      .replace("{count}", String(savedCount)),
  ];
  if (skipped > 0) {
    parts.push(bt("중복 {count}개 제외", skipped === 1 ? "Skipped {count} duplicate" : "Skipped {count} duplicates")
      .replace("{count}", String(skipped)));
  }
  if (report.unmapped.length > 0) {
    parts.push(bt("일부 설정은 옮기지 못했어요.", "Some settings couldn’t be converted."));
  } else if (report.unsupported?.length) {
    parts.push(bt("일부 항목은 옮기지 못했어요.", "Some items couldn’t be converted."));
  }
  if (report.authority === "memory-session") {
    parts.push(bt("이번 세션만 사용", "This session only"));
  }
  return parts.join(" · ");
}
