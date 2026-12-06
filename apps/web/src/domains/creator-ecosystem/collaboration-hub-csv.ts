import { COLLABORATION_TYPES, type BusinessVerificationStatus, type CollaborationProposalStatus, type CollaborationType } from "@/shared/lib/types";

export interface CreatorHubCsvItem {
  readonly userId: string;
  readonly name: string;
  readonly acceptedTypes: readonly CollaborationType[];
  readonly acceptUnverified: boolean;
  readonly note: string;
}

export interface ProposalHubCsvItem {
  readonly id: string;
  readonly type: CollaborationType;
  readonly organization: string;
  readonly senderVerificationStatus: BusinessVerificationStatus;
  readonly title: string;
  readonly budgetMinWon: number;
  readonly budgetMaxWon: number;
  readonly durationMonths: number;
  readonly exclusive: boolean;
  readonly status: CollaborationProposalStatus;
  readonly createdAt: string;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCollaborationCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseCollaborationTypeFilter(raw: string | null): CollaborationType | "all" {
  if (raw && (COLLABORATION_TYPES as readonly string[]).includes(raw)) {
    return raw as CollaborationType;
  }
  return "all";
}

export function filterPublicCreators<T extends CreatorHubCsvItem>(
  items: readonly T[],
  query: string,
  typeFilter: CollaborationType | "all",
  resolveTypeLabel?: (type: CollaborationType) => string,
): T[] {
  const normalizedQuery = query.normalize("NFC").trim().toLocaleLowerCase();
  return items.filter((creator) => {
    if (typeFilter !== "all" && !creator.acceptedTypes.includes(typeFilter)) {
      return false;
    }
    if (!normalizedQuery) return true;
    const typeText = creator.acceptedTypes
      .map((type) => (resolveTypeLabel ? `${type} ${resolveTypeLabel(type)}` : type))
      .join(" ");
    const haystack = `${creator.name} ${creator.note} ${typeText}`
      .normalize("NFC")
      .toLocaleLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function buildCollaborationCreatorsCsv(
  items: readonly CreatorHubCsvItem[],
  resolveTypeLabel: (type: CollaborationType) => string = (type) => type,
): string {
  const header = ["작가ID", "작가명", "수용제안유형", "미인증제안허용", "협업메모"];
  const rows = items.map((item) => [
    item.userId,
    item.name,
    item.acceptedTypes.map(resolveTypeLabel).join(" | "),
    item.acceptUnverified ? "허용" : "인증기업만",
    item.note,
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeCollaborationCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildCollaborationProposalsCsv(
  items: readonly ProposalHubCsvItem[],
  direction: "inbox" | "sent",
): string {
  const header = [
    "구분",
    "제안ID",
    "유형",
    "제목",
    "조직",
    "인증상태",
    "상태",
    "최소예산(원)",
    "최대예산(원)",
    "권리기간(개월)",
    "독점여부",
    "생성시각",
  ];
  const directionLabel = direction === "inbox" ? "받은제안" : "보낸제안";
  const rows = items.map((item) => [
    directionLabel,
    item.id,
    item.type,
    item.title,
    item.organization,
    item.senderVerificationStatus,
    item.status,
    item.budgetMinWon,
    item.budgetMaxWon,
    item.durationMonths,
    item.exclusive ? "독점" : "비독점",
    item.createdAt,
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeCollaborationCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCollaborationCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
