import type {
  FeatureOverviewCategory,
  FeatureOverviewText,
} from "./features-overview-data";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeFeaturesOverviewCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseFeaturesAreaParam(
  raw: string | null,
  validIds: readonly string[],
): string {
  const trimmed = (raw ?? "").trim();
  if (trimmed && validIds.includes(trimmed)) {
    return trimmed;
  }
  return "all";
}

export function parseFeaturesQueryParam(raw: string | null): string {
  return (raw ?? "").trim().slice(0, 80);
}

function pickText(text: FeatureOverviewText, isKo: boolean): string {
  return isKo ? text.ko : text.en;
}

// 예전 메뉴 이름이나 작가가 자주 쓰는 말로도 같은 화면을 찾을 수 있다.
const FEATURE_NAMES: Readonly<Record<string, readonly string[]>> = {
  "/publish": ["연재 센터", "게시 정보", "피드", "serialization center", "feed"],
  "/production": ["제작 허브", "제작 관리", "마감표", "production hub", "production management"],
  "/home": ["내 홈", "내 작업 홈", "최근 작품", "이어 그리기", "my home"],
  "/studio": ["전체 작품", "작품 보관함", "my projects"],
  "/studio/publish": ["원고 내보내기", "파일로 받기", "출력", "export", "preflight"],
};

export function filterFeatureCategories(
  categories: readonly FeatureOverviewCategory[],
  areaId: string,
  query: string,
  isKo: boolean,
): FeatureOverviewCategory[] {
  const words = query.toLowerCase().trim().split(/\s+/u).filter(Boolean);
  const byArea =
    areaId === "all"
      ? categories
      : categories.filter((category) => category.id === areaId);
  if (!words.length) return [...byArea];
  return byArea
    .map((category) => ({
      ...category,
      items: category.items.filter((item) => {
        const hay = [
          pickText(item.name, isKo),
          pickText(item.description, isKo),
          pickText(item.name, !isKo),
          pickText(category.title, isKo),
          item.href,
          ...(FEATURE_NAMES[item.href] ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return words.every((word) => hay.includes(word));
      }),
    }))
    .filter((category) => category.items.length > 0);
}

export function buildFeaturesOverviewCsv(
  categories: readonly FeatureOverviewCategory[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["영역ID", "영역명", "기능명", "정본경로", "기능설명"]
    : ["Area ID", "Area Title", "Feature Name", "Canonical Route", "Description"];

  const rows: string[][] = [];
  for (const category of categories) {
    const areaTitle = pickText(category.title, isKo);
    for (const item of category.items) {
      rows.push([
        category.id,
        areaTitle,
        pickText(item.name, isKo),
        item.href,
        pickText(item.description, isKo),
      ]);
    }
  }

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeFeaturesOverviewCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadFeaturesOverviewCsv(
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
