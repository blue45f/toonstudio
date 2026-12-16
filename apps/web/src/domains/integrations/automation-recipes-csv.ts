import type { IntegrationRecipeDraft } from "./integration-platform-types";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildAutomationRecipesCsv(
  rows: readonly IntegrationRecipeDraft[],
  ko: boolean,
): string {
  const header = ko
    ? ["레시피 ID", "이름", "트리거", "활성 여부", "액션·공급자"]
    : ["Recipe ID", "Name", "Trigger", "Enabled", "Actions & Providers"];
  const body = rows.map((recipe) =>
    [
      recipe.id,
      recipe.name,
      recipe.trigger,
      recipe.enabled,
      recipe.actions.map((a) => `${a.type}:${a.providerId}`).join(" / "),
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
