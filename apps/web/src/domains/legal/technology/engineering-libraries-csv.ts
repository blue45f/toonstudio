import type { LibraryGuideArea } from "./engineering-library-guide-types";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;

export function escapeEngineeringLibrariesCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

export function buildEngineeringLibrariesCsv(
  areas: readonly LibraryGuideArea[],
  locale: "ko" | "en",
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
  locale: "ko" | "en",
  filename = "toonstudio-engineering-libraries.csv",
): void {
  const csv = buildEngineeringLibrariesCsv(areas, locale);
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
