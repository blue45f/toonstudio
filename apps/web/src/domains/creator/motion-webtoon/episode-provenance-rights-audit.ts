import type { ComfyWorkflowTemplateId } from "@toonstudio/contracts/scenario-node-pipeline";

import type { CutProvenanceSummary, MotionEpisode } from "./motion-webtoon-model";

export type EpisodeProvenanceIssueCode =
  | "checkpoint-drift"
  | "unanchored-character-cut"
  | "missing-provenance"
  | "rights-review-needed";

export interface EpisodeProvenanceIssue {
  readonly code: EpisodeProvenanceIssueCode;
  readonly severity: "warn";
  readonly cutIndices: readonly number[];
  readonly titleKo: string;
  readonly detailKo: string;
}

export interface EpisodeProvenanceRightsReport {
  readonly totalCutCount: number;
  readonly lockedCutCount: number;
  readonly provenanceScore: number;
  readonly uniqueCheckpoints: readonly string[];
  readonly uniqueTemplates: readonly ComfyWorkflowTemplateId[];
  readonly readyForCommercialDelivery: boolean;
  readonly issues: readonly EpisodeProvenanceIssue[];
}

export interface EpisodeRightsBomCutRecord {
  readonly cutIndex: number;
  readonly cutId: string;
  readonly dialogueCount: number;
  readonly balloonSafeZoneLayout: string;
  readonly provenance: CutProvenanceSummary | null;
}

function isRasterGeneratedImageUrl(imageUrl: string): boolean {
  const trimmed = imageUrl.trim().toLowerCase();
  return (
    trimmed.startsWith("data:image/png") ||
    trimmed.startsWith("data:image/jpeg") ||
    trimmed.startsWith("data:image/webp") ||
    trimmed.startsWith("blob:")
  );
}

function fnv1aHex(text: string, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function auditEpisodeProvenanceAndRights(
  episode: MotionEpisode,
): EpisodeProvenanceRightsReport {
  const checkpoints = new Set<string>();
  const templates = new Set<ComfyWorkflowTemplateId>();
  let lockedCutCount = 0;

  episode.cuts.forEach((cut) => {
    if (!cut.provenance) return;
    lockedCutCount += 1;
    templates.add(cut.provenance.templateId);
    const ckpt = cut.provenance.checkpointName.trim();
    if (ckpt) checkpoints.add(ckpt);
  });

  const uniqueCheckpoints = [...checkpoints].sort((a, b) =>
    a.localeCompare(b, "en"),
  );
  const uniqueTemplates = [...templates];
  const issues: EpisodeProvenanceIssue[] = [];
  let penalty = 0;

  if (uniqueCheckpoints.length > 1) {
    const affected = episode.cuts
      .map((cut, idx) => (cut.provenance?.checkpointName.trim() ? idx : -1))
      .filter((idx) => idx >= 0);
    penalty += 22;
    issues.push({
      code: "checkpoint-drift",
      severity: "warn",
      cutIndices: affected,
      titleKo: `회차 내 체크포인트 모델 혼용 (${uniqueCheckpoints.length}종)`,
      detailKo: `${uniqueCheckpoints.join(", ")} 모델이 한 회차에 섞여 화풍·선 두께 이탈 위험이 있어요.`,
    });
  }

  const usesCharacterLock =
    templates.has("ipadapter-faceid") ||
    templates.has("controlnet-ipadapter-hybrid");
  if (usesCharacterLock) {
    const unanchored = episode.cuts
      .map((cut, idx) =>
        cut.dialogues.length > 0 && cut.provenance?.templateId === "sdxl-base"
          ? idx
          : -1,
      )
      .filter((idx) => idx >= 0);
    if (unanchored.length > 0) {
      penalty += 14;
      issues.push({
        code: "unanchored-character-cut",
        severity: "warn",
        cutIndices: unanchored,
        titleKo: `인물 대사 컷 FaceID·복합 잠금 누락 (${unanchored.length}컷)`,
        detailKo: `컷 ${unanchored.map((i) => i + 1).join(", ")}번이 기본 SDXL로만 생성돼 얼굴 일관성이 흔들릴 수 있어요.`,
      });
    }
  }

  if (lockedCutCount > 0) {
    const missing = episode.cuts
      .map((cut, idx) =>
        !cut.provenance && isRasterGeneratedImageUrl(cut.imageUrl) ? idx : -1,
      )
      .filter((idx) => idx >= 0);
    if (missing.length > 0) {
      penalty += 15;
      issues.push({
        code: "missing-provenance",
        severity: "warn",
        cutIndices: missing,
        titleKo: `생성 레시피 미박제 래스터 컷 감지 (${missing.length}컷)`,
        detailKo: `컷 ${missing.map((i) => i + 1).join(", ")}번에 시드·체크포인트 출처 레시피가 비어 있어요.`,
      });
    }
  }

  const rightsPending = episode.cuts
    .map((cut, idx) =>
      cut.provenance?.commercialRightsVerified === false ? idx : -1,
    )
    .filter((idx) => idx >= 0);
  if (rightsPending.length > 0) {
    penalty += 25;
    issues.push({
      code: "rights-review-needed",
      severity: "warn",
      cutIndices: rightsPending,
      titleKo: `상업 이용 권리 확인 필요 (${rightsPending.length}컷)`,
      detailKo: `컷 ${rightsPending.map((i) => i + 1).join(", ")}번의 모델·에셋 상업 권리 확인이 완료되지 않았어요.`,
    });
  }

  return {
    totalCutCount: episode.cuts.length,
    lockedCutCount,
    provenanceScore: Math.max(35, 100 - penalty),
    uniqueCheckpoints,
    uniqueTemplates,
    readyForCommercialDelivery: issues.length === 0,
    issues,
  };
}

export function serializeEpisodeRightsBomJson(
  episode: MotionEpisode,
  report = auditEpisodeProvenanceAndRights(episode),
  exportedAtIso = new Date().toISOString(),
): string {
  const cuts: EpisodeRightsBomCutRecord[] = episode.cuts.map((cut, index) => ({
    cutIndex: index + 1,
    cutId: cut.id,
    dialogueCount: cut.dialogues.length,
    balloonSafeZoneLayout: cut.balloonSafeZone?.layout ?? "none",
    provenance: cut.provenance ?? null,
  }));

  const canonical = cuts
    .map((item) =>
      item.provenance
        ? `${item.cutId}|${item.provenance.templateId}|${item.provenance.seed}|${item.provenance.checkpointName}|${item.provenance.imageContentHash ?? ""}`
        : `${item.cutId}|untracked`,
    )
    .join("\n");
  const digestPayload = `${episode.id}::${report.provenanceScore}::${canonical}`;
  const integrityDigest = `${fnv1aHex(digestPayload, 0x811c9dc5)}${fnv1aHex(digestPayload, 0x9e3779b9)}`;

  return JSON.stringify(
    {
      schema: "toonstudio.episode-provenance-rights-bom/1",
      exportedAtIso,
      episodeId: episode.id,
      titleKo: episode.titleKo,
      totalCutCount: report.totalCutCount,
      lockedCutCount: report.lockedCutCount,
      provenanceScore: report.provenanceScore,
      readyForCommercialDelivery: report.readyForCommercialDelivery,
      uniqueCheckpoints: report.uniqueCheckpoints,
      uniqueTemplates: report.uniqueTemplates,
      issues: report.issues,
      cuts,
      integrityDigest,
    },
    null,
    2,
  );
}
