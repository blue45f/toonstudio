export type ContractClauseFocus =
  | "mg-recoup-net"
  | "secondary-ip-split"
  | "hiatus-welfare";
export type ContractRsSplitRatio = "70-30" | "60-40" | "50-50";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeContractChecklistCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseContractClauseParam(
  raw: string | null,
): ContractClauseFocus {
  if (raw === "secondary-ip-split" || raw === "hiatus-welfare") {
    return raw;
  }
  return "mg-recoup-net";
}

export function parseContractRsRatioParam(
  raw: string | null,
): ContractRsSplitRatio {
  if (raw === "60-40" || raw === "50-50") {
    return raw;
  }
  return "70-30";
}

export function buildContractChecklistSummaryCsv(
  selectedClause: ContractClauseFocus,
  selectedRatio: ContractRsSplitRatio,
): string {
  const creatorPct = selectedRatio.split("-")[0] ?? "70";
  const header = [
    "조항ID",
    "검토항목",
    "선택여부",
    "RS배분비율",
    "표준계약서핵심체크포인트",
  ];
  const rows = [
    [
      "mg-recoup-net",
      "MG 차감 방식 & 총매출(Gross) RS",
      selectedClause === "mg-recoup-net" ? "선택됨" : "참고",
      selectedRatio.replace("-", ":"),
      "당월 MG 미회수분 이월 금지(비누적 차감) 여부 확인",
    ],
    [
      "secondary-ip-split",
      "2차적 저작물(영상·게임·굿즈) 별도 합의",
      selectedClause === "secondary-ip-split" ? "선택됨" : "참고",
      selectedRatio.replace("-", ":"),
      `별도 서면 합의 필수 및 작가 배분율(${creatorPct}% 기준) 확인`,
    ],
    [
      "hiatus-welfare",
      "50화 건강 휴재권 & 해지 시 권리 반환",
      selectedClause === "hiatus-welfare" ? "선택됨" : "참고",
      selectedRatio.replace("-", ":"),
      "50화당 유급 건강 휴재권 보장 및 해지 시 전송권 즉시 반환 확인",
    ],
  ];
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeContractChecklistCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadContractChecklistCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
