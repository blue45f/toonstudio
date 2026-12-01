/**
 * 다회차(1화~N화) 원고 연속성 가디언 브리지.
 *
 * - Wave 123: 캐릭터 복장·흉터/점·주요 소품 좌우 위치·대표 색상 OKLab ΔE 인과 연속성 감사 직접 실행
 * - Wave 139: 회차 간 나이·생사·계절·인과 연대기·이동 거리·복선 회수 원장 감사 직접 실행
 * - Wave 102: 회차별 컬러 스크립트 아크(말풍선 WCAG 대비·클라이맥스 대비·장면 색온도 전환) 직접 실행
 */

import {
  compileEpisodeColorScriptArc,
  type EpisodeColorScriptArc,
} from "../wasm64-wave102-emotional-color-script-relighting-engine";
import {
  auditEpisodeWardrobeContinuity,
  canonicalizeJsonForHash,
  compileWardrobeBible,
  computeFips1804Sha256Hex,
  computeOklabDeltaE,
  srgbTripletToOklab,
  srgbTripletToOklchCss,
  type SrgbTriplet,
  type WardrobeContinuityFinding,
} from "../wasm64-wave123-wardrobe-prop-continuity-bible-compiler";
import {
  auditSeriesTimelineCanon,
  type CharacterCanonSpec,
  type TimelineCanonIssue,
} from "../wasm64-wave139-series-timeline-canon-and-foreshadow-ledger";
import {
  buildCrossEpisodeObservations,
  buildTimelineEvents,
  buildUnifiedWardrobeBible,
  kelvinToApproximateSrgb,
  type CharacterContinuityAnchor,
  type CharacterFacialMarkAnchor,
  type CharacterPropAnchor,
  type ContinuityGuardianSeverity,
  type ContinuityGuardianVerdict,
  type ContinuityIssueSourceEngine,
  type ContinuityQuickFixPatch,
  type CrossEpisodeColorTemperatureCheck,
  type CrossEpisodeContinuityInput,
  type CrossEpisodeContinuityIssue,
  type CrossEpisodeContinuityReport,
  type EpisodeContinuitySnapshot,
  type EpisodeCutContinuityInput,
} from "./cross-episode-continuity-types";

export {
  kelvinToApproximateSrgb,
  type CharacterContinuityAnchor,
  type CharacterFacialMarkAnchor,
  type CharacterPropAnchor,
  type ContinuityGuardianSeverity,
  type ContinuityGuardianVerdict,
  type ContinuityIssueSourceEngine,
  type ContinuityQuickFixPatch,
  type CrossEpisodeColorTemperatureCheck,
  type CrossEpisodeContinuityInput,
  type CrossEpisodeContinuityIssue,
  type CrossEpisodeContinuityReport,
  type EpisodeContinuitySnapshot,
  type EpisodeCutContinuityInput,
};

const DEFAULT_MAX_KELVIN_JUMP = 1800;
const CRITICAL_KELVIN_JUMP = 3200;
const DEFAULT_MAX_CROSS_EPISODE_PALETTE_DE = 0.28;

const SEVERITY_ORDER: Readonly<Record<ContinuityGuardianSeverity, number>> = {
  critical: 0,
  warning: 1,
  info: 2,
};

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function mapSeverity(
  severity: WardrobeContinuityFinding["severity"] | TimelineCanonIssue["severity"],
): ContinuityGuardianSeverity {
  if (severity === "blocker") return "critical";
  if (severity === "warning") return "warning";
  return "info";
}

/**
 * 1화~N화 다회차 원고의 캐릭터 앵커(복장·흉터/점·소품 좌우·대표색),
 * 세계관 연표·복선, 장면 색온도·컬러 스크립트를 통합 교차 검증한다.
 */
export function auditCrossEpisodeContinuity(
  input: CrossEpisodeContinuityInput,
): CrossEpisodeContinuityReport {
  const sortedEpisodes = [...input.episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const episodeIdByNumber = new Map<number, string>();
  for (const ep of sortedEpisodes) episodeIdByNumber.set(ep.episodeNumber, ep.episodeId);

  // 1) Wave 123: 다회차 캐릭터 복장·흉터/점·소품 좌우·팔레트 OKLab ΔE 감사
  const wardrobeBible = buildUnifiedWardrobeBible(input);
  const compiledWardrobeBible = compileWardrobeBible(wardrobeBible);
  const { observations, cutToEpisode } = buildCrossEpisodeObservations(sortedEpisodes);
  const wardrobeAudit = auditEpisodeWardrobeContinuity(wardrobeBible, observations);

  // 2) Wave 139: 다회차 세계관 연표·캐릭터 나이·생사·계절·복선 회수 감사
  const canonCharacters: CharacterCanonSpec[] = input.characters.map((ch) => ({
    characterId: ch.characterId,
    nameKo: ch.nameKo,
    birthYear: ch.birthYear,
    birthMonth: ch.birthMonth,
    birthDay: ch.birthDay,
    initialLocationId: ch.initialLocationId,
    roleKo: ch.roleKo,
  }));
  const timelineCanonAudit = auditSeriesTimelineCanon({
    seriesId: input.seriesId,
    seriesTitleKo: input.seriesTitleKo,
    currentEpisodeNumber: input.currentEpisodeNumber,
    seriesCompleted: input.seriesCompleted,
    defaultHemisphere: input.defaultHemisphere,
    characters: canonCharacters,
    events: buildTimelineEvents(sortedEpisodes),
    foreshadowThreads: input.foreshadowThreads ?? [],
    locations: input.locations,
    transitLinks: input.transitLinks,
  });

  // 3) 감사 결과 수집 + Wave 102 컬러 스크립트 & 색온도 교차 점검
  const colorScriptAudits: Record<string, EpisodeColorScriptArc> = {};
  const draftIssues: Omit<CrossEpisodeContinuityIssue, "issueId">[] = [];
  const markIdSet = new Set<string>();
  for (const ch of input.characters) {
    for (const mark of ch.facialMarks ?? []) markIdSet.add(mark.markId);
  }

  for (const finding of wardrobeAudit.findings) {
    const epMeta = cutToEpisode.get(finding.cutId);
    const isMark = finding.slotId !== undefined && markIdSet.has(finding.slotId);
    draftIssues.push({
      severity: mapSeverity(finding.severity),
      sourceEngine: "wave123-wardrobe-prop",
      code: finding.code,
      episodeNumber: epMeta?.episodeNumber ?? null,
      episodeId: epMeta?.episodeId ?? null,
      cutId: finding.cutId,
      characterId: finding.characterId,
      messageKo: finding.messageKo,
      suggestedFixKo: finding.remediationKo,
      quickPatch:
        finding.slotId !== undefined
          ? {
              targetKind: isMark ? "character-mark" : "slot",
              targetId: `${finding.characterId}:${finding.slotId}`,
              expectedValueKo: finding.expectedSummaryKo,
            }
          : null,
    });
  }

  for (const issue of timelineCanonAudit.issues) {
    const epNum = issue.episodeNumber;
    draftIssues.push({
      severity: mapSeverity(issue.severity),
      sourceEngine: "wave139-timeline-canon",
      code: issue.code,
      episodeNumber: epNum,
      episodeId: epNum !== null ? (episodeIdByNumber.get(epNum) ?? null) : null,
      cutId: null,
      characterId: issue.characterIds[0] ?? null,
      messageKo: issue.messageKo,
      suggestedFixKo: issue.fixHintKo,
      quickPatch:
        issue.eventId !== null
          ? { targetKind: "timeline-event", targetId: issue.eventId, expectedValueKo: issue.fixHintKo }
          : null,
    });
  }

  const maxKelvinJump = input.maxAdjacentEpisodeKelvinJump ?? DEFAULT_MAX_KELVIN_JUMP;
  const maxPaletteDe = input.maxCrossEpisodePaletteDeltaE ?? DEFAULT_MAX_CROSS_EPISODE_PALETTE_DE;
  const colorTemperatureChecks: CrossEpisodeColorTemperatureCheck[] = [];

  for (let i = 0; i < sortedEpisodes.length; i += 1) {
    const ep = sortedEpisodes[i];
    if (ep === undefined) continue;

    if (ep.colorScriptScenes !== undefined && ep.colorScriptScenes.length > 0) {
      const arc = compileEpisodeColorScriptArc(ep.colorScriptScenes, {
        episodeId: ep.episodeId,
        episodeTitleKo: ep.titleKo,
      });
      colorScriptAudits[ep.episodeId] = arc;

      if (!arc.allBalloonWcagPassed) {
        draftIssues.push({
          severity: arc.minObservedBalloonWcagRatio < 3.0 ? "critical" : "warning",
          sourceEngine: "wave102-color-script",
          code: "color-script-balloon-contrast",
          episodeNumber: ep.episodeNumber,
          episodeId: ep.episodeId,
          cutId: arc.failingWcagSceneIds[0] ?? null,
          characterId: null,
          messageKo: `${String(ep.episodeNumber)}화 컬러 스크립트 말풍선 대비율이 최소 4.5:1 기준에 못 미쳐요(최저 ${String(round4(arc.minObservedBalloonWcagRatio))}:1).`,
          suggestedFixKo: "Wave 102가 제안한 고대비 말풍선 텍스트 색으로 교체하거나 배경 불투명도를 높이세요.",
          quickPatch: {
            targetKind: "balloon-contrast",
            targetId: arc.failingWcagSceneIds[0] ?? ep.episodeId,
            expectedValueKo: "WCAG 2.1 대비율 4.5:1 이상",
          },
        });
      }
      if (arc.climaxVerification.hasClimaxScene && !arc.climaxVerification.peakAchieved) {
        draftIssues.push({
          severity: "info",
          sourceEngine: "wave102-color-script",
          code: "color-script-climax-flat",
          episodeNumber: ep.episodeNumber,
          episodeId: ep.episodeId,
          cutId: arc.climaxVerification.climaxSceneIds[0] ?? null,
          characterId: null,
          messageKo: `${String(ep.episodeNumber)}화 클라이맥스 장면의 명암·채도 임팩트가 앞선 안정 장면보다 충분히 도드라지지 않았어요.`,
          suggestedFixKo: "클라이맥스 컷의 조명 대비나 핵심 강조색 채도를 한 단계 높여 연출 낙차를 확보하세요.",
          quickPatch: null,
        });
      }
    }

    const prev = i > 0 ? sortedEpisodes[i - 1] : undefined;
    if (prev === undefined) continue;
    const continuousScene =
      ep.continuesPreviousEpisodeScene === true ||
      (prev.locationId === ep.locationId && prev.worldDateIso === ep.worldDateIso);

    if (prev.sceneColorTemperatureKelvin !== undefined && ep.sceneColorTemperatureKelvin !== undefined) {
      const prevSrgb = kelvinToApproximateSrgb(prev.sceneColorTemperatureKelvin);
      const currSrgb = kelvinToApproximateSrgb(ep.sceneColorTemperatureKelvin);
      const deltaKelvin = Math.abs(ep.sceneColorTemperatureKelvin - prev.sceneColorTemperatureKelvin);
      const oklabDeltaE = round4(computeOklabDeltaE(srgbTripletToOklab(prevSrgb), srgbTripletToOklab(currSrgb)));
      let checkSeverity: ContinuityGuardianSeverity | "ok" = "ok";

      if (continuousScene && ep.intentionalLightingShift !== true) {
        if (deltaKelvin >= CRITICAL_KELVIN_JUMP) checkSeverity = "critical";
        else if (deltaKelvin >= maxKelvinJump) checkSeverity = "warning";
      }

      const fromOklchCss = srgbTripletToOklchCss(prevSrgb);
      const toOklchCss = srgbTripletToOklchCss(currSrgb);
      colorTemperatureChecks.push({
        fromEpisodeNumber: prev.episodeNumber,
        toEpisodeNumber: ep.episodeNumber,
        fromKelvin: prev.sceneColorTemperatureKelvin,
        toKelvin: ep.sceneColorTemperatureKelvin,
        deltaKelvin,
        fromOklchCss,
        toOklchCss,
        oklabDeltaE,
        continuousScene,
        severity: checkSeverity,
      });

      if (checkSeverity !== "ok") {
        draftIssues.push({
          severity: checkSeverity,
          sourceEngine: "bridge-color-temperature",
          code: "scene-color-temperature-jump",
          episodeNumber: ep.episodeNumber,
          episodeId: ep.episodeId,
          cutId: ep.cuts[0]?.cutId ?? null,
          characterId: null,
          messageKo:
            `${String(prev.episodeNumber)}화(${String(prev.sceneColorTemperatureKelvin)}K)에서 ` +
            `${String(ep.episodeNumber)}화(${String(ep.sceneColorTemperatureKelvin)}K)로 이어지는 동일 장면인데 ` +
            `색온도가 ${String(deltaKelvin)}K(OKLab ΔE ${String(oklabDeltaE)}) 급변했어요.`,
          suggestedFixKo:
            `직전 회차 색온도(${String(prev.sceneColorTemperatureKelvin)}K, ${fromOklchCss}) 기준으로 ` +
            `장면 조명 LUT를 맞추거나 시간 경과·조명 전환 표시를 추가하세요.`,
          quickPatch: {
            targetKind: "scene-lighting",
            targetId: ep.episodeId,
            expectedValueKo: `${String(prev.sceneColorTemperatureKelvin)}K (${fromOklchCss})`,
          },
        });
      }
    }

    const prevArc = colorScriptAudits[prev.episodeId];
    const currArc = colorScriptAudits[ep.episodeId];
    if (continuousScene && ep.intentionalLightingShift !== true && prevArc && currArc) {
      const prevLast = prevArc.scenes[prevArc.scenes.length - 1];
      const currFirst = currArc.scenes[0];
      if (prevLast && currFirst) {
        const prevTuple: SrgbTriplet = [prevLast.dominantSrgb.r, prevLast.dominantSrgb.g, prevLast.dominantSrgb.b];
        const currTuple: SrgbTriplet = [currFirst.dominantSrgb.r, currFirst.dominantSrgb.g, currFirst.dominantSrgb.b];
        const arcDe = round4(computeOklabDeltaE(prevTuple, currTuple));
        if (arcDe > maxPaletteDe) {
          draftIssues.push({
            severity: "warning",
            sourceEngine: "wave102-color-script",
            code: "cross-episode-color-script-drift",
            episodeNumber: ep.episodeNumber,
            episodeId: ep.episodeId,
            cutId: currFirst.sceneId,
            characterId: null,
            messageKo:
              `${String(prev.episodeNumber)}화 마지막 씬과 ${String(ep.episodeNumber)}화 첫 씬의 ` +
              `우세 색채 스크립트 격차(OKLab ΔE ${String(arcDe)})가 허용치(${String(maxPaletteDe)})를 넘겼어요.`,
            suggestedFixKo: "이어지는 첫 장면의 배경·조명 프리셋을 직전 회차 엔딩 무드와 맞추세요.",
            quickPatch: { targetKind: "scene-lighting", targetId: currFirst.sceneId, expectedValueKo: prevLast.presetLabelKo },
          });
        }
      }
    }
  }

  draftIssues.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    const epDiff = (a.episodeNumber ?? 999_999) - (b.episodeNumber ?? 999_999);
    if (epDiff !== 0) return epDiff;
    if (a.code !== b.code) return a.code < b.code ? -1 : 1;
    const idA = `${a.cutId ?? ""}:${a.characterId ?? ""}`;
    const idB = `${b.cutId ?? ""}:${b.characterId ?? ""}`;
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });

  const issues: CrossEpisodeContinuityIssue[] = draftIssues.map((item, idx) => ({
    ...item,
    issueId: `CG-${String(idx + 1).padStart(4, "0")}`,
  }));

  let criticalCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const item of issues) {
    if (item.severity === "critical") criticalCount += 1;
    else if (item.severity === "warning") warningCount += 1;
    else infoCount += 1;
  }

  const verdict: ContinuityGuardianVerdict =
    criticalCount > 0 ? "block" : warningCount > 0 ? "warn" : "pass";
  const auditedEpisodeNumbers = sortedEpisodes.map((ep) => ep.episodeNumber);
  const reportSha256Hex = computeFips1804Sha256Hex(
    canonicalizeJsonForHash({
      seriesId: input.seriesId,
      auditedEpisodeNumbers,
      verdict,
      wardrobeAuditSha: wardrobeAudit.auditSha256Hex,
      canonLedgerSha: timelineCanonAudit.canonLedgerSha256Hex,
      issues: issues.map((it) => ({ id: it.issueId, sev: it.severity, src: it.sourceEngine, code: it.code, ep: it.episodeNumber, cut: it.cutId })),
    }),
  );

  const summaryKo =
    `[${input.seriesTitleKo}] ${String(auditedEpisodeNumbers.length)}개 회차 교차 검수 결과: ` +
    `${verdict === "pass" ? "통과" : verdict === "warn" ? "주의 필요" : "출고 차단"} ` +
    `(치명 ${String(criticalCount)}건 · 경고 ${String(warningCount)}건 · 참고 ${String(infoCount)}건).`;

  return {
    seriesId: input.seriesId,
    seriesTitleKo: input.seriesTitleKo,
    auditedEpisodeNumbers,
    verdict,
    criticalCount,
    warningCount,
    infoCount,
    issues,
    colorTemperatureChecks,
    compiledWardrobeBible,
    wardrobeAudit,
    timelineCanonAudit,
    colorScriptAudits,
    reportSha256Hex,
    summaryKo,
  };
}
