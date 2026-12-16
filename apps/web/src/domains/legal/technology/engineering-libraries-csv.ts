import type { LibraryGuideArea } from "./engineering-library-guide-types";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeEngineeringLibrariesCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildEngineeringLibrariesCsv(
  areas: readonly LibraryGuideArea[],
  locale: string,
): string {
  const header =
    locale === "en"
      ? ["AreaNumber", "AreaTitle", "AreaStatus", "LibraryName", "Kind", "Package", "License", "OneLine", "UsedFor"]
      : ["영역번호", "영역명", "영역상태", "라이브러리명", "구분", "패키지", "라이선스", "한줄소개", "적용역할"];

  const rows = areas.flatMap((area) =>
    area.libraries.map((card) => [
      area.number,
      locale === "en" ? area.title.en : area.title.ko,
      area.status,
      card.name,
      card.kind,
      card.package ?? "",
      card.license,
      locale === "en" ? card.oneLine.en : card.oneLine.ko,
      locale === "en" ? card.usedFor.en : card.usedFor.ko,
    ]),
  );

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringLibrariesCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringLibrariesCsv(
  areas: readonly LibraryGuideArea[],
  locale: string,
  filename = "toonstudio-engineering-libraries.csv",
): void {
  const csv = buildEngineeringLibrariesCsv(areas, locale);
  downloadCsvFile(filename, csv);
}
