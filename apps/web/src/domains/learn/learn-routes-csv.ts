import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface LearnCurriculumRouteItem {
  readonly href: string;
  readonly areaKo: string;
  readonly areaEn: string;
  readonly titleKo: string;
  readonly titleEn: string;
}

export const LEARN_CURRICULUM_ROUTES: readonly LearnCurriculumRouteItem[] = [
  { href: "/learn", areaKo: "홈", areaEn: "Home", titleKo: "학습 홈", titleEn: "Learning home" },
  { href: "/learn/resources", areaKo: "자료", areaEn: "Resources", titleKo: "학습 자료실", titleEn: "Learning resources" },
  { href: "/learn/classroom", areaKo: "수업", areaEn: "Classroom", titleKo: "클래스룸", titleEn: "Classroom" },
  { href: "/learn/classes", areaKo: "수업", areaEn: "Classes", titleKo: "개설 반 목록", titleEn: "Class directory" },
  { href: "/learn/trace", areaKo: "실습", areaEn: "Practice", titleKo: "따라 그리기 실습", titleEn: "Trace practice" },
  { href: "/learn/direction", areaKo: "실습", areaEn: "Practice", titleKo: "연출 실험실", titleEn: "Direction practice" },
  { href: "/learn/process", areaKo: "실무", areaEn: "Workflow", titleKo: "웹툰 제작 공정", titleEn: "Webtoon process" },
  { href: "/learn/careers", areaKo: "진로", areaEn: "Careers", titleKo: "웹툰 직군과 진로", titleEn: "Webtoon careers" },
  { href: "/learn/contract-checklist", areaKo: "권리", areaEn: "Contracts", titleKo: "계약서 검토 체크리스트", titleEn: "Contract checklist" },
  { href: "/learn/accessibility", areaKo: "접근성", areaEn: "Accessibility", titleKo: "접근성 있는 웹툰 만들기", titleEn: "Accessible webtoons" },
  { href: "/learn/records", areaKo: "기록", areaEn: "Records", titleKo: "내 학습 기록", titleEn: "My learning records" },
];

export function escapeLearnRoutesCsvCell(raw: string): string {
  return escapeCsvCell(raw);
}

export function buildLearnCurriculumRoutesCsv(
  locale: "ko" | "en" = "ko",
  routes: readonly LearnCurriculumRouteItem[] = LEARN_CURRICULUM_ROUTES,
): string {
  const header = locale === "en" ? ["Area", "Title", "RoutePath"] : ["영역", "과정명", "경로"];
  const rows = routes.map((item) => [
    locale === "en" ? item.areaEn : item.areaKo,
    locale === "en" ? item.titleEn : item.titleKo,
    item.href,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeLearnRoutesCsvCell(String(cell))).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadLearnCurriculumRoutesCsv(
  locale: "ko" | "en" = "ko",
  filename = "toonstudio-learning-curriculum-map.csv",
): void {
  const csv = buildLearnCurriculumRoutesCsv(locale);
  downloadCsvFile(filename, csv);
}
