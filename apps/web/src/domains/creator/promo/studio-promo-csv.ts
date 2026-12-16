import { PROMO_FPS, promoTimeline, type PromoProject } from "./promo-model";
import type { PromoPreflightIssue } from "./promo-preflight";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type PromoHookArchetypeId =
  | "cliffhanger-0to3s"
  | "worldview-lore-reveal"
  | "character-voice-tease"
  | "action-beat-drop";

export function escapeStudioPromoCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
}

export function parsePromoHookParam(raw: string | null): PromoHookArchetypeId {
  if (
    raw === "worldview-lore-reveal" ||
    raw === "character-voice-tease" ||
    raw === "action-beat-drop"
  ) {
    return raw;
  }
  return "cliffhanger-0to3s";
}

export function parsePromoQualityParam(raw: string | null): 720 | 1080 {
  if (raw === "1080") return 1080;
  return 720;
}

export function buildStudioPromoTimelineCsv(
  project: PromoProject,
  hookArchetype: PromoHookArchetypeId,
  quality: 720 | 1080,
  issues: readonly PromoPreflightIssue[],
): string {
  const header = [
    "순번",
    "장면ID",
    "시작초",
    "길이초",
    "모션",
    "자막",
    "컷설명",
    "화면비율",
    "해상도",
    "훅아키타입",
    "점검경고수",
  ];
  const scenes = promoTimeline(project);
  const rows =
    scenes.length > 0
      ? scenes.map((scene, index) => [
          index + 1,
          scene.panel.id,
          (scene.from / PROMO_FPS).toFixed(2),
          (scene.duration / PROMO_FPS).toFixed(2),
          scene.panel.motion,
          scene.panel.caption,
          scene.panel.description,
          project.ratio,
          `${quality}p`,
          hookArchetype,
          issues.length,
        ])
      : [
          [
            0,
            "초안요약",
            "0.00",
            project.seconds.toFixed(2),
            project.style,
            project.cta,
            project.title,
            project.ratio,
            `${quality}p`,
            hookArchetype,
            issues.length,
          ],
        ];
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeStudioPromoCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadStudioPromoCsv(filename: string, csvContent: string): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
