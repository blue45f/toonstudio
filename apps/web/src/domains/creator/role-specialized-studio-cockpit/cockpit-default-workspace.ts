/**
 * 5대 직군 특화 스튜디오 콕핏 기본 작업 공간 시드 및 순수 OKLCH 의미 팔레트 토큰.
 *
 * - 원시 색표기(#hex/rgb/hsl) 및 바이올렛(265°~325°) 0% 준수
 * - 결정론적 서버 권위 시각 상수 사용(렌더 중 Date.now 비호출)
 */

import type {
  CompileProductionCreditsInput,
  MultiTitlePdDashboardInput,
} from "./pd-review-watermark-and-credits";
import { formatOklchColor, type OklchColor } from "./role-cockpit-types";
import type {
  AssistantStyleAssistInput,
  ForeshadowCausalityInput,
  LetteringAndBg3dHandoffInput,
  ScriptToBalloonSyncInput,
} from "./writer-and-assistant-workflows";

/** 2026-12-01T09:00:00.000Z 고정 기준 시각(렌더 결정론 보장). */
export const DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS = 1_796_115_600_000;

/** 데모·자체검증용 로컬 서명 키(실운영 비밀값 아님). */
export const DEMO_WATERMARK_SIGNING_SECRET = "toonstudio-demo-watermark-hmac-key-v1";

export const COCKPIT_OKLCH_TOKENS = Object.freeze({
  canvasBg: formatOklchColor({ l: 0.985, c: 0.006, h: 92 }),
  panelBg: formatOklchColor({ l: 0.962, c: 0.01, h: 90 }),
  cardBg: formatOklchColor({ l: 0.996, c: 0.003, h: 92 }),
  borderSoft: formatOklchColor({ l: 0.87, c: 0.014, h: 152 }),
  borderStrong: formatOklchColor({ l: 0.76, c: 0.022, h: 155 }),
  inkPrimary: formatOklchColor({ l: 0.24, c: 0.02, h: 155 }),
  inkMuted: formatOklchColor({ l: 0.48, c: 0.018, h: 155 }),
  forestPrimary: formatOklchColor({ l: 0.36, c: 0.078, h: 158 }),
  forestSoft: formatOklchColor({ l: 0.945, c: 0.022, h: 156 }),
  goodInk: formatOklchColor({ l: 0.42, c: 0.11, h: 152 }),
  goodSoft: formatOklchColor({ l: 0.95, c: 0.026, h: 152 }),
  warnInk: formatOklchColor({ l: 0.52, c: 0.13, h: 62 }),
  warnSoft: formatOklchColor({ l: 0.96, c: 0.032, h: 72 }),
  dangerInk: formatOklchColor({ l: 0.48, c: 0.16, h: 26 }),
  dangerSoft: formatOklchColor({ l: 0.955, c: 0.03, h: 26 }),
  tealLine: formatOklchColor({ l: 0.48, c: 0.095, h: 205 }),
  amberLine: formatOklchColor({ l: 0.56, c: 0.135, h: 48 }),
  gridLine: formatOklchColor({ l: 0.86, c: 0.01, h: 92 }),
});

export interface DefaultCockpitWorkspaceSeed {
  readonly scriptSync: ScriptToBalloonSyncInput;
  readonly foreshadow: ForeshadowCausalityInput;
  readonly assistantStyle: AssistantStyleAssistInput;
  readonly handoff: LetteringAndBg3dHandoffInput;
  readonly pdDashboard: MultiTitlePdDashboardInput;
  readonly productionCredits: CompileProductionCreditsInput;
}

const SKIN_ANCHOR: OklchColor = { l: 0.88, c: 0.042, h: 58 };
const HAIR_ANCHOR: OklchColor = { l: 0.3, c: 0.036, h: 215 };
const ACCENT_ANCHOR: OklchColor = { l: 0.46, c: 0.115, h: 158 };

/** 5대 직군 콕핏의 즉시 체험·검증용 한국 웹툰 스튜디오 기본 시드를 생성한다. */
export function createDefaultRoleCockpitWorkspace(
  authoritativeNowMs: number = DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS,
): DefaultCockpitWorkspaceSeed {
  return {
    scriptSync: {
      episodeId: "ep-014-seoul-archive",
      actorId: "writer-jiyoon",
      actorRole: "script-writer",
      viewportWidthPx: 800,
      scrollViewportHeightPx: 1440,
      cuts: [
        {
          cutId: "cut-01",
          sequenceIndex: 1,
          panelHeightPx: 640,
          gutterAfterPx: 140,
          beatMood: "reveal",
          balloons: [
            {
              balloonId: "bal-01",
              speaker: "서연",
              text: "열쇠는 처음부터 지하 수장고 시계 뒤에 숨겨져 있었어.",
              locale: "ko",
              boxWidthPx: 220,
              boxHeightPx: 132,
              fontSizePx: 17,
              lineHeightRatio: 1.4,
              paddingPx: 14,
            },
          ],
        },
        {
          cutId: "cut-02",
          sequenceIndex: 2,
          panelHeightPx: 540,
          gutterAfterPx: 110,
          beatMood: "action",
          balloons: [
            {
              balloonId: "bal-02",
              speaker: "도현",
              text: "지금 문을 열면 경보가 바로 울려! 10초 안에 빠져나가야 해.",
              locale: "ko",
              boxWidthPx: 210,
              boxHeightPx: 120,
              fontSizePx: 17,
              lineHeightRatio: 1.4,
              paddingPx: 14,
            },
          ],
        },
        {
          cutId: "cut-03",
          sequenceIndex: 3,
          panelHeightPx: 720,
          gutterAfterPx: 300,
          beatMood: "silence",
          balloons: [
            {
              balloonId: "bal-03",
              speaker: "서연",
              text: "괜찮아. 이미 알고 있었으니까.",
              locale: "ko",
              boxWidthPx: 220,
              boxHeightPx: 108,
              fontSizePx: 17,
              lineHeightRatio: 1.4,
              paddingPx: 14,
            },
          ],
        },
      ],
    },
    foreshadow: {
      seriesId: "series-clockwork-seoul",
      currentEpisodeNumber: 14,
      staleEpisodeThreshold: 10,
      nodes: [
        {
          id: "fs-clock-key",
          title: "멈춘 회중시계 각인",
          episodeNumber: 2,
          cutIndex: 14,
          kind: "plant",
          summary: "아버지가 남긴 회중시계 뒷면의 숫자 0419.",
        },
        {
          id: "fs-clock-clue",
          title: "수장고 도면 번호 발견",
          episodeNumber: 7,
          cutIndex: 22,
          kind: "clue",
          targetPlantId: "fs-clock-key",
          summary: "도면 구역 번호가 시계 각인과 일치함.",
        },
        {
          id: "fs-clock-payoff",
          title: "수장고 금고 해제",
          episodeNumber: 14,
          cutIndex: 8,
          kind: "payoff",
          targetPlantId: "fs-clock-key",
          summary: "회중시계 각인 번호로 지하 금고 개방.",
        },
        {
          id: "fs-red-umbrella",
          title: "빗속 붉은 우산 목격자",
          episodeNumber: 3,
          cutIndex: 41,
          kind: "plant",
          summary: "사고 현장을 지켜보던 정체불명의 인물.",
        },
      ],
    },
    assistantStyle: {
      assistantActorId: "assist-minsu",
      actorRole: "assistant-colorist",
      assignedPanelIds: ["cut-01", "cut-02", "cut-03"],
      mainArtistAnchor: {
        paletteName: "청록-웜아이보리 2단 셀",
        skinBase: SKIN_ANCHOR,
        hairBase: HAIR_ANCHOR,
        accentBase: ACCENT_ANCHOR,
        celShadowStops: 2,
        shadowLuminanceDropRatio: 0.18,
        shadowChromaShift: 0.015,
        lineWidthPx: 2.4,
        maxAllowedDeltaE: 0.045,
        maxAllowedLineWidthDriftPx: 0.35,
      },
      submissions: [
        {
          panelId: "cut-01",
          roleSlot: "skin",
          appliedBaseColor: { l: 0.875, c: 0.045, h: 59 },
          appliedShadowColor: { l: 0.695, c: 0.058, h: 58 },
          observedCelStops: 2,
          observedLineWidthPx: 2.4,
        },
        {
          panelId: "cut-02",
          roleSlot: "accent",
          appliedBaseColor: { l: 0.56, c: 0.145, h: 144 },
          appliedShadowColor: { l: 0.49, c: 0.13, h: 144 },
          observedCelStops: 3,
          observedLineWidthPx: 3.2,
        },
        {
          panelId: "cut-03",
          roleSlot: "hair",
          appliedBaseColor: { l: 0.31, c: 0.038, h: 214 },
          appliedShadowColor: { l: 0.13, c: 0.048, h: 214 },
          observedCelStops: 2,
          observedLineWidthPx: 2.5,
        },
      ],
    },
    handoff: {
      actorId: "pd-soojin",
      actorRole: "studio-pd",
      letteringChecks: [
        {
          cutId: "cut-01",
          balloonId: "bal-01",
          sourceKoreanText: "열쇠는 처음부터 지하 수장고 시계 뒤에 숨겨져 있었어.",
          boxWidthPx: 220,
          boxHeightPx: 112,
          fontSizePx: 17,
          lineHeightRatio: 1.4,
          paddingPx: 14,
          targetLocales: ["en", "de", "th"],
        },
        {
          cutId: "cut-02",
          balloonId: "bal-02",
          sourceKoreanText: "10초 안에 빠져나가야 해!",
          boxWidthPx: 200,
          boxHeightPx: 118,
          fontSizePx: 17,
          lineHeightRatio: 1.4,
          paddingPx: 14,
          targetLocales: ["en", "de", "th"],
        },
      ],
      bg3dSceneAnchor: {
        sceneId: "scene-vault-corridor-night",
        referenceFovDeg: 38,
        referenceHorizonRatio: 0.46,
        referenceLightAzimuthDeg: 355,
        maxFovDriftDeg: 6,
        maxHorizonDriftRatio: 0.08,
        maxLightAzimuthDriftDeg: 18,
      },
      bg3dCutShots: [
        {
          cutId: "cut-01",
          shotLabel: "복도 전경 롱샷",
          cameraFovDeg: 39,
          horizonRatio: 0.45,
          lightAzimuthDeg: 4,
          focalPlaneMeters: 6.4,
        },
        {
          cutId: "cut-02",
          shotLabel: "금고 문 클로즈업",
          cameraFovDeg: 52,
          horizonRatio: 0.61,
          lightAzimuthDeg: 42,
          focalPlaneMeters: 2.1,
        },
      ],
    },
    pdDashboard: {
      actorId: "pd-soojin",
      actorRole: "studio-pd",
      authoritativeNowMs,
      titles: [
        {
          titleId: "title-clockwork",
          titleName: "시계태엽 수장고",
          episodeNumber: 14,
          targetPlatform: "naver",
          deadlineMs: authoritativeNowMs + 18 * 3_600_000,
          totalPanels: 68,
          completedPanels: 48,
          idealRemainingPanelsByDay: [68, 54, 40, 26, 12, 4],
          actualRemainingPanelsByDay: [68, 58, 49, 38, 28, 20],
          canvasWidthPx: 800,
          panelCount: 68,
          colorSpace: "sRGB",
          unresolvedLoreConflicts: ["3화 붉은 우산 인물 연령대 재확인 필요"],
          assignments: [
            {
              memberId: "assist-minsu",
              memberName: "김민수(채색)",
              roleId: "assistant-colorist",
              assignedPanels: 32,
              completedPanels: 16,
              estimatedHoursRemaining: 14,
            },
            {
              memberId: "bg3d-haneul",
              memberName: "박하늘(배경3D)",
              roleId: "bg3d-artist",
              assignedPanels: 18,
              completedPanels: 14,
              estimatedHoursRemaining: 4,
            },
          ],
        },
        {
          titleId: "title-harbor",
          titleName: "안개 항구 연대기",
          episodeNumber: 9,
          targetPlatform: "kakao",
          deadlineMs: authoritativeNowMs + 64 * 3_600_000,
          totalPanels: 60,
          completedPanels: 49,
          idealRemainingPanelsByDay: [60, 48, 36, 24, 15, 10],
          actualRemainingPanelsByDay: [60, 47, 35, 25, 16, 11],
          canvasWidthPx: 1280,
          panelCount: 60,
          colorSpace: "sRGB",
          unresolvedLoreConflicts: [],
          assignments: [
            {
              memberId: "assist-yuna",
              memberName: "최유나(채색)",
              roleId: "assistant-colorist",
              assignedPanels: 24,
              completedPanels: 20,
              estimatedHoursRemaining: 4,
            },
          ],
        },
      ],
      collaboratorPool: [
        {
          memberId: "assist-minsu",
          memberName: "김민수(채색)",
          roleId: "assistant-colorist",
          maxCapacityHours: 36,
          currentAssignedHours: 44,
          availableForReassignment: false,
        },
        {
          memberId: "assist-yuna",
          memberName: "최유나(채색)",
          roleId: "assistant-colorist",
          maxCapacityHours: 36,
          currentAssignedHours: 16,
          availableForReassignment: true,
        },
        {
          memberId: "bg3d-haneul",
          memberName: "박하늘(배경3D)",
          roleId: "bg3d-artist",
          maxCapacityHours: 32,
          currentAssignedHours: 22,
          availableForReassignment: true,
        },
      ],
    },
    productionCredits: {
      actorId: "pd-soojin",
      actorRole: "studio-pd",
      titleId: "title-clockwork",
      titleName: "시계태엽 수장고",
      episodeNumber: 14,
      totalPayoutPoolKrw: 4_500_000,
      authoritativeCompiledAtMs: authoritativeNowMs,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      requirePdApproval: true,
      walEntries: [
        {
          entryId: "wal-01",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "writer-jiyoon",
          memberName: "이지윤",
          creditRole: "planning",
          activeMinutes: 140,
          panelWeightScore: 10,
          approvedByPd: true,
        },
        {
          entryId: "wal-02",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "writer-jiyoon",
          memberName: "이지윤",
          creditRole: "writing",
          activeMinutes: 320,
          panelWeightScore: 22,
          approvedByPd: true,
        },
        {
          entryId: "wal-03",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "main-seojun",
          memberName: "정서준",
          creditRole: "line-art",
          activeMinutes: 640,
          panelWeightScore: 48,
          approvedByPd: true,
        },
        {
          entryId: "wal-04",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "assist-minsu",
          memberName: "김민수",
          creditRole: "coloring",
          activeMinutes: 460,
          panelWeightScore: 34,
          approvedByPd: true,
        },
        {
          entryId: "wal-05",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "bg3d-haneul",
          memberName: "박하늘",
          creditRole: "background",
          activeMinutes: 260,
          panelWeightScore: 20,
          approvedByPd: true,
        },
        {
          entryId: "wal-06",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "letter-seohyun",
          memberName: "윤서현",
          creditRole: "lettering",
          activeMinutes: 150,
          panelWeightScore: 14,
          approvedByPd: true,
        },
        {
          entryId: "wal-07",
          titleId: "title-clockwork",
          episodeNumber: 14,
          memberId: "pd-soojin",
          memberName: "강수진",
          creditRole: "pd",
          activeMinutes: 180,
          panelWeightScore: 12,
          approvedByPd: true,
        },
      ],
    },
  };
}
