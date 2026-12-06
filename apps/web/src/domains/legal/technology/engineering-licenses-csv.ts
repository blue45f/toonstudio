import type { EngineeringLibraryLicense } from "./engineering-license-inventory";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringLicensesCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringLicensesCsv(
  licenses: readonly EngineeringLibraryLicense[],
  locale: "ko" | "en",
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
  locale: "ko" | "en",
  filename = "toonstudio-engineering-licenses.csv",
): void {
  const csv = buildEngineeringLicensesCsv(licenses, locale);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
