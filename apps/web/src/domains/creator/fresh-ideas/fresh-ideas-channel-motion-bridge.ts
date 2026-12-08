/**
 * `@generate-fresh-ideas` Mode B 12종 멀티채널 초안 ⇄ 모션 웹툰(`MotionEpisode`) 360° 양방향 폐루프 브리지.
 *
 * 1) 정방향(Mode B -> Motion Webtoon):
 *    - `shorts-reels-60s`: 4박자 쇼츠 훅·본론·반론·CTA를 `9:16` 쾌속 이징(`ease-out-back`/`ease-out-cubic`),
 *      `-6dB` 덕킹, `A→B` 시선 포커스(`focusStart`→`focusEnd`)가 장착된 4컷 모션 회차로 변환한다.
 *    - `ig-carousel`: 슬라이드 카드를 `1:1` 스와이프 전환(`wipe-left`) 모션 회차로 변환한다.
 *    - `podcast-sheet`: 진행자 호스트(`friendly`) + 크리에이터 게스트(`passionate`) 2인 보이스 프리셋과
 *      `OTS`↔`MCU` 교차 시선 포커스가 입혀진 대화형 오디오그램 모션 회차(`1:1`)로 변환한다.
 *    - 기타 9종 채널·기술 스펙 초안: 대표 제목·핵심 본문·반론 케어·CTA 4컷 회차(`3:4` 또는 `16:9`)로 변환한다.
 * 2) 역방향(Motion Webtoon -> `@generate-fresh-ideas`):
 *    - 편집 중인 `MotionEpisode`와 출고 프리플라이트 QA(`auditEpisodePreflightQa`) 진단을 분석해
 *      5-Lens 리믹스·12채널 홍보 초안 시드(`MotionToFreshIdeasHandoffPacket`) 및 6관점 검수 신호를 역발행한다.
 */

import { stripEmotionMarkup } from "@/shared/voice/voice-emotion-markup";

import type { CutPanelSlantPresetId } from "../lettering/studio-cut-panel-slant-gutter-seed";
import {
  analyzeDialogueEmotion,
  emotionToSceneMood,
} from "../motion-webtoon/motion-webtoon-ai-director";
import type { MotionAspectRatioId } from "../motion-webtoon/motion-webtoon-aspect-safezone";
import { buildCaptionTrack, serializeCaptionsSrt } from "../motion-webtoon/motion-webtoon-captions";
import { auditEpisodePreflightQa } from "../motion-webtoon/motion-webtoon-episode-ops";
import {
  clampCutDuration,
  type CameraMove,
  type CutTransition,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
} from "../motion-webtoon/motion-webtoon-model";
import { sampleCutImageUri } from "../motion-webtoon/motion-webtoon-sample-art";
import { buildCutSfxCues } from "../motion-webtoon/motion-webtoon-sfx-auto";
import {
  extractStandaloneChannelCards,
  type HeadlineVariantKey,
} from "./fresh-ideas-channel-export-pack";
import {
  buildPodcastCueSheetPack,
  mergeGlossaryNormalizationRules,
} from "./fresh-ideas-channel-preflight-relay";
import type { ExpandedChannelDraftV2 } from "./fresh-ideas-channels-localization";
import { auditAndNormalizeContinuityTerms } from "./fresh-ideas-continuity-term-guard";
import type { CoreLensId, TargetChannelId } from "./fresh-ideas-contracts";
import type { FreshIdeasReviewFeedbackSignal } from "./fresh-ideas-lenses-engine";
import { resolveShotCameraFocusAndEasing } from "./fresh-ideas-motion-season-bridge";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  publishMotionHandoffToFreshIdeas,
  type MotionToFreshIdeasHandoffPacket,
} from "./fresh-ideas-spark-pace-bridge";
import type {
  StoryboardCameraShotCode,
  StoryboardCutCountOption,
} from "./fresh-ideas-storyboard-seed-packet";
import {
  writePendingMotionTimelineSeed,
  type MotionSeedCutMeta,
  type PendingMotionTimelineSeedPayload,
} from "./fresh-ideas-timeline-audio-bridge";

export interface BuildMotionEpisodeFromChannelOptions {
  readonly selectedHeadlineKey?: HeadlineVariantKey;
  readonly maskConfidential?: boolean;
  readonly customGlossarySpec?: string;
  readonly stagedAtIso?: string;
}

export interface BuiltChannelMotionEpisodePack {
  readonly channelId: TargetChannelId;
  readonly channelLabelKo: string;
  readonly recommendedAspectRatio: MotionAspectRatioId;
  readonly episode: MotionEpisode;
  readonly srtCaptionsKo: string;
  readonly episodeJson: string;
  readonly totalDurationSeconds: number;
  readonly transitionBridgeCount: number;
  readonly sfxCueCount: number;
  readonly cutMetas: readonly MotionSeedCutMeta[];
}

interface RawChannelCutSpec {
  readonly beatRoleKo: string;
  readonly speakerId: string;
  readonly dialogueKo: string;
  readonly shotCode: StoryboardCameraShotCode;
  readonly slantPresetId?: CutPanelSlantPresetId;
  readonly cameraMove: CameraMove;
  readonly intensity: number;
  readonly durationSeconds: number;
  readonly transitionIn: CutTransition;
}

/** 선형 인덱스 스캔으로 선행 `[라벨]` 프리픽스를 안전하게 제거한다 (백트래킹 정규식 무사용). */
function stripLeadingBracketTagLinear(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[")) return trimmed;
  const closeIdx = trimmed.indexOf("]");
  if (closeIdx < 0 || closeIdx > 64) return trimmed;
  return trimmed.slice(closeIdx + 1).trim();
}

function recommendAspectRatioForChannel(channelId: TargetChannelId): MotionAspectRatioId {
  if (channelId === "shorts-reels-60s") return "9:16";
  if (channelId === "ig-carousel" || channelId === "podcast-sheet") return "1:1";
  return "3:4";
}

function fallbackSceneMoodForLens(lensId: string): MotionSceneMood {
  if (lensId === "contrarian-take") return "tension";
  if (lensId === "personal-story-hook") return "romance";
  if (lensId === "practical-playbook") return "battle";
  return "mystery";
}

function clampSpokenLine(text: string, maxChars = 110): string {
  const compact = text.replace(/\s+/gu, " ").trim();
  if (compact.length <= maxChars) return compact;
  return `${compact.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Mode B 12종 채널·스펙 초안을 채널 네이티브 카메라 안무·캐스트·트랜지션·BGM 덕킹이 결합된
 * 즉시 재생 가능한 `MotionEpisode` + `.srt` 자막 + `.json` 패키지로 변환한다.
 */
export function buildMotionEpisodeFromChannelDraft(
  draft: ExpandedChannelDraftV2,
  options: BuildMotionEpisodeFromChannelOptions = {},
): BuiltChannelMotionEpisodePack {
  const selectedHeadlineKey = options.selectedHeadlineKey ?? "directThesisKo";
  const mergedRules = mergeGlossaryNormalizationRules(options.customGlossarySpec ?? "");
  const cleanText = (raw: string): string => {
    const masked = options.maskConfidential ? deidentifyInternalDraftText(raw) : raw;
    return auditAndNormalizeContinuityTerms(masked, mergedRules).normalizedText.trim();
  };

  const chosenHeadline = cleanText(draft.headlineVariants[selectedHeadlineKey]);
  const recommendedAspectRatio = recommendAspectRatioForChannel(draft.channelId);
  const episodeKey = `${draft.channelId}-${draft.indexTag}`;

  let characters: readonly MotionCharacter[];
  let cutSpecs: readonly RawChannelCutSpec[];

  if (draft.channelId === "podcast-sheet") {
    const podcastPack = buildPodcastCueSheetPack(draft, {
      selectedHeadlineKey,
      maskConfidential: options.maskConfidential,
      customGlossarySpec: options.customGlossarySpec,
    });
    const hostChar: MotionCharacter = Object.freeze({
      id: `char-${episodeKey}-host`,
      nameKo: "진행자 호스트",
      nameEn: "Podcast Host",
      presetId: "friendly",
    });
    const creatorChar: MotionCharacter = Object.freeze({
      id: `char-${episodeKey}-creator`,
      nameKo: "크리에이터 게스트",
      nameEn: "Creator Guest",
      presetId: "passionate",
    });
    characters = Object.freeze([hostChar, creatorChar]);

    cutSpecs = podcastPack.segments.map((seg, idx): RawChannelCutSpec => {
      const isHostTurn = idx % 2 === 0;
      const estimatedSec = podcastPack.voiceRehearsal.cuts[idx]?.estimatedSeconds ?? 6;
      const durationSeconds = clampCutDuration(Math.max(4, Math.min(12, Math.round(estimatedSec))));
      return {
        beatRoleKo: seg.windowLabelKo,
        speakerId: isHostTurn ? hostChar.id : creatorChar.id,
        dialogueKo: clampSpokenLine(seg.scriptKo, 130),
        shotCode: isHostTurn ? "OTS" : "MCU",
        slantPresetId: isHostTurn ? "dutch-right" : "dutch-left",
        cameraMove: isHostTurn ? "pan-right" : "pan-left",
        intensity: 0.54,
        durationSeconds,
        transitionIn: idx === 0 ? "fade" : "wipe-left",
      };
    });
  } else if (draft.channelId === "shorts-reels-60s") {
    const narrator: MotionCharacter = Object.freeze({
      id: `char-${episodeKey}-shorts`,
      nameKo: "쇼츠 내레이터",
      nameEn: "Shorts Narrator",
      presetId: "passionate",
    });
    characters = Object.freeze([narrator]);

    const bodyLines = draft.bodySectionsKo
      .filter((sec) => !sec.startsWith("참고 원문 출처:"))
      .slice(0, 4)
      .map((sec) => clampSpokenLine(stripLeadingBracketTagLinear(cleanText(sec)), 95));

    const fallbackBeats = [
      chosenHeadline,
      cleanText(draft.openingHookKo),
      cleanText(draft.preemptiveObjectionKo),
      cleanText(draft.closingCtaKo),
    ];
    const resolvedBeats = [0, 1, 2, 3].map(
      (idx) => bodyLines[idx] || clampSpokenLine(fallbackBeats[idx] ?? chosenHeadline, 95),
    );

    const shortsPresets: ReadonlyArray<{
      readonly role: string;
      readonly shot: StoryboardCameraShotCode;
      readonly slant: CutPanelSlantPresetId;
      readonly move: CameraMove;
      readonly intensity: number;
      readonly duration: number;
      readonly transition: CutTransition;
    }> = [
      { role: "0-3초 스크롤 스톱 훅", shot: "ECU", slant: "action-slash", move: "zoom-in", intensity: 0.78, duration: 3, transition: "flash" },
      { role: "핵심 문제·근거 제시", shot: "MCU", slant: "dutch-left", move: "pan-left", intensity: 0.62, duration: 5, transition: "wipe-left" },
      { role: "관점 반전·반론 돌파", shot: "OTS", slant: "dutch-right", move: "pan-right", intensity: 0.64, duration: 6, transition: "cut" },
      { role: "행동 촉구 클라이맥스", shot: "LOW", slant: "rect", move: "pan-up", intensity: 0.7, duration: 4, transition: "flash" },
    ];

    cutSpecs = shortsPresets.map((preset, idx): RawChannelCutSpec => ({
      beatRoleKo: preset.role,
      speakerId: narrator.id,
      dialogueKo: resolvedBeats[idx] ?? chosenHeadline,
      shotCode: preset.shot,
      slantPresetId: preset.slant,
      cameraMove: preset.move,
      intensity: preset.intensity,
      durationSeconds: preset.duration,
      transitionIn: preset.transition,
    }));
  } else if (draft.channelId === "ig-carousel") {
    const guideChar: MotionCharacter = Object.freeze({
      id: `char-${episodeKey}-carousel`,
      nameKo: "캐러셀 가이드",
      nameEn: "Carousel Guide",
      presetId: "friendly",
    });
    characters = Object.freeze([guideChar]);

    const cards = extractStandaloneChannelCards(draft, {
      maskConfidential: options.maskConfidential,
    }).slice(0, 6);
    const shotCycle: readonly StoryboardCameraShotCode[] = ["CU", "MS", "OTS", "MCU", "HIGH", "LOW"];
    const moveCycle: readonly CameraMove[] = ["zoom-in", "pan-right", "pan-left", "zoom-out", "pan-down", "pan-up"];

    cutSpecs =
      cards.length > 0
        ? cards.map((card, idx): RawChannelCutSpec => ({
            beatRoleKo: card.badgeKo,
            speakerId: guideChar.id,
            dialogueKo: clampSpokenLine(cleanText(card.bodyKo), 105),
            shotCode: shotCycle[idx % shotCycle.length] ?? "MS",
            cameraMove: moveCycle[idx % moveCycle.length] ?? "zoom-in",
            intensity: 0.52,
            durationSeconds: 4,
            transitionIn: idx === 0 ? "fade" : "wipe-left",
          }))
        : [
            {
              beatRoleKo: "표지 훅 슬라이드",
              speakerId: guideChar.id,
              dialogueKo: clampSpokenLine(chosenHeadline, 105),
              shotCode: "CU",
              cameraMove: "zoom-in",
              intensity: 0.56,
              durationSeconds: 4,
              transitionIn: "fade",
            },
          ];
  } else {
    const narrator: MotionCharacter = Object.freeze({
      id: `char-${episodeKey}-editorial`,
      nameKo: "내레이션",
      nameEn: "Narrator",
      presetId: "narrator",
    });
    characters = Object.freeze([narrator]);

    const primarySections = draft.bodySectionsKo
      .filter((sec) => !sec.startsWith("참고 원문 출처:"))
      .slice(0, 2)
      .map((sec) => clampSpokenLine(stripLeadingBracketTagLinear(cleanText(sec)), 110));

    const editorialBeats: ReadonlyArray<{
      readonly role: string;
      readonly text: string;
      readonly shot: StoryboardCameraShotCode;
      readonly move: CameraMove;
      readonly duration: number;
      readonly transition: CutTransition;
    }> = [
      { role: "대표 테제 오프닝", text: chosenHeadline, shot: "CU", move: "zoom-in", duration: 4, transition: "fade" },
      {
        role: "핵심 근거 전개",
        text: primarySections[0] || clampSpokenLine(cleanText(draft.openingHookKo), 110),
        shot: "MS",
        move: "pan-right",
        duration: 5,
        transition: "cut",
      },
      {
        role: "예상 반론 케어",
        text: primarySections[1] || clampSpokenLine(cleanText(draft.preemptiveObjectionKo), 110),
        shot: "OTS",
        move: "pan-left",
        duration: 5,
        transition: "wipe-left",
      },
      {
        role: "마무리 제안 CTA",
        text: clampSpokenLine(cleanText(draft.closingCtaKo), 110),
        shot: "LOW",
        move: "pan-up",
        duration: 4,
        transition: "fade",
      },
    ];

    cutSpecs = editorialBeats.map((beat): RawChannelCutSpec => ({
      beatRoleKo: beat.role,
      speakerId: narrator.id,
      dialogueKo: beat.text,
      shotCode: beat.shot,
      cameraMove: beat.move,
      intensity: 0.54,
      durationSeconds: beat.duration,
      transitionIn: beat.transition,
    }));
  }

  let transitionBridgeCount = 0;
  let sfxCueCount = 0;
  const cutMetas: MotionSeedCutMeta[] = [];

  const cuts: MotionCut[] = cutSpecs.map((spec, idx) => {
    const cutNumber = idx + 1;
    const choreo = resolveShotCameraFocusAndEasing(spec.shotCode, spec.slantPresetId);
    const detectedEmotion = analyzeDialogueEmotion(spec.dialogueKo);
    const rawMood = emotionToSceneMood(detectedEmotion);
    const sceneMood: MotionSceneMood =
      rawMood === "daily" ? fallbackSceneMoodForLens(draft.lensId) : rawMood;
    const autoSfx = buildCutSfxCues({
      dialogues: spec.dialogueKo ? [spec.dialogueKo] : [],
      moodHint: spec.beatRoleKo,
    });
    if (spec.transitionIn !== "cut") {
      transitionBridgeCount += 1;
    }
    sfxCueCount += autoSfx.length;

    cutMetas.push(
      Object.freeze({
        cutNumber,
        beatRoleKo: spec.beatRoleKo,
        cameraShotCode: spec.shotCode,
        dwellSeconds: spec.durationSeconds,
        ...(spec.slantPresetId ? { slantPresetId: spec.slantPresetId } : {}),
        bgmDuckingDb: -6,
        ...(autoSfx[0] ? { sfxKind: autoSfx[0].kind } : {}),
      }),
    );

    return Object.freeze({
      id: `cut-${episodeKey}-${cutNumber}`,
      imageUrl: sampleCutImageUri(idx),
      altKo: `컷 ${cutNumber} · ${spec.beatRoleKo} (${spec.shotCode})`,
      altEn: `Cut ${cutNumber} (${spec.shotCode})`,
      direction: Object.freeze({
        cameraMove: spec.cameraMove,
        durationSeconds: clampCutDuration(spec.durationSeconds),
        intensity: spec.intensity,
        easing: choreo.easing,
        focusStart: choreo.focusStart,
        focusEnd: choreo.focusEnd,
      }),
      transitionIn: spec.transitionIn,
      bgm: Object.freeze({
        sceneMood,
        crossfadeSeconds: spec.transitionIn === "flash" ? 0.8 : 2,
        duckingDb: -6,
      }),
      dialogues: spec.dialogueKo
        ? Object.freeze([
            Object.freeze({
              id: `dlg-${episodeKey}-${cutNumber}`,
              text: spec.dialogueKo,
              characterId: spec.speakerId,
              startOffsetSeconds: 0.4,
            }),
          ])
        : Object.freeze([]),
      ...(autoSfx.length > 0 ? { sfxCues: Object.freeze(autoSfx) } : {}),
    });
  });

  const episode: MotionEpisode = Object.freeze({
    id: `motion-channel-${episodeKey}`,
    titleKo: `[${draft.channelLabelKo}] ${chosenHeadline}`,
    titleEn: `[${draft.channelId}] ${draft.indexTag}`,
    characters,
    cuts: Object.freeze(cuts),
  });

  const srtCaptionsKo = serializeCaptionsSrt(buildCaptionTrack(episode), "ko");
  const totalDurationSeconds = cuts.reduce(
    (sum, cut) => sum + clampCutDuration(cut.direction.durationSeconds),
    0,
  );

  return Object.freeze({
    channelId: draft.channelId,
    channelLabelKo: draft.channelLabelKo,
    recommendedAspectRatio,
    episode,
    srtCaptionsKo,
    episodeJson: JSON.stringify(episode, null, 2),
    totalDurationSeconds,
    transitionBridgeCount,
    sfxCueCount,
    cutMetas: Object.freeze(cutMetas),
  });
}

/**
 * Mode B 채널 초안을 모션 웹툰 에디터(`MotionWebtoonEditor`) 수신 대기열에 즉시 예약한다.
 */
export function stagePendingMotionChannelSeed(
  draft: ExpandedChannelDraftV2,
  options: BuildMotionEpisodeFromChannelOptions = {},
): PendingMotionTimelineSeedPayload {
  const stagedAtIso = options.stagedAtIso ?? new Date().toISOString();
  const built = buildMotionEpisodeFromChannelDraft(draft, options);
  const cutCountOption: StoryboardCutCountOption = built.episode.cuts.length >= 4 ? 4 : 3;

  const payload: PendingMotionTimelineSeedPayload = Object.freeze({
    seedId: `motion-channel-seed-${draft.channelId}-${draft.indexTag}`,
    packetId: `channel-${draft.channelId}-${draft.indexTag}`,
    sourceTitleKo: built.episode.titleKo,
    lensIndexTag: draft.indexTag,
    lensAngleKo: `${draft.channelLabelKo} 모션 변환`,
    cutCountOption,
    episode: built.episode,
    srtCaptionsKo: built.srtCaptionsKo,
    totalDurationSeconds: built.totalDurationSeconds,
    transitionBridgeCount: built.transitionBridgeCount,
    sfxCueCount: built.sfxCueCount,
    cutMetas: built.cutMetas,
    stagedAtIso,
    recommendedAspectRatio: built.recommendedAspectRatio,
    sourceChannelId: draft.channelId,
    sourceChannelLabelKo: draft.channelLabelKo,
  });

  return writePendingMotionTimelineSeed(payload);
}

/**
 * 모션 웹툰 에디터에서 편집 중인 `MotionEpisode`와 출고 프리플라이트 QA 리포트를 분석해
 * `@generate-fresh-ideas` 5-Lens 리믹스·홍보 시드(`MotionToFreshIdeasHandoffPacket`)를 생성한다.
 */
export function buildMotionToFreshIdeasHandoff(
  episode: MotionEpisode,
  nowIso = new Date().toISOString(),
): MotionToFreshIdeasHandoffPacket {
  const report = auditEpisodePreflightQa(episode);
  const charNameById = new Map(episode.characters.map((ch) => [ch.id, ch.nameKo.trim() || "화자"]));

  let longBalloonCount = 0;
  const cutDigestLines = episode.cuts.map((cut, idx) => {
    const dur = clampCutDuration(cut.direction.durationSeconds);
    const spoken = cut.dialogues
      .map((dlg) => {
        const text = stripEmotionMarkup(dlg.text).trim();
        if (text.length > 45) longBalloonCount += 1;
        const speaker = charNameById.get(dlg.characterId) ?? "내레이션";
        return text ? `${speaker}: ${text}` : "";
      })
      .filter(Boolean)
      .join(" / ");
    return `[컷 ${idx + 1} · ${cut.direction.cameraMove} · ${dur}초] ${spoken || "(무대사 연출 컷)"}`;
  });

  const isOver60s =
    report.budgetStatus === "shorts-over-60s" || report.budgetStatus === "longform-over-90s";
  const hasQaIssues = report.issues.length > 0 || longBalloonCount > 0;

  const routing: {
    readonly lensId: CoreLensId;
    readonly lensIndex: number;
    readonly cutCount: StoryboardCutCountOption;
    readonly channelId: TargetChannelId;
    readonly prescriptionKo: string;
    readonly prescriptionEn: string;
  } = isOver60s
    ? {
        lensId: "practical-playbook",
        lensIndex: 3,
        cutCount: 3,
        channelId: "shorts-reels-60s",
        prescriptionKo: `모션 회차 수신(${episode.cuts.length}컷 · ${report.totalDurationSeconds.toFixed(1)}초): 60초 쇼츠 예산 초과 구간을 압축하는 04번 실전 플레이북·3컷 하이라이트 추출을 권장해요.`,
        prescriptionEn: `Motion episode (${episode.cuts.length} cuts · ${report.totalDurationSeconds.toFixed(1)}s): Trim >60s pacing via Lens 04 Playbook & 3-cut Shorts highlight.`,
      }
    : hasQaIssues
      ? {
          lensId: "data-evidence-angle",
          lensIndex: 2,
          cutCount: 3,
          channelId: "ig-carousel",
          prescriptionKo: `모션 회차 수신(${episode.cuts.length}컷 · 준비도 ${report.readinessScore}점 · 점검 ${report.issues.length + longBalloonCount}건): 대사 호흡·덕킹 병목을 보완하는 03번 데이터 검증 리믹스를 권장해요.`,
          prescriptionEn: `Motion episode (${episode.cuts.length} cuts · Readiness ${report.readinessScore}/100 · ${report.issues.length + longBalloonCount} issue(s)): Refine dialogue & ducking via Lens 03 Data & Evidence.`,
        }
      : {
          lensId: "contrarian-take",
          lensIndex: 0,
          cutCount: 4,
          channelId: "shorts-reels-60s",
          prescriptionKo: `모션 회차 출고 준비 완료(${episode.cuts.length}컷 · ${report.totalDurationSeconds.toFixed(1)}초 · 100점): 01번 통념 뒤집기·12채널 런칭 홍보 초안 확장을 권장해요.`,
          prescriptionEn: `Motion episode ready (${episode.cuts.length} cuts · ${report.totalDurationSeconds.toFixed(1)}s · 100/100): Spin launch promo angles with Lens 01 Contrarian Take.`,
        };

  const issueNotesKo = [
    ...report.issues.slice(0, 3).map((iss) => iss.messageKo),
    ...(longBalloonCount > 0
      ? [`45자를 넘는 장문 대사 ${longBalloonCount}건은 모바일 1호흡 말풍선 분할이 필요하다.`]
      : []),
  ];

  const reviewFeedback: FreshIdeasReviewFeedbackSignal | null =
    isOver60s || hasQaIssues
      ? Object.freeze({
          feedbackId: `motion-qa-${episode.id}-${report.readinessScore}`,
          openFindingCount: Math.max(1, report.issues.length + longBalloonCount + (isOver60s ? 1 : 0)),
          criticalCount: report.issues.filter((i) => !i.autoFixable).length + (isOver60s ? 1 : 0),
          dominantPerspectiveLabelKo: isOver60s ? "숏폼 스크롤 호흡 검수" : "오디오 덕킹·대사 가독성 검수",
          recommendedBlindSpotAxis: isOver60s ? "local-market-asymmetry" : "maintenance-debt",
          recommendedCoreLensId: routing.lensId,
          recommendedExtendedLensId: isOver60s ? "scale-10x-01x" : "failure-autopsy",
          summaryBadgeKo: `모션 QA ${report.readinessScore}점 · 보완 ${Math.max(1, report.issues.length + longBalloonCount + (isOver60s ? 1 : 0))}건`,
          findingDigestLinesKo: Object.freeze(
            issueNotesKo.length > 0
              ? issueNotesKo
              : [`총 재생 시간 ${report.totalDurationSeconds.toFixed(1)}초로 60초 숏폼 상한을 초과해 핵심 3컷 요약본 분리가 필요해요.`],
          ),
        })
      : null;

  const titleClean = episode.titleKo.trim() || "모션 웹툰 회차";
  const tailContrastKo =
    issueNotesKo.length > 0
      ? `하지만 출고 점검에서 ${issueNotesKo.join(" ")}`
      : "하지만 단발 업로드만으로는 초기 유입이 제한되므로 숏폼·캐러셀·스레드 멀티채널 훅 변주가 필요하다.";

  return Object.freeze({
    handoffId: `motion-handoff-${episode.id}-${episode.cuts.length}c-${Math.round(report.totalDurationSeconds)}s`,
    episodeId: episode.id,
    episodeTitleKo: titleClean,
    cutCount: episode.cuts.length,
    characterCount: episode.characters.length,
    totalDurationSeconds: report.totalDurationSeconds,
    readinessScore: report.readinessScore,
    openIssueCount: report.issues.length + longBalloonCount,
    budgetStatus: report.budgetStatus,
    recommendedCoreLensId: routing.lensId,
    recommendedLensIndex: routing.lensIndex,
    recommendedCutCount: routing.cutCount,
    recommendedChannelId: routing.channelId,
    prescriptionKo: routing.prescriptionKo,
    prescriptionEn: routing.prescriptionEn,
    sourceTitleKo: `[모션 웹툰 리믹스] ${titleClean}`,
    sourceContentKo: [
      `모션 회차 실측: 총 ${episode.cuts.length}컷, 재생 길이 ${report.totalDurationSeconds.toFixed(1)}초, 등장 화자 ${episode.characters.length}명, 출고 준비도 ${report.readinessScore}점.`,
      ...cutDigestLines,
      tailContrastKo,
    ].join("\n"),
    reviewFeedback,
    createdAtIso: nowIso,
  });
}

/**
 * 라이브 `MotionEpisode`를 `@generate-fresh-ideas` 인바운드 브리지에 발행한다.
 */
export function stageMotionEpisodeToFreshIdeas(
  episode: MotionEpisode,
  nowIso = new Date().toISOString(),
): MotionToFreshIdeasHandoffPacket {
  const packet = buildMotionToFreshIdeasHandoff(episode, nowIso);
  publishMotionHandoffToFreshIdeas(packet);
  return packet;
}
