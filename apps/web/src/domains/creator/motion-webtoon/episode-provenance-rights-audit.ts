import type { ComfyWorkflowTemplateId } from "@toonstudio/contracts/scenario-node-pipeline";

import type { CutProvenanceSummary, MotionEpisode } from "./motion-webtoon-model";

export type EpisodeProvenanceIssueCode =
  | "checkpoint-drift"
  | "baseline-checkpoint-mismatch"
  | "unanchored-character-cut"
  | "missing-provenance"
  | "rights-review-needed";

export interface EpisodeProvenanceIssue {
  readonly code: EpisodeProvenanceIssueCode;
  readonly severity: "warn";
  readonly cutIndices: readonly number[];
  readonly titleKo: string;
  readonly titleEn?: string;
  readonly detailKo: string;
  readonly detailEn?: string;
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

export type SeasonProvenanceIssueCode =
  | "cross-episode-checkpoint-drift"
  | "cross-episode-character-unlock"
  | "episode-provenance-gap";

export interface SeasonProvenanceIssue {
  readonly code: SeasonProvenanceIssueCode;
  readonly episodeIds: readonly string[];
  readonly titleKo: string;
  readonly detailKo: string;
}

export interface SeasonProvenanceConsistencyReport {
  readonly episodeCount: number;
  readonly totalCutCount: number;
  readonly lockedCutCount: number;
  readonly seasonScore: number;
  readonly uniqueCheckpoints: readonly string[];
  readonly readyForSeasonCommercialDelivery: boolean;
  readonly episodeReports: Readonly<Record<string, EpisodeProvenanceRightsReport>>;
  readonly issues: readonly SeasonProvenanceIssue[];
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

  const baselineCkpt = episode.baselineProvenance?.checkpointName.trim();
  if (baselineCkpt) {
    const mismatched = episode.cuts
      .map((cut, idx) => {
        const ckpt = cut.provenance?.checkpointName.trim();
        return ckpt && ckpt !== baselineCkpt ? idx : -1;
      })
      .filter((idx) => idx >= 0);
    if (mismatched.length > 0) {
      penalty += 18;
      issues.push({
        code: "baseline-checkpoint-mismatch",
        severity: "warn",
        cutIndices: mismatched,
        titleKo: `시즌 기준 체크포인트 이탈 (${mismatched.length}컷)`,
        detailKo: `시즌 잠금 모델(${baselineCkpt})과 다른 체크포인트가 컷 ${mismatched.map((i) => i + 1).join(", ")}번에 사용됐어요.`,
      });
    }
  }

  const usesCharacterLock =
    templates.has("ipadapter-faceid") ||
    templates.has("controlnet-ipadapter-hybrid") ||
    episode.baselineProvenance?.templateId === "ipadapter-faceid" ||
    episode.baselineProvenance?.templateId === "controlnet-ipadapter-hybrid";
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

  if (lockedCutCount > 0 || Boolean(episode.baselineProvenance)) {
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

/** 다회차 시즌 전체의 체크포인트 일관성·얼굴 잠금 계승·상업 권리 무결성을 교차 감사한다. */
export function auditSeasonProvenanceConsistency(
  episodes: readonly MotionEpisode[],
): SeasonProvenanceConsistencyReport {
  const episodeReports: Record<string, EpisodeProvenanceRightsReport> = {};
  const seasonCheckpoints = new Set<string>();
  const episodesWithCharLock: string[] = [];
  const episodesWithUnanchoredDialogue: string[] = [];
  const episodesWithGaps: string[] = [];
  let totalCutCount = 0;
  let lockedCutCount = 0;

  for (const ep of episodes) {
    const rep = auditEpisodeProvenanceAndRights(ep);
    episodeReports[ep.id] = rep;
    totalCutCount += rep.totalCutCount;
    lockedCutCount += rep.lockedCutCount;
    for (const ckpt of rep.uniqueCheckpoints) {
      seasonCheckpoints.add(ckpt);
    }
    if (ep.baselineProvenance?.checkpointName.trim()) {
      seasonCheckpoints.add(ep.baselineProvenance.checkpointName.trim());
    }
    if (
      rep.uniqueTemplates.includes("ipadapter-faceid") ||
      rep.uniqueTemplates.includes("controlnet-ipadapter-hybrid")
    ) {
      episodesWithCharLock.push(ep.id);
    }
    const hasSdxlDialogue = ep.cuts.some(
      (cut) =>
        cut.dialogues.length > 0 && cut.provenance?.templateId === "sdxl-base",
    );
    if (hasSdxlDialogue) {
      episodesWithUnanchoredDialogue.push(ep.id);
    }
    if (!rep.readyForCommercialDelivery) {
      episodesWithGaps.push(ep.id);
    }
  }

  const uniqueCheckpoints = [...seasonCheckpoints].sort((a, b) =>
    a.localeCompare(b, "en"),
  );
  const issues: SeasonProvenanceIssue[] = [];
  let penalty = 0;

  if (uniqueCheckpoints.length > 1) {
    penalty += 24;
    issues.push({
      code: "cross-episode-checkpoint-drift",
      episodeIds: episodes.map((e) => e.id),
      titleKo: `시즌 회차 간 체크포인트 모델 불일치 (${uniqueCheckpoints.length}종)`,
      detailKo: `시즌 전체에서 ${uniqueCheckpoints.join(", ")} 모델이 혼용돼 회차 간 작화 톤이 달라질 수 있어요.`,
    });
  }

  if (
    episodesWithCharLock.length > 0 &&
    episodesWithUnanchoredDialogue.length > 0
  ) {
    penalty += 16;
    issues.push({
      code: "cross-episode-character-unlock",
      episodeIds: episodesWithUnanchoredDialogue,
      titleKo: `시즌 후속 회차 인물 잠금 누락 (${episodesWithUnanchoredDialogue.length}개 회차)`,
      detailKo:
        "선행 회차에서 쓰던 FaceID·복합 잠금이 일부 회차 대사 컷에서 기본 SDXL로 풀려 있어요.",
    });
  }

  if (episodesWithGaps.length > 0) {
    penalty += Math.min(30, episodesWithGaps.length * 10);
    issues.push({
      code: "episode-provenance-gap",
      episodeIds: episodesWithGaps,
      titleKo: `개별 회차 권리·레시피 점검 필요 (${episodesWithGaps.length}개 회차)`,
      detailKo:
        "레시피 누락 또는 상업 권리 미확인 컷이 포함된 회차가 있어요.",
    });
  }

  return {
    episodeCount: episodes.length,
    totalCutCount,
    lockedCutCount,
    seasonScore: Math.max(35, 100 - penalty),
    uniqueCheckpoints,
    readyForSeasonCommercialDelivery: issues.length === 0,
    episodeReports,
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
      baselineProvenance: episode.baselineProvenance ?? null,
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

export function serializeSeasonRightsBomJson(
  episodes: readonly MotionEpisode[],
  seasonReport = auditSeasonProvenanceConsistency(episodes),
  exportedAtIso = new Date().toISOString(),
): string {
  const canonical = episodes
    .map(
      (ep) =>
        `${ep.id}:${ep.cuts.length}:${seasonReport.episodeReports[ep.id]?.provenanceScore ?? 100}`,
    )
    .join("|");
  const digestPayload = `season::${seasonReport.seasonScore}::${canonical}`;
  const integrityDigest = `${fnv1aHex(digestPayload, 0x811c9dc5)}${fnv1aHex(digestPayload, 0x9e3779b9)}`;

  return JSON.stringify(
    {
      schema: "toonstudio.season-provenance-rights-bom/1",
      exportedAtIso,
      episodeCount: seasonReport.episodeCount,
      totalCutCount: seasonReport.totalCutCount,
      lockedCutCount: seasonReport.lockedCutCount,
      seasonScore: seasonReport.seasonScore,
      readyForSeasonCommercialDelivery:
        seasonReport.readyForSeasonCommercialDelivery,
      uniqueCheckpoints: seasonReport.uniqueCheckpoints,
      issues: seasonReport.issues,
      episodes: episodes.map((ep) => ({
        episodeId: ep.id,
        titleKo: ep.titleKo,
        baselineProvenance: ep.baselineProvenance ?? null,
        report: seasonReport.episodeReports[ep.id],
      })),
      integrityDigest,
    },
    null,
    2,
  );
}
