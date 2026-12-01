/**
 * 다회차 연속성 가디언 브리지의 도메인 타입 계약 및
 * Wave 123/139 입력 어댑터·색온도 변환 유틸리티.
 */

import type {
  EpisodeColorScriptArc,
  EpisodeSceneInput,
} from "../wasm64-wave102-emotional-color-script-relighting-engine";
import type {
  CharacterWardrobePreset,
  CompiledWardrobeBible,
  CutContinuityEvent,
  CutWardrobeObservation,
  EpisodeWardrobeBible,
  EpisodeWardrobeContinuityAudit,
  ObservedSlotState,
  SrgbTriplet,
  WardrobeHandedness,
  WardrobeSlotSpec,
} from "../wasm64-wave123-wardrobe-prop-continuity-bible-compiler";
import type {
  DepictedSeason,
  EpisodeTimelineEvent,
  ForeshadowThreadSpec,
  LocationTransitRule,
  SeriesTimelineCanonAuditResult,
  WorldHemisphere,
  WorldLocationSpec,
} from "../wasm64-wave139-series-timeline-canon-and-foreshadow-ledger";

export type ContinuityGuardianSeverity = "critical" | "warning" | "info";
export type ContinuityGuardianVerdict = "pass" | "warn" | "block";
export type ContinuityIssueSourceEngine =
  | "wave123-wardrobe-prop"
  | "wave139-timeline-canon"
  | "wave102-color-script"
  | "bridge-color-temperature";

export interface CharacterFacialMarkAnchor {
  readonly markId: string;
  readonly labelKo: string;
  readonly kind: "scar" | "mole" | "tattoo" | "birthmark";
  readonly side: WardrobeHandedness;
  readonly permanent: boolean;
  readonly canonicalSrgb?: SrgbTriplet;
  readonly maxAllowedOklabDeltaE?: number;
}

export interface CharacterPropAnchor {
  readonly propId: string;
  readonly labelKo: string;
  readonly handedness: WardrobeHandedness;
  readonly required: boolean;
  readonly canonicalSrgb: SrgbTriplet;
  readonly maxAllowedOklabDeltaE?: number;
}

export interface CharacterContinuityAnchor {
  readonly characterId: string;
  readonly nameKo: string;
  readonly birthYear: number;
  readonly birthMonth: number;
  readonly birthDay: number;
  readonly initialLocationId: string;
  readonly roleKo?: string;
  readonly defaultOutfitId?: string;
  readonly signatureColorSrgb?: SrgbTriplet;
  readonly wardrobePresets: readonly CharacterWardrobePreset[];
  readonly facialMarks?: readonly CharacterFacialMarkAnchor[];
  readonly signatureProps?: readonly CharacterPropAnchor[];
}

export interface EpisodeCutContinuityInput {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly sceneId?: string;
  readonly cutLabelKo?: string;
  readonly characterId: string;
  readonly lightingMoodLabelKo?: string;
  readonly lightingToleranceDeltaE?: number;
  readonly occludedSlotIds?: readonly string[];
  readonly events?: readonly CutContinuityEvent[];
  readonly slots: readonly ObservedSlotState[];
}

export interface EpisodeContinuitySnapshot {
  readonly episodeNumber: number;
  readonly episodeId: string;
  readonly titleKo: string;
  readonly worldDateIso: string;
  readonly locationId: string;
  readonly depictedSeason?: DepictedSeason;
  readonly sceneColorTemperatureKelvin?: number;
  readonly continuesPreviousEpisodeScene?: boolean;
  readonly intentionalLightingShift?: boolean;
  readonly presentCharacterIds?: readonly string[];
  readonly depictedAges?: Readonly<Record<string, number>>;
  readonly cuts: readonly EpisodeCutContinuityInput[];
  readonly timelineEvents?: readonly EpisodeTimelineEvent[];
  readonly colorScriptScenes?: readonly EpisodeSceneInput[];
}

export interface CrossEpisodeContinuityInput {
  readonly seriesId: string;
  readonly seriesTitleKo: string;
  readonly currentEpisodeNumber?: number;
  readonly seriesCompleted?: boolean;
  readonly defaultHemisphere?: WorldHemisphere;
  readonly defaultLightingToleranceDeltaE?: number;
  readonly maxAdjacentEpisodeKelvinJump?: number;
  readonly maxCrossEpisodePaletteDeltaE?: number;
  readonly characters: readonly CharacterContinuityAnchor[];
  readonly episodes: readonly EpisodeContinuitySnapshot[];
  readonly foreshadowThreads?: readonly ForeshadowThreadSpec[];
  readonly locations?: readonly WorldLocationSpec[];
  readonly transitLinks?: readonly LocationTransitRule[];
}

export interface ContinuityQuickFixPatch {
  readonly targetKind: "slot" | "character-mark" | "timeline-event" | "scene-lighting" | "balloon-contrast";
  readonly targetId: string;
  readonly expectedValueKo: string;
}

export interface CrossEpisodeContinuityIssue {
  readonly issueId: string;
  readonly severity: ContinuityGuardianSeverity;
  readonly sourceEngine: ContinuityIssueSourceEngine;
  readonly code: string;
  readonly episodeNumber: number | null;
  readonly episodeId: string | null;
  readonly cutId: string | null;
  readonly characterId: string | null;
  readonly messageKo: string;
  readonly suggestedFixKo: string;
  readonly quickPatch: ContinuityQuickFixPatch | null;
}

export interface CrossEpisodeColorTemperatureCheck {
  readonly fromEpisodeNumber: number;
  readonly toEpisodeNumber: number;
  readonly fromKelvin: number;
  readonly toKelvin: number;
  readonly deltaKelvin: number;
  readonly fromOklchCss: string;
  readonly toOklchCss: string;
  readonly oklabDeltaE: number;
  readonly continuousScene: boolean;
  readonly severity: ContinuityGuardianSeverity | "ok";
}

export interface CrossEpisodeContinuityReport {
  readonly seriesId: string;
  readonly seriesTitleKo: string;
  readonly auditedEpisodeNumbers: readonly number[];
  readonly verdict: ContinuityGuardianVerdict;
  readonly criticalCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
  readonly issues: readonly CrossEpisodeContinuityIssue[];
  readonly colorTemperatureChecks: readonly CrossEpisodeColorTemperatureCheck[];
  readonly compiledWardrobeBible: CompiledWardrobeBible;
  readonly wardrobeAudit: EpisodeWardrobeContinuityAudit;
  readonly timelineCanonAudit: SeriesTimelineCanonAuditResult;
  readonly colorScriptAudits: Readonly<Record<string, EpisodeColorScriptArc>>;
  readonly reportSha256Hex: string;
  readonly summaryKo: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/** Tanner 근사식으로 색온도(Kelvin, 1800K~12000K)를 sRGB 튜플로 변환한다. */
export function kelvinToApproximateSrgb(kelvin: number): SrgbTriplet {
  const temp = clamp(kelvin, 1800, 12000) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return [
    Math.round(clamp(r, 0, 255)),
    Math.round(clamp(g, 0, 255)),
    Math.round(clamp(b, 0, 255)),
  ];
}

/** 캐릭터 복장·흉터/점·시그니처 소품을 Wave 123 통합 옷장 바이블로 어댑팅한다. */
export function buildUnifiedWardrobeBible(input: CrossEpisodeContinuityInput): EpisodeWardrobeBible {
  const mergedPresets: CharacterWardrobePreset[] = [];
  const defaultOutfitByCharacter: Record<string, string> = {};

  for (let i = 0; i < input.characters.length; i += 1) {
    const ch = input.characters[i];
    if (ch === undefined) continue;

    const markSlots: WardrobeSlotSpec[] = (ch.facialMarks ?? []).map((mark) => ({
      slotId: mark.markId,
      category: "accessory",
      labelKo: `${mark.labelKo} (${mark.kind === "scar" ? "흉터" : mark.kind === "mole" ? "점" : "표식"})`,
      required: mark.permanent,
      handedness: mark.side,
      canonicalSrgb: mark.canonicalSrgb ?? [168, 108, 96],
      maxAllowedOklabDeltaE: mark.maxAllowedOklabDeltaE ?? 0.09,
      importance: mark.permanent ? "signature" : "standard",
    }));

    const propSlots: WardrobeSlotSpec[] = (ch.signatureProps ?? []).map((prop) => ({
      slotId: prop.propId,
      category: "accessory",
      labelKo: prop.labelKo,
      required: prop.required,
      handedness: prop.handedness,
      canonicalSrgb: prop.canonicalSrgb,
      maxAllowedOklabDeltaE: prop.maxAllowedOklabDeltaE ?? 0.075,
      importance: "signature",
    }));

    const basePresets: readonly CharacterWardrobePreset[] =
      ch.wardrobePresets.length > 0
        ? ch.wardrobePresets
        : [
            {
              characterId: ch.characterId,
              characterNameKo: ch.nameKo,
              outfitId: ch.defaultOutfitId ?? `${ch.characterId}-default`,
              outfitLabelKo: `${ch.nameKo} 기본 착장`,
              slots:
                ch.signatureColorSrgb !== undefined
                  ? [
                      {
                        slotId: `${ch.characterId}-signature-palette`,
                        category: "top",
                        labelKo: `${ch.nameKo} 대표 의상 색`,
                        required: true,
                        canonicalSrgb: ch.signatureColorSrgb,
                        maxAllowedOklabDeltaE: 0.07,
                        importance: "signature",
                      },
                    ]
                  : [],
            },
          ];

    for (let p = 0; p < basePresets.length; p += 1) {
      const preset = basePresets[p];
      if (preset === undefined) continue;
      const existingSlotIds = new Set(preset.slots.map((s) => s.slotId));
      const extraSlots: WardrobeSlotSpec[] = [];
      for (const slot of [...markSlots, ...propSlots]) {
        if (!existingSlotIds.has(slot.slotId)) {
          extraSlots.push(slot);
          existingSlotIds.add(slot.slotId);
        }
      }
      mergedPresets.push({
        ...preset,
        characterId: ch.characterId,
        characterNameKo: preset.characterNameKo ?? ch.nameKo,
        slots: [...preset.slots, ...extraSlots],
      });
    }

    const chosenDefault = ch.defaultOutfitId ?? basePresets[0]?.outfitId;
    if (chosenDefault !== undefined) {
      defaultOutfitByCharacter[ch.characterId] = chosenDefault;
    }
  }

  return {
    episodeId: `${input.seriesId}-multi-episode`,
    episodeTitleKo: `${input.seriesTitleKo} 다회차 통합 바이블`,
    presets: mergedPresets,
    defaultOutfitByCharacter,
    defaultLightingToleranceDeltaE: input.defaultLightingToleranceDeltaE ?? 0,
  };
}

/** 다회차 컷 관측을 Wave 123 시계열 컷 관측 배열로 변환한다. */
export function buildCrossEpisodeObservations(
  sortedEpisodes: readonly EpisodeContinuitySnapshot[],
): {
  readonly observations: readonly CutWardrobeObservation[];
  readonly cutToEpisode: ReadonlyMap<string, { readonly episodeNumber: number; readonly episodeId: string }>;
} {
  const observations: CutWardrobeObservation[] = [];
  const cutToEpisode = new Map<string, { readonly episodeNumber: number; readonly episodeId: string }>();

  for (let e = 0; e < sortedEpisodes.length; e += 1) {
    const ep = sortedEpisodes[e];
    if (ep === undefined) continue;
    for (let c = 0; c < ep.cuts.length; c += 1) {
      const cut = ep.cuts[c];
      if (cut === undefined) continue;
      const scopedCutId = `${ep.episodeId}:${cut.cutId}`;
      cutToEpisode.set(scopedCutId, { episodeNumber: ep.episodeNumber, episodeId: ep.episodeId });
      observations.push({
        cutId: scopedCutId,
        cutIndex: ep.episodeNumber * 10_000 + cut.cutIndex,
        sceneId: cut.sceneId ?? `${ep.episodeId}-scene`,
        cutLabelKo: cut.cutLabelKo ?? `${String(ep.episodeNumber)}화 ${cut.cutId}`,
        characterId: cut.characterId,
        lightingMoodLabelKo: cut.lightingMoodLabelKo,
        lightingToleranceDeltaE: cut.lightingToleranceDeltaE,
        occludedSlotIds: cut.occludedSlotIds,
        events: cut.events,
        slots: cut.slots,
      });
    }
  }

  return { observations, cutToEpisode };
}

/** 다회차 스냅샷을 Wave 139 세계관 연표 이벤트 배열로 변환한다. */
export function buildTimelineEvents(
  sortedEpisodes: readonly EpisodeContinuitySnapshot[],
): readonly EpisodeTimelineEvent[] {
  const events: EpisodeTimelineEvent[] = [];
  for (let i = 0; i < sortedEpisodes.length; i += 1) {
    const ep = sortedEpisodes[i];
    if (ep === undefined) continue;
    if (ep.timelineEvents !== undefined && ep.timelineEvents.length > 0) {
      for (let t = 0; t < ep.timelineEvents.length; t += 1) {
        const item = ep.timelineEvents[t];
        if (item !== undefined) events.push(item);
      }
      continue;
    }
    const derivedPresentIds =
      ep.presentCharacterIds !== undefined && ep.presentCharacterIds.length > 0
        ? ep.presentCharacterIds
        : Array.from(new Set(ep.cuts.map((c) => c.characterId)));
    events.push({
      eventId: `${ep.episodeId}-main`,
      titleKo: ep.titleKo,
      episodeNumber: ep.episodeNumber,
      sceneIndex: 1,
      worldDateIso: ep.worldDateIso,
      locationId: ep.locationId,
      depictedSeason: ep.depictedSeason,
      depictedAges: ep.depictedAges,
      presentCharacterIds: derivedPresentIds,
    });
  }
  return events;
}
