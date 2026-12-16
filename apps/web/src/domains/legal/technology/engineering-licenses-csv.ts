import type { EngineeringLibraryLicense } from "./engineering-license-inventory";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function escapeEngineeringLicensesCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildEngineeringLicensesCsv(
  licenses: readonly EngineeringLibraryLicense[],
  locale: string,
): string {
  const header =
    locale === "en"
      ? ["Package", "Version", "License", "Surface", "CautionFlag", "Role", "OfficialUrl"]
      : ["패키지", "버전", "라이선스", "적용영역", "주의구분", "역할", "공식링크"];

  const rows = licenses.map((item) => [
    item.name,
    item.version,
    item.license,
    item.surface,
    item.flag ?? "",
    locale === "en" ? item.role.en : item.role.ko,
    item.url ?? "",
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeEngineeringLicensesCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEngineeringLicensesCsv(
  licenses: readonly EngineeringLibraryLicense[],
  locale: string,
  filename = "toonstudio-engineering-licenses.csv",
): void {
  const csv = buildEngineeringLicensesCsv(licenses, locale);
  downloadCsvFile(filename, csv);
}
