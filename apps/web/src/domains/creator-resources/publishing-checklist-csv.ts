import { escapeCsvCell } from "@/shared/lib/csv";

export interface PublishingChecklistItem {
  readonly id: string;
  readonly group: PublishingChecklistGroup;
  readonly title: string;
  readonly detail: string;
}

export const PUBLISHING_GROUPS = ["작품 소개", "원고 점검", "출처와 협업", "제출 준비"] as const;
export type PublishingChecklistGroup = (typeof PUBLISHING_GROUPS)[number];
export type PublishingStatusFilter = "all" | "pending" | "done";

export const PUBLISHING_CHECKLIST: readonly PublishingChecklistItem[] = [
  { id: "pitch", group: "작품 소개", title: "한 문장 소개와 장르를 정리했어요.", detail: "누가 무엇을 원하고 어떤 갈등을 겪는지 전달하는 소개를 작성하세요." },
  { id: "synopsis", group: "작품 소개", title: "시놉시스와 주요 인물 설정을 준비했어요.", detail: "제출처가 요구하는 분량과 결말 공개 여부를 원문에서 확인하세요." },
  { id: "audience", group: "작품 소개", title: "예상 독자와 작품의 강점을 설명할 수 있어요.", detail: "조회수나 시장 성과를 근거 없이 단정하지 말고 작품의 특징을 구체화하세요." },
  { id: "format", group: "원고 점검", title: "제출처의 최신 원고 규격을 확인했어요.", detail: "가로·세로 크기, 파일 형식, 용량, 색상 공간을 공식 안내에서 확인하세요. 플랫폼마다 달라요." },
  { id: "reading", group: "원고 점검", title: "휴대폰에서 대사와 스크롤 흐름을 확인했어요.", detail: "말풍선 순서, 작은 글자, 컷 간 여백과 중요한 장면의 잘림을 확인하세요." },
  { id: "proof", group: "원고 점검", title: "오탈자와 누락된 컷을 검수했어요.", detail: "편집 파일뿐 아니라 실제 제출용으로 내보낸 파일을 다시 열어보세요." },
  { id: "sources", group: "출처와 협업", title: "폰트·브러시·배경·음악의 이용조건을 기록했어요.", detail: "상업 이용, 수정, 재배포, 크레딧 조건을 각각 확인하세요." },
  { id: "partners", group: "출처와 협업", title: "공동 작업자의 크레딧과 공개 동의를 확인했어요.", detail: "원고·홍보 영상에 포함된 공동 작업물의 사용 범위를 정리하세요." },
  { id: "rights", group: "출처와 협업", title: "계약·공모전 조건을 검토했어요.", detail: "독점, 2차적 이용, 수익 배분 등 이해하지 못한 조항은 전문가에게 확인하세요." },
  { id: "deadline", group: "제출 준비", title: "접수 마감 날짜와 정확한 시간을 확인했어요.", detail: "기회센터 일정 파일은 날짜 참고용이에요. 원문 변경과 접수 시스템 점검을 확인하세요." },
  { id: "backup", group: "제출 준비", title: "편집 원본과 제출본을 별도로 백업했어요.", detail: "브라우저 저장 데이터만 믿지 말고 다른 저장 위치에 복사본을 보관하세요." },
  { id: "receipt", group: "제출 준비", title: "접수 후 제출 파일과 접수 확인을 보관했어요.", detail: "접수 번호, 확인 메일과 최종 파일 버전을 남기세요." },
];

export function escapePublishingCsvCell(raw: string | number | boolean | null | undefined): string {
  return escapeCsvCell(raw);
}

export function parsePublishingGroupParam(raw: string | null): PublishingChecklistGroup | "all" {
  if (raw && (PUBLISHING_GROUPS as readonly string[]).includes(raw)) {
    return raw as PublishingChecklistGroup;
  }
  return "all";
}

export function parsePublishingStatusParam(raw: string | null): PublishingStatusFilter {
  if (raw === "pending" || raw === "done") {
    return raw;
  }
  return "all";
}

export function filterPublishingChecklist(
  items: readonly PublishingChecklistItem[],
  checkedIds: ReadonlySet<string>,
  options: {
    readonly group: PublishingChecklistGroup | "all";
    readonly status: PublishingStatusFilter;
    readonly query: string;
  },
): PublishingChecklistItem[] {
  const normalizedQuery = options.query.normalize("NFC").trim().toLocaleLowerCase();
  return items.filter((item) => {
    if (options.group !== "all" && item.group !== options.group) return false;
    const isChecked = checkedIds.has(`publish-${item.id}`);
    if (options.status === "done" && !isChecked) return false;
    if (options.status === "pending" && isChecked) return false;
    if (!normalizedQuery) return true;
    const haystack = `${item.group} ${item.title} ${item.detail}`
      .normalize("NFC")
      .toLocaleLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function buildPublishingChecklistCsv(
  items: readonly PublishingChecklistItem[],
  checkedIds: ReadonlySet<string>,
): string {
  const header = ["항목ID", "분류", "점검항목", "상세가이드", "점검상태"];
  const rows = items.map((item) => {
    const checkKey = `publish-${item.id}`;
    return [
      checkKey,
      item.group,
      item.title,
      item.detail,
      checkedIds.has(checkKey) ? "완료" : "미완료",
    ];
  });
  const lines = [header, ...rows].map((cols) => cols.map(escapePublishingCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

/** 목록에 보이는 짧은 이름. 온전한 문장은 읽어 주는 이름과 설명에 남긴다. */
export const PUBLISHING_SHORT_LABELS: Readonly<Record<string, readonly [ko: string, en: string]>> = {
  pitch: ["한 줄 소개", "One-line pitch"],
  synopsis: ["시놉시스", "Synopsis"],
  audience: ["예상 독자", "Audience"],
  format: ["원고 규격", "File format"],
  reading: ["휴대폰 확인", "Phone reading"],
  proof: ["오탈자", "Proofread"],
  sources: ["이용조건", "Usage terms"],
  partners: ["공동 작업자", "Credits"],
  rights: ["계약 조건", "Contract terms"],
  deadline: ["마감 시각", "Deadline"],
  backup: ["백업", "Backup"],
  receipt: ["접수 확인", "Receipt"],
};
