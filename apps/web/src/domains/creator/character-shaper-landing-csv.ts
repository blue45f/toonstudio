export type ShaperLandingSection = "none" | "guide" | "faq" | "quick-setup";

export interface CharacterShaperSpecRow {
  readonly stepOrder: number;
  readonly stageName: string;
  readonly inputFormat: string;
  readonly outputFormat: string;
  readonly layerCompatibility: string;
  readonly recommendedUse: string;
}

export const CHARACTER_SHAPER_SPEC_ROWS: readonly CharacterShaperSpecRow[] = [
  {
    stepOrder: 1,
    stageName: "체형·비율 프리셋 설정",
    inputFormat: "등신비·어깨·골반 수치 프리셋",
    outputFormat: "VRM/GLB 호환 골격 파라미터",
    layerCompatibility: "3D 스테이지·포저 공유",
    recommendedUse: "주연·조연 캐릭터 기본 체형 표준화",
  },
  {
    stepOrder: 2,
    stageName: "사진·웹캠 포즈 캡처",
    inputFormat: "레퍼런스 이미지·실시간 웹캠",
    outputFormat: "관절 회전·손가락 포즈 키프레임",
    layerCompatibility: "2D 캔버스·3D 배경 카메라 정합",
    recommendedUse: "액션·대화 컷의 빠른 앵글·동세 확정",
  },
  {
    stepOrder: 3,
    stageName: "모델 위 직접 드로잉",
    inputFormat: "펜·브러시 스트로크 입력",
    outputFormat: "표면 투영 선화·의상 가이드",
    layerCompatibility: "선화·음영 분리 레이어",
    recommendedUse: "회전 시에도 유지되는 문양·주름 스케치",
  },
  {
    stepOrder: 4,
    stageName: "투명 PNG 컷 즉시 투입",
    inputFormat: "카메라 구도·셀 음영 조명",
    outputFormat: "알파 채널 투명 PNG",
    layerCompatibility: "웹툰 원고 컷 레이어",
    recommendedUse: "말풍선·배경 위 캐릭터 즉시 합성",
  },
  {
    stepOrder: 5,
    stageName: "레이어 분리 PSD 내보내기",
    inputFormat: "윤곽선·셀음영·실루엣 마스크",
    outputFormat: "다중 레이어 PSD 문서",
    layerCompatibility: "스튜디오 편집기·외부 원고 마감 호환",
    recommendedUse: "후보정·채색 팀 협업 인계용 원고",
  },
];

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCharacterShaperCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseShaperLandingSectionParam(
  raw: string | null,
  hash = "",
): ShaperLandingSection {
  if (raw === "guide" || raw === "faq" || raw === "quick-setup") {
    return raw;
  }
  if (hash === "#how-to") {
    return "guide";
  }
  return "none";
}

export function buildCharacterShaperSpecCsv(
  rows: readonly CharacterShaperSpecRow[] = CHARACTER_SHAPER_SPEC_ROWS,
): string {
  const header = [
    "단계번호",
    "작업단계",
    "입력형식",
    "출력형식",
    "레이어호환",
    "권장용도",
  ];
  const dataRows = rows.map((row) => [
    row.stepOrder,
    row.stageName,
    row.inputFormat,
    row.outputFormat,
    row.layerCompatibility,
    row.recommendedUse,
  ]);
  const lines = [header, ...dataRows].map((cols) =>
    cols.map(escapeCharacterShaperCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCharacterShaperCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
