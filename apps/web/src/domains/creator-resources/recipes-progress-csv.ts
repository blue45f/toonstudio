import { RECIPES, type Recipe } from "./recipes";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeRecipesCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseRecipeAmountParam(raw: string | null, recipe: Recipe): number {
  if (!raw) return recipe.initial;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return recipe.initial;
  return Math.max(recipe.min, Math.min(recipe.max, Math.round(parsed)));
}

export function buildRecipesProgressCsv(
  recipes: readonly Recipe[] = RECIPES,
  checkedIds: ReadonlySet<string> = new Set(),
  activeLesson?: { readonly id: string; readonly amount: number },
): string {
  const header = [
    "레시피ID",
    "태그",
    "실습제목",
    "소요시간(분)",
    "조절지표",
    "적용값",
    "단계번호",
    "실습내용",
    "체크상태",
  ];
  const rows: (string | number)[][] = [];
  for (const recipe of recipes) {
    const appliedValue =
      activeLesson && activeLesson.id === recipe.id ? activeLesson.amount : recipe.initial;
    recipe.steps.forEach((step, index) => {
      const checkKey = `recipe-${recipe.id}-${index}`;
      rows.push([
        recipe.id,
        recipe.tag,
        recipe.title,
        recipe.minutes,
        recipe.control,
        appliedValue,
        index + 1,
        step,
        checkedIds.has(checkKey) ? "완료" : "미완료",
      ]);
    });
  }
  const lines = [header, ...rows].map((cols) => cols.map(escapeRecipesCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
