export function escapeCsvCell(value: unknown, guardFormula = true): string {
  let text = String(value ?? "");
  if (guardFormula && /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildCsvDocument(
  header: readonly string[],
  rows: readonly (readonly unknown[])[],
  guardFormula = true,
): string {
  const lines = [header, ...rows].map((row) =>
    row.map((cell) => escapeCsvCell(cell, guardFormula)).join(","),
  );
  return `\uFEFF${lines.join("\n")}`;
}

export function triggerCsvDownload(
  filename: string,
  csv: string,
  mimeType = "text/csv;charset=utf-8",
): void {
  const blob = new Blob([csv], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  try {
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}
