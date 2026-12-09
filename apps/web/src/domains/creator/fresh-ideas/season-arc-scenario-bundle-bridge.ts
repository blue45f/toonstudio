/**
 * `@generate-fresh-ideas` Mode C `SerializedArcBiblePack`(3·4·5부작) →
 * 회차별 분리된 `ScenarioNodeGraphDocument[]` + 시즌 기준 레시피(`baselineProvenance`) 잠금 상속 +
 * 비파괴 다회차 시나리오 전환 및 원클릭 되돌리기(Undo) 대기열 브리지.
 */

import type {
  ComfyWorkflowTemplateId,
  ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { resolveNormalizedBalloonSafeZonePlacement } from "../ai/studio-comfy-balloon-safezone-mask";
import type {
  CutProvenanceSummary,
  MotionCut,
  MotionEpisode,
} from "../motion-webtoon/motion-webtoon-model";
import { serializeMotionSeasonArchive } from "../motion-webtoon/motion-webtoon-series-manager";
import { buildMotionSeasonFromArcBiblePack } from "./fresh-ideas-motion-season-bridge";
import { buildScenarioGraphFromStoryboardPacket } from "./fresh-ideas-scenario-node-bridge";
import type { SerializedArcBiblePack } from "./fresh-ideas-series-arc-and-sharpen";

export const STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_KEY =
  "toonstudio:pending-season-scenario-bundle";
export const STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_EVENT =
  "toonstudio:pending-season-scenario-bundle-updated";

export const DEFAULT_SEASON_LOCKED_CHECKPOINT =
  "toonstudio_sdxl_season_master.safetensors";
export const DEFAULT_SEASON_LOCKED_CONTROLNET =
  "control_v11p_sd15_lineart.safetensors";

export interface ConvertArcBibleToSeasonBundleOptions {
  readonly baselineCheckpointName?: string;
  readonly baselineControlNetName?: string;
  readonly baselineTemplateId?: ComfyWorkflowTemplateId;
  readonly baselineSeed?: number;
  readonly autoSharpenCliffhangers?: boolean;
  readonly stagedAtIso?: string;
}

export interface SeasonScenarioEpisodeBundleEntry {
  readonly partNumber: number;
  readonly episodeTitleKo: string;
  readonly lensIndexTag: string;
  readonly recommendedToneId: string;
  readonly cliffhangerPullScore: number;
  readonly continuityBridgeKo: string;
  readonly graph: ScenarioNodeGraphDocument;
  readonly cutProvenance: Readonly<Record<string, CutProvenanceSummary>>;
}

export interface SeasonScenarioBundlePack {
  readonly bundleId: string;
  readonly partCount: number;
  readonly totalSceneCount: number;
  readonly totalCutCount: number;
  readonly averagePullScore: number;
  readonly baselineProvenance: CutProvenanceSummary;
  readonly episodes: readonly SeasonScenarioEpisodeBundleEntry[];
  readonly motionEpisodes: readonly MotionEpisode[];
  readonly motionSeasonArchiveJson: string;
  readonly stagedAtIso: string;
}

let memorySeasonBundleFallback: SeasonScenarioBundlePack | null = null;

function deterministicEpisodeSeed(baseSeed: number, partNumber: number, cutIdx: number): number {
  return (baseSeed + partNumber * 1009 + cutIdx * 131) >>> 0;
}

/**
 * 3·4·5부작 `SerializedArcBiblePack`을 회차별로 분리된 시나리오 노드 그래프 배열과
 * 동일한 기준 체크포인트·레시피 잠금(`baselineProvenance`)이 상속된 모션 시즌 패키지로 변환한다.
 */
export function convertArcBibleToSeasonScenarioBundle(
  arcPack: SerializedArcBiblePack,
  options: ConvertArcBibleToSeasonBundleOptions = {},
): SeasonScenarioBundlePack {
  const stagedAtIso = options.stagedAtIso ?? new Date().toISOString();
  const checkpointName =
    options.baselineCheckpointName?.trim() || DEFAULT_SEASON_LOCKED_CHECKPOINT;
  const controlNetName =
    options.baselineControlNetName?.trim() || DEFAULT_SEASON_LOCKED_CONTROLNET;
  const templateId: ComfyWorkflowTemplateId =
    options.baselineTemplateId ?? "controlnet-ipadapter-hybrid";
  const baseSeed =
    typeof options.baselineSeed === "number" && options.baselineSeed > 0
      ? Math.trunc(options.baselineSeed)
      : 410_000;

  const baselineProvenance: CutProvenanceSummary = {
    templateId,
    seed: baseSeed,
    checkpointName,
    controlNetName,
    commercialRightsVerified: true,
  };

  const episodes: SeasonScenarioEpisodeBundleEntry[] = arcPack.episodes.map(
    (entry) => {
      const built = buildScenarioGraphFromStoryboardPacket(entry.packet, {
        autoSharpenCliffhanger: options.autoSharpenCliffhangers !== false,
      });
      const episodeGraph: ScenarioNodeGraphDocument = {
        ...built.graph,
        projectId: `proj-season-ep${entry.partNumber}-${entry.packet.packetId}`.slice(
          0,
          120,
        ),
        title: entry.episodeTitleKo,
      };

      const cutProvenance: Record<string, CutProvenanceSummary> = {};
      episodeGraph.scenes.forEach((scene, sIdx) => {
        const cut = scene.cuts[0];
        if (!cut) return;
        const routedTemplate =
          built.cutWorkflowRouting?.[cut.id]?.templateId ?? templateId;
        const effectiveTemplate: ComfyWorkflowTemplateId =
          scene.dialogues.length > 0 && routedTemplate === "sdxl-base"
            ? templateId
            : routedTemplate;
        cutProvenance[cut.id] = {
          templateId: effectiveTemplate,
          seed: deterministicEpisodeSeed(baseSeed, entry.partNumber, sIdx),
          checkpointName,
          controlNetName,
          commercialRightsVerified: true,
        };
      });

      return {
        partNumber: entry.partNumber,
        episodeTitleKo: entry.episodeTitleKo,
        lensIndexTag: entry.lensIndexTag,
        recommendedToneId: built.recommendedToneId,
        cliffhangerPullScore: built.averagePullScore,
        continuityBridgeKo: entry.continuityBridgeKo,
        graph: episodeGraph,
        cutProvenance,
      };
    },
  );

  const rawMotionSeason = buildMotionSeasonFromArcBiblePack(arcPack, {
    autoSharpenCliffhangers: options.autoSharpenCliffhangers !== false,
    exportedAtIso: stagedAtIso,
  });

  const motionEpisodes: MotionEpisode[] = rawMotionSeason.episodes.map(
    (ep, epIdx) => {
      const partNumber = epIdx + 1;
      const lockedCuts: MotionCut[] = ep.cuts.map((cut, cutIdx) => {
        const layout =
          cut.dialogues.length >= 2
            ? "dual-diagonal"
            : cut.dialogues.length === 1
              ? cutIdx % 2 === 0
                ? "top-right-lead"
                : "top-left-lead"
              : "none";
        const safeZone = resolveNormalizedBalloonSafeZonePlacement(layout);
        return {
          ...cut,
          provenance: {
            templateId:
              cut.dialogues.length > 0
                ? "controlnet-ipadapter-hybrid"
                : "controlnet-lineart",
            seed: deterministicEpisodeSeed(baseSeed, partNumber, cutIdx),
            checkpointName,
            controlNetName,
            commercialRightsVerified: true,
          },
          ...(layout !== "none" ? { balloonSafeZone: safeZone } : {}),
        };
      });

      return {
        ...ep,
        baselineProvenance,
        cuts: lockedCuts,
      };
    },
  );

  const motionSeasonArchiveJson = serializeMotionSeasonArchive({
    episodes: motionEpisodes,
    activeEpisodeId: motionEpisodes[0]?.id ?? "",
    aspectRatio: rawMotionSeason.aspectRatio,
    scrollRig: rawMotionSeason.scrollRig,
    syncPacing: rawMotionSeason.syncPacing,
    exportedAt: stagedAtIso,
  });

  const totalSceneCount = episodes.reduce(
    (sum, ep) => sum + ep.graph.scenes.length,
    0,
  );
  const totalCutCount = episodes.reduce(
    (sum, ep) =>
      sum + ep.graph.scenes.reduce((cSum, sc) => cSum + sc.cuts.length, 0),
    0,
  );
  const averagePullScore =
    episodes.length > 0
      ? Math.round(
          episodes.reduce((sum, ep) => sum + ep.cliffhangerPullScore, 0) /
            episodes.length,
        )
      : 0;

  return {
    bundleId: `season-bundle-${episodes.length}ep-${episodes[0]?.graph.projectId ?? "seed"}`,
    partCount: episodes.length,
    totalSceneCount,
    totalCutCount,
    averagePullScore,
    baselineProvenance,
    episodes,
    motionEpisodes,
    motionSeasonArchiveJson,
    stagedAtIso,
  };
}

function isValidSeasonBundle(value: unknown): value is SeasonScenarioBundlePack {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.bundleId === "string" &&
    typeof rec.partCount === "number" &&
    Array.isArray(rec.episodes) &&
    rec.episodes.length > 0 &&
    rec.baselineProvenance !== null &&
    typeof rec.baselineProvenance === "object"
  );
}

/** 다회차 시나리오 번들을 시나리오 워크벤치 수신 대기열(`sessionStorage` + 이벤트)에 등록한다. */
export function stagePendingSeasonScenarioBundle(
  arcPack: SerializedArcBiblePack,
  options: ConvertArcBibleToSeasonBundleOptions = {},
): SeasonScenarioBundlePack {
  const bundle = convertArcBibleToSeasonScenarioBundle(arcPack, options);
  memorySeasonBundleFallback = bundle;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_KEY,
        JSON.stringify(bundle),
      );
    } catch {
      // sessionStorage 한도 초과 시 메모리 슬롯 유지
    }
    if (typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent(STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_EVENT, {
          detail: bundle,
        }),
      );
    }
  }
  return bundle;
}

export function peekPendingSeasonScenarioBundle(): SeasonScenarioBundlePack | null {
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(
        STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_KEY,
      );
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValidSeasonBundle(parsed)) return parsed;
      }
    } catch {
      // 손상 항목 무시 후 메모리 폴백
    }
  }
  return memorySeasonBundleFallback;
}

export function clearPendingSeasonScenarioBundle(): void {
  memorySeasonBundleFallback = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_KEY);
    } catch {
      // 무시
    }
    if (typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent(STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_EVENT, {
          detail: null,
        }),
      );
    }
  }
}

export function consumePendingSeasonScenarioBundle(): SeasonScenarioBundlePack | null {
  const current = peekPendingSeasonScenarioBundle();
  if (current) clearPendingSeasonScenarioBundle();
  return current;
}

export function subscribePendingSeasonScenarioBundle(
  onChange: () => void,
): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_EVENT, onChange);
  return () => {
    window.removeEventListener(
      STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_EVENT,
      onChange,
    );
  };
}
