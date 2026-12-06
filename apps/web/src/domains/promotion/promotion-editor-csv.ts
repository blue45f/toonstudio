import type { PromotionDraft } from "./promotion-draft";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapePromotionEditorCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePromotionKindPresetParam(
  raw: string | null,
): PromotionDraft["kind"] | null {
  if (
    raw === "series" ||
    raw === "trailer" ||
    raw === "process" ||
    raw === "feedback"
  ) {
    return raw;
  }
  return null;
}

export function buildPromotionDraftChecklistCsv(
  draft: PromotionDraft,
  tagsInput: string,
): string {
  const parsedTags = tagsInput
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const header = ["점검항목", "입력상태", "충족여부", "세부값"];
  const rows = [
    ["소개 유형", draft.kind, "충족", draft.kind],
    ["활동 단계", draft.stage, "충족", draft.stage],
    ["장르", draft.genre, "충족", draft.genre],
    [
      "작품명",
      draft.seriesTitle.trim() ? "입력됨" : "미입력",
      draft.seriesTitle.trim().length >= 2 ? "충족" : "보완필요",
      draft.seriesTitle.trim(),
    ],
    [
      "소개 제목",
      draft.title.trim() ? "입력됨" : "미입력",
      draft.title.trim().length >= 3 ? "충족" : "보완필요",
      draft.title.trim(),
    ],
    [
      "소개 본문 글자수",
      `${draft.description.trim().length}자`,
      draft.description.trim().length >= 20 ? "충족" : "보완필요",
      `최소 20자 권장`,
    ],
    [
      "표지 이미지",
      draft.cover.trim() ? "등록됨" : "타이포커버자동적용",
      "충족",
      draft.cover.trim() ? "커스텀표지" : "기본커버",
    ],
    [
      "태그 개수",
      `${parsedTags.length}개`,
      parsedTags.length <= 8 ? "충족" : "보완필요",
      parsedTags.join(" / "),
    ],
    [
      "권리 확인 동의",
      draft.rightsConfirmed ? "동의완료" : "미동의",
      draft.rightsConfirmed ? "충족" : "보완필요",
      draft.rightsConfirmed ? "Y" : "N",
    ],
  ];
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapePromotionEditorCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadPromotionEditorCsv(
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
