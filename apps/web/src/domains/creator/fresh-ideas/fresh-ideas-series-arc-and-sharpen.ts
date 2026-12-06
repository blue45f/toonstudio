/**
 * fresh-ideas-series-arc-and-sharpen.ts
 *
 * 1) `sharpenStoryboardPacingAndCliffhanger`: 3/4컷 콘티 패킷의 호흡 초과(>4.5초 / >45자) 말풍선을
 *    1호흡 단문으로 자동 압축하고, 설명형 엔딩 컷을 미해결 반전 클리프행어(strong-pull >= 82점)로 즉시 보강.
 * 2) `buildSerializedArcBiblePack`: 3/4/5부작 연재 커리큘럼 전체 회차를 일괄 콘티 패킷으로 합성해
 *    회차 간 클리프행어-오프닝 연결성 감사, 전 회차 콘티 바이블(.md), 편성표(UTF-8 BOM CSV), 통합 대본을 생성.
 * 3) `buildMeetingMessengerPreReadKo`: 30초 회의 브리프(+ Mode B 인계 채널 초안)를 메신저 사전 공유 4줄 카드로 직렬화.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크/스토리지 무의존).
 */

import {
  parseWebtoonScript,
  seedPanelsFromScript,
} from "../lettering/studio-script-to-panels-seed";
import type { RelayedModeBChannelDraft } from "./fresh-ideas-channel-preflight-relay";
import {
  auditStoryboardCliffhangerPull,
  type CliffhangerPullAuditReport,
} from "./fresh-ideas-cliffhanger-pull-audit";
import { auditAndNormalizeContinuityTerms } from "./fresh-ideas-continuity-term-guard";
import type { KoreanSpeechRegister } from "./fresh-ideas-contracts";
import {
  countEpisodeDialogueChars,
  EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG,
  type FreshIdeasEpisodeTelemetrySnapshot,
} from "./fresh-ideas-episode-telemetry-adapter";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import type { MeetingPrepBriefResult } from "./fresh-ideas-meeting-prep-engine";
import {
  deidentifyInternalDraftText,
  type ModeCEcosystemBundle,
} from "./fresh-ideas-quality-ecosystem";
import {
  buildThreeCutStoryboardSeedPacket,
  compressBalloonDialogueKo,
  MAX_MOBILE_BALLOON_CHARS,
  type FreshIdeasThreeCutStoryboardPacket,
  type StoryboardCameraShotCode,
  type StoryboardCutCountOption,
  type StoryboardSeedCutV3,
} from "./fresh-ideas-storyboard-seed-packet";
import {
  evaluateStoryboardVoiceRehearsal,
  type StoryboardVoiceRehearsalReport,
} from "./fresh-ideas-voice-rehearsal-meter";

export interface StoryboardSharpenResult {
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly changedCutNumbers: readonly number[];
  readonly beforeVoice: StoryboardVoiceRehearsalReport;
  readonly afterVoice: StoryboardVoiceRehearsalReport;
  readonly beforeCliffhanger: CliffhangerPullAuditReport;
  readonly afterCliffhanger: CliffhangerPullAuditReport;
  readonly summaryNoticeKo: string;
}

export interface SerializedArcEpisodeEntry {
  readonly partNumber: number;
  readonly episodeTitleKo: string;
  readonly lensIndexTag: string;
  readonly lensLabelKo: string;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly durationSeconds: number;
  readonly cliffhangerPullScore: number;
  readonly cliffhangerGradeLabelKo: string;
  readonly continuityBridgeKo: string;
}

export interface SerializedArcBiblePack {
  readonly partCount: number;
  readonly cutCountPerEpisode: StoryboardCutCountOption;
  readonly totalArcCuts: number;
  readonly totalVoiceSeconds: number;
  readonly averagePullScore: number;
  readonly allMobileLegible: boolean;
  readonly episodes: readonly SerializedArcEpisodeEntry[];
  readonly summaryBadgeKo: string;
  readonly arcBibleMarkdownKo: string;
  readonly arcScheduleCsvKo: string;
  readonly arcScheduleCsvWithBom: string;
  readonly combinedScriptTextKo: string;
}

const CLIFFHANGER_TAIL_BY_REGISTER: Readonly<Record<KoreanSpeechRegister, string>> = Object.freeze({
  haera: "뒤의 진짜 방아쇠는 무엇인가?",
  haeyo: "뒤의 진짜 방아쇠는 따로 있나요?",
  hapsyo: "뒤의 진짜 방아쇠는 따로 있습니까?",
});

function extractCompactAnchorTopic(rawText: string, fallbackTitleKo: string): string {
  const stripped = rawText
    .replace(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG, "")
    .replace(/^\[[^\]]+\]\s*/u, "")
    .replace(/[.?!,…·"'“”‘’()]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  const source = stripped.length >= 2 ? stripped : fallbackTitleKo.trim();
  const tokens = source.split(" ").filter(Boolean);
  const picked: string[] = [];
  let chars = 0;
  for (const tok of tokens) {
    const len = countEpisodeDialogueChars(tok);
    if (chars + len > 9) break;
    picked.push(tok);
    chars += len;
  }
  if (picked.length > 0) {
    return picked.join(" ");
  }
  return source.slice(0, 8).trim() || "이 장면";
}

function buildCutScriptBlock(cut: StoryboardSeedCutV3): string {
  const header = `[컷 ${cut.cutNumber} - ${cut.beatRoleKo} · ${cut.cameraShotCode} · ${cut.compositionKo}]`;
  const action = `${cut.actionDirectionKo} / 조명 · ${cut.lightingHintKo}`.replace(/[:：]/gu, " · ");
  const speaker = cut.speakerKo ?? "주인공";
  const dialogue =
    cut.dialogueKind === "narration"
      ? `나레이션: ${cut.dialogueDraftKo}`
      : cut.dialogueKind === "thought"
        ? `${speaker}(생각): ${cut.dialogueDraftKo}`
        : cut.dialogueKind === "shout"
          ? `${speaker}(외침): ${cut.dialogueDraftKo}`
          : `${speaker}: ${cut.dialogueDraftKo}`;
  return [header, action, dialogue].join("\n");
}

function rebuildPacketFromUpdatedCuts(
  packet: FreshIdeasThreeCutStoryboardPacket,
  nextCuts: readonly StoryboardSeedCutV3[],
): FreshIdeasThreeCutStoryboardPacket {
  const frozenCuts = Object.freeze([...nextCuts]);
  const allCutsMobileLegible = frozenCuts.every((cut) => cut.mobileBubbleLegible);
  const scriptText = frozenCuts.map(buildCutScriptBlock).join("\n\n");
  const parsedScript = parseWebtoonScript(scriptText);
  const canvasSeed = seedPanelsFromScript(scriptText, {
    pageIdPrefix: `fresh-ideas-v3-ep${packet.telemetry.episodeNumber}-${packet.lensIndexTag.replace(/\+/gu, "-")}-${packet.cutCountOption}c`,
  });
  const markdownLines = [
    `# ${packet.sourceTitleKo} — ${packet.cutCountOption}컷 콘티 초안 패킷 (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
    `- 패킷 ID: ${packet.packetId}`,
    `- 생성 모드: ${packet.generationModeLabelKo}`,
    `- 원고 실측 근거: ${packet.telemetryBasisKo}`,
    "",
    ...frozenCuts.flatMap((cut) => [
      `## 컷 ${cut.cutNumber} · ${cut.beatRoleKo} (${cut.cameraShotCode})`,
      `- 구도: ${cut.compositionKo}`,
      `- 대사 초안 (${cut.dialogueCharacterCount}자): ${cut.dialogueDraftKo}`,
      `- 조명 힌트: ${cut.lightingHintKo}`,
      `- 3D 배경·선화 가이드: ${cut.bg3dGuidanceKo}`,
      "",
    ]),
    ...(packet.preservedUrls.length > 0
      ? ["## 출처 링크", ...packet.preservedUrls.map((url, idx) => `- [출처 ${idx + 1}](${url})`)]
      : []),
  ];

  return Object.freeze({
    ...packet,
    cuts: frozenCuts,
    allCutsMobileLegible,
    scriptText,
    parsedScript,
    canvasSeed,
    clipboardMarkdownKo: markdownLines.join("\n").trim(),
  });
}

/**
 * 콘티 패킷의 호흡 초과 컷을 1호흡 단문으로 압축하고 마지막 컷을 고견인 클리프행어(strong-pull)로 보강한다.
 */
export function sharpenStoryboardPacingAndCliffhanger(
  packet: FreshIdeasThreeCutStoryboardPacket,
): StoryboardSharpenResult {
  const beforeVoice = evaluateStoryboardVoiceRehearsal(packet.cuts);
  const beforeCliffhanger = auditStoryboardCliffhangerPull(packet);
  const changedCutNumbers: number[] = [];
  const lastIdx = packet.cuts.length - 1;
  const prevCutShot = lastIdx >= 1 ? packet.cuts[lastIdx - 1]?.cameraShotCode : undefined;

  const updatedCuts = packet.cuts.map((cut, idx): StoryboardSeedCutV3 => {
    const isFinalCut = idx === lastIdx;
    const voiceMetric = beforeVoice.cuts[idx];
    const normalizedBase = auditAndNormalizeContinuityTerms(cut.dialogueDraftKo).normalizedText;

    if (!isFinalCut) {
      const needsBreathTrim =
        Boolean(voiceMetric && !voiceMetric.singleBreathPassed) ||
        countEpisodeDialogueChars(normalizedBase) > MAX_MOBILE_BALLOON_CHARS;
      let nextDialogue = normalizedBase;
      if (needsBreathTrim) {
        const dePaused = normalizedBase.replace(/[,，·…]+/gu, " ").replace(/\s+/gu, " ").trim();
        for (const maxBudget of [19, 16, 14] as const) {
          nextDialogue = compressBalloonDialogueKo(dePaused, packet.register, maxBudget);
          const probe = evaluateStoryboardVoiceRehearsal([
            {
              cutNumber: cut.cutNumber,
              beatRoleKo: cut.beatRoleKo,
              speakerKo: cut.speakerKo,
              dialogueDraftKo: nextDialogue,
            },
          ]);
          if (probe.allSingleBreathPassed) break;
        }
      }
      if (nextDialogue !== cut.dialogueDraftKo) {
        changedCutNumbers.push(cut.cutNumber);
      }
      const charCount = countEpisodeDialogueChars(nextDialogue);
      return Object.freeze({
        ...cut,
        dialogueDraftKo: nextDialogue,
        dialogueCharacterCount: charCount,
        mobileBubbleLegible: charCount <= MAX_MOBILE_BALLOON_CHARS,
      });
    }

    const needsCliffhangerBoost =
      beforeCliffhanger.gradeId !== "strong-pull" ||
      Boolean(voiceMetric && !voiceMetric.singleBreathPassed) ||
      countEpisodeDialogueChars(normalizedBase) > 28;

    if (!needsCliffhangerBoost && normalizedBase === cut.dialogueDraftKo) {
      return cut;
    }

    const keepMeasurementTag = normalizedBase.includes(EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG);
    const rawAnchor = extractCompactAnchorTopic(normalizedBase, packet.sourceTitleKo);
    const shortAnchor = rawAnchor.replace(/\s+/gu, " ").slice(0, 6).trim() || "이 장면";
    const shortTail =
      packet.register === "haera"
        ? "뒤의 진짜 원인은?"
        : packet.register === "hapsyo"
          ? "진짜 원인이 있습니까?"
          : "진짜 원인은 뭘까요?";
    const sharpenedDialogue = keepMeasurementTag
      ? `${EPISODE_TELEMETRY_MEASUREMENT_NEEDED_TAG} ${shortAnchor} 진짜 원인은?`
      : `${shortAnchor} ${shortTail}`;

    let nextShot: StoryboardCameraShotCode = cut.cameraShotCode;
    if (nextShot !== "ECU" && nextShot !== "CU" && nextShot !== "LOW") {
      nextShot = prevCutShot === "ECU" ? "LOW" : "ECU";
    } else if (prevCutShot && prevCutShot === nextShot) {
      nextShot = nextShot === "ECU" ? "LOW" : "ECU";
    }

    const nextLighting = /(?:역광|실루엣|림라이트|명암|대비|그림자)/u.test(cut.lightingHintKo)
      ? cut.lightingHintKo
      : `${cut.lightingHintKo} · 역광 실루엣 명암 대비 강화`;

    changedCutNumbers.push(cut.cutNumber);
    const charCount = countEpisodeDialogueChars(sharpenedDialogue);
    return Object.freeze({
      ...cut,
      cameraShotCode: nextShot,
      lightingHintKo: nextLighting,
      dialogueDraftKo: sharpenedDialogue,
      dialogueCharacterCount: charCount,
      mobileBubbleLegible: charCount <= MAX_MOBILE_BALLOON_CHARS,
    });
  });

  const nextPacket = rebuildPacketFromUpdatedCuts(packet, updatedCuts);
  const afterVoice = evaluateStoryboardVoiceRehearsal(nextPacket.cuts);
  const afterCliffhanger = auditStoryboardCliffhangerPull(nextPacket);

  const summaryNoticeKo =
    changedCutNumbers.length > 0
      ? `컷 ${changedCutNumbers.join("·")} 호흡·클리프행어 보강 완료 (엔딩 ${beforeCliffhanger.totalPullScore}→${afterCliffhanger.totalPullScore}점)`
      : `이미 전 컷 1호흡·강력 견인(${afterCliffhanger.totalPullScore}점) 기준을 충족해요.`;

  return Object.freeze({
    packet: nextPacket,
    changedCutNumbers: Object.freeze(changedCutNumbers),
    beforeVoice,
    afterVoice,
    beforeCliffhanger,
    afterCliffhanger,
    summaryNoticeKo,
  });
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/u.test(value) ? `'${value}` : value;
  if (/[",\r\n]/u.test(safe)) {
    return `"${safe.replace(/"/gu, '""')}"`;
  }
  return safe;
}

/**
 * Mode C의 3/4/5부작 연재 커리큘럼 전체 회차를 일괄 스토리보드 패킷으로 확장하여
 * 연재 아크 콘티 바이블(.md), 편성표(UTF-8 BOM CSV), 통합 대본을 생성한다.
 */
export function buildSerializedArcBiblePack(params: {
  readonly modeC: ModeCEcosystemBundle;
  readonly lenses: readonly FreshIdeaLensCardV2[];
  readonly sourceTitle: string;
  readonly register?: KoreanSpeechRegister;
  readonly cutCountOption?: StoryboardCutCountOption;
  readonly episodeTelemetry?: FreshIdeasEpisodeTelemetrySnapshot;
  readonly preservedUrls?: readonly string[];
  readonly maskConfidential?: boolean;
}): SerializedArcBiblePack {
  const cutCountOption: StoryboardCutCountOption = params.cutCountOption === 4 ? 4 : 3;
  const register: KoreanSpeechRegister = params.register ?? "haeyo";
  const applyMask = (raw: string): string =>
    params.maskConfidential ? deidentifyInternalDraftText(raw) : raw;

  const cleanSourceTitle = applyMask(params.sourceTitle.trim() || "연재 기획 아크");

  const rawPackets = params.modeC.serializedSeries.map((ep) => {
    const lens = params.lenses[ep.lensIndex] ?? params.lenses[0]!;
    return {
      ep,
      lens,
      packet: buildThreeCutStoryboardSeedPacket({
        lens,
        telemetry: params.episodeTelemetry,
        sourceTitle: `${cleanSourceTitle} ${ep.partNumber}화`,
        register,
        preservedUrls: params.preservedUrls,
        cutCountOption,
      }),
    };
  });

  const episodes: SerializedArcEpisodeEntry[] = rawPackets.map((item, idx) => {
    const voice = evaluateStoryboardVoiceRehearsal(item.packet.cuts, applyMask);
    const cliff = auditStoryboardCliffhangerPull(item.packet, applyMask);
    const finalCut = item.packet.cuts[item.packet.cuts.length - 1]!;
    const nextItem = rawPackets[idx + 1];
    const nextOpeningCut = nextItem?.packet.cuts[0];

    const continuityBridgeKo = nextOpeningCut
      ? `${item.ep.partNumber}화 엔딩(${finalCut.cameraShotCode}) 미해결 여운 → ${nextItem!.ep.partNumber}화 1컷(${nextOpeningCut.cameraShotCode} · ${nextOpeningCut.beatRoleKo}) 직결`
      : `시즌 완결 컷(${finalCut.cameraShotCode}) · 핵심 행동 기준선 확정`;

    return Object.freeze({
      partNumber: item.ep.partNumber,
      episodeTitleKo: applyMask(item.ep.episodeTitleKo),
      lensIndexTag: item.lens.indexTag,
      lensLabelKo: item.lens.labelKo,
      packet: item.packet,
      durationSeconds: voice.totalDurationSeconds,
      cliffhangerPullScore: cliff.totalPullScore,
      cliffhangerGradeLabelKo: cliff.gradeLabelKo,
      continuityBridgeKo,
    });
  });

  const partCount = episodes.length;
  const totalArcCuts = episodes.reduce((acc, ep) => acc + ep.packet.cuts.length, 0);
  const totalVoiceSeconds =
    Math.round(episodes.reduce((acc, ep) => acc + ep.durationSeconds, 0) * 10) / 10;
  const averagePullScore =
    partCount > 0
      ? Math.round(episodes.reduce((acc, ep) => acc + ep.cliffhangerPullScore, 0) / partCount)
      : 0;
  const allMobileLegible = episodes.every((ep) => ep.packet.allCutsMobileLegible);

  const summaryBadgeKo = `${partCount}부작 총 ${totalArcCuts}컷 · 누적 ${totalVoiceSeconds}초 · 평균 견인력 ${averagePullScore}/100`;

  const bibleSections = [
    `# [연재 아크 콘티 바이블] ${cleanSourceTitle} (${partCount}부작 · 회차당 ${cutCountOption}컷)`,
    `- 아크 요약: ${summaryBadgeKo} · 모바일 45자 적정 ${allMobileLegible ? "전 회차 통과" : "점검 필요"}`,
    "",
    ...episodes.flatMap((ep) => [
      `## ${ep.episodeTitleKo} [${ep.lensIndexTag} · ${ep.lensLabelKo}]`,
      `- 회차 호흡: 약 ${ep.durationSeconds}초 · 엔딩 견인력: ${ep.cliffhangerPullScore}/100 (${ep.cliffhangerGradeLabelKo})`,
      ...ep.packet.cuts.map(
        (cut) =>
          `- 컷 ${cut.cutNumber} (${cut.cameraShotCode} · ${cut.beatRoleKo}): "${applyMask(cut.dialogueDraftKo)}" [조명: ${cut.lightingHintKo}]`,
      ),
      `- 회차 연결 브리지: ${ep.continuityBridgeKo}`,
      "",
    ]),
  ];

  const csvHeader = "회차,렌즈코드,에피소드제목,컷수,예상낭독초,엔딩견인점수,다음화연결고리";
  const csvRows = episodes.map((ep) =>
    [
      `${ep.partNumber}화`,
      `${ep.lensIndexTag} ${ep.lensLabelKo}`,
      ep.episodeTitleKo,
      String(ep.packet.cuts.length),
      String(ep.durationSeconds),
      String(ep.cliffhangerPullScore),
      ep.continuityBridgeKo,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  const arcScheduleCsvKo = [csvHeader, ...csvRows].join("\n");

  const combinedScriptTextKo = episodes
    .map(
      (ep) =>
        `=== ${ep.episodeTitleKo} (${ep.lensIndexTag} · ${ep.lensLabelKo}) ===\n${applyMask(ep.packet.scriptText)}`,
    )
    .join("\n\n");

  return Object.freeze({
    partCount,
    cutCountPerEpisode: cutCountOption,
    totalArcCuts,
    totalVoiceSeconds,
    averagePullScore,
    allMobileLegible,
    episodes: Object.freeze(episodes),
    summaryBadgeKo,
    arcBibleMarkdownKo: bibleSections.join("\n").trim(),
    arcScheduleCsvKo,
    arcScheduleCsvWithBom: `\uFEFF${arcScheduleCsvKo}`,
    combinedScriptTextKo,
  });
}

/**
 * 30초 회의 브리프(+ 선택적 Mode B 인계 채널 초안)를 슬랙·구글 챗에 바로 붙여 넣을 수 있는 4줄 사전 공유 카드로 포맷한다.
 */
export function buildMeetingMessengerPreReadKo(params: {
  readonly brief: MeetingPrepBriefResult;
  readonly relayedChannelDraft?: RelayedModeBChannelDraft | null;
  readonly privacyMaskEnabled?: boolean;
}): string {
  const mask = (raw: string): string =>
    params.privacyMaskEnabled ? deidentifyInternalDraftText(raw) : raw;

  const channelLine = params.relayedChannelDraft
    ? `- 연결 초안 (${params.relayedChannelDraft.channelLabelKo}): ${mask(params.relayedChannelDraft.headlineKo)}`
    : null;

  return [
    `[사전 공유 · 30초 회의 요약] ${mask(params.brief.glanceCard.contextAndGoalKo)}`,
    ...(channelLine ? [channelLine] : []),
    `- 핵심 결정 요청: ${mask(params.brief.glanceCard.yourCoreMoveKo)}`,
    `- 사전 점검 리스크: ${mask(params.brief.glanceCard.topRiskKo)}`,
    `- 첫 논의 질문: ${mask(params.brief.openingMoveKo)}`,
  ].join("\n");
}
