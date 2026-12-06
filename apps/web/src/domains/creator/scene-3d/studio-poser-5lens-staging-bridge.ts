/**
 * 3D Poser 5-Lens Staging Bridge (`studio-poser-5lens-staging-bridge.ts`).
 *
 * Maps each cut of an inbound `FreshIdeasThreeCutStoryboardPacket` into live `StudioPoserPage`
 * controls (`cameraLensMm` 18/35/85, `cameraLensId`, `cameraFovDeg`, `solverId`, mannequin
 * `posePresetId`, and `headCountRatio` / `bodyPatch`) and bridges inbound packets from
 * `loadFreshIdeasBridgeEnvelope()` + session handoff storage.
 */
import type { AnyLensId, CoreLensId } from "../fresh-ideas/fresh-ideas-contracts";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "../fresh-ideas/fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "../fresh-ideas/fresh-ideas-lenses-engine";
import {
  FRESH_IDEAS_BRIDGE_EVENT,
  loadFreshIdeasBridgeEnvelope,
} from "../fresh-ideas/fresh-ideas-spark-pace-bridge";
import type { StoryboardCameraShotCode } from "../fresh-ideas/fresh-ideas-storyboard-blueprints";
import {
  buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket,
  type StoryboardSeedCutV3,
} from "../fresh-ideas/fresh-ideas-storyboard-seed-packet";
import type { StudioAsset3dMannequinPosePresetId } from "./studio-asset3d-character-lab-diorama-catalog";
import type { StudioMannequinBodyParams } from "./studio-mannequin-model";

export const POSER_STORYBOARD_PACKET_STORAGE_KEY =
  "toonstudio:fresh-ideas:storyboard-packet-for-poser";

export type PoserCameraLensId =
  | "manga-18mm-foreshorten"
  | "standard-35mm-dialogue"
  | "tele-85mm-portrait";

export type PoserCameraLensMm = 18 | 35 | 85;

export type PoserJointSolverId =
  | "com-gravity-balance"
  | "clavicle-auto-twist"
  | "hand-grip-preset";

export interface PoserStoryboardCutStagingPlan {
  readonly cutIndex: number;
  readonly cutNumber: 1 | 2 | 3 | 4;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly lensId: AnyLensId;
  readonly cameraLensId: PoserCameraLensId;
  readonly cameraLensMm: PoserCameraLensMm;
  readonly cameraFovDeg: number;
  readonly solverId: PoserJointSolverId;
  readonly posePresetId: StudioAsset3dMannequinPosePresetId;
  readonly headCountRatio: number;
  readonly heightCm: number;
  readonly bodyPatch: Partial<StudioMannequinBodyParams>;
  readonly summaryKo: string;
  readonly summaryEn: string;
}

const LENS_PRESETS: Readonly<
  Record<
    PoserCameraLensMm,
    {
      readonly id: PoserCameraLensId;
      readonly fovDeg: number;
      readonly labelKo: string;
      readonly labelEn: string;
    }
  >
> = Object.freeze({
  18: {
    id: "manga-18mm-foreshorten",
    fovDeg: 64,
    labelKo: "18mm 과장 투시",
    labelEn: "18mm foreshortening",
  },
  35: {
    id: "standard-35mm-dialogue",
    fovDeg: 42,
    labelKo: "35mm 표준 대화",
    labelEn: "35mm dialogue",
  },
  85: {
    id: "tele-85mm-portrait",
    fovDeg: 22,
    labelKo: "85mm 인물 압축",
    labelEn: "85mm portrait",
  },
});

const SOLVER_LABELS: Readonly<
  Record<PoserJointSolverId, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  "com-gravity-balance": { ko: "무게중심 균형", en: "Center-of-mass balance" },
  "clavicle-auto-twist": { ko: "쇄골 연동 회전", en: "Clavicle auto-twist" },
  "hand-grip-preset": { ko: "손가락 파지", en: "Hand grip" },
});

const POSE_LABELS: Readonly<
  Record<StudioAsset3dMannequinPosePresetId, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  standing: { ko: "기본 스탠딩", en: "Standing" },
  walking: { ko: "전진 보행", en: "Walking" },
  running: { ko: "질주 도약", en: "Running" },
  sitting: { ko: "착석 작업", en: "Sitting" },
  action: { ko: "액션 타격", en: "Action strike" },
  contrapposto: { ko: "콘트라포스토 대화", en: "Contrapposto" },
  dramatic: { ko: "감정 클라이맥스", en: "Dramatic emotion" },
  "webtoon-lookback": { ko: "어깨 너머 뒤돌아보기", en: "Over-shoulder lookback" },
});

let memoryStoryboardPacket: FreshIdeasThreeCutStoryboardPacket | null = null;

function resolveCameraLensMmForCut(
  shotCode: StoryboardCameraShotCode | string,
): PoserCameraLensMm {
  switch (shotCode) {
    case "WIDE":
    case "EWS":
    case "WS":
    case "LOW":
      return 18;
    case "CU":
    case "ECU":
      return 85;
    case "MS":
    case "MCU":
    case "OTS":
    case "HIGH":
    default:
      return 35;
  }
}

function resolveSolverForCut(
  cut: StoryboardSeedCutV3,
  lensId: AnyLensId,
): PoserJointSolverId {
  const shot = cut.cameraShotCode as string;
  const cues = `${cut.actionDirectionKo} ${cut.compositionKo} ${cut.beatRoleKo}`;

  if (shot === "LOW" || shot === "EWS" || shot === "WS" || shot === "WIDE") {
    return "com-gravity-balance";
  }
  if (
    /(?:손|펜|보드|무기|검|소품|작업대|도구|기록)/u.test(cues) ||
    lensId === "practical-playbook" ||
    lensId === "data-evidence-angle"
  ) {
    return "hand-grip-preset";
  }
  if (
    shot === "CU" ||
    shot === "ECU" ||
    shot === "OTS" ||
    lensId === "personal-story-hook" ||
    lensId === "contrarian-take" ||
    lensId === "what-they-missed"
  ) {
    return "clavicle-auto-twist";
  }
  return "com-gravity-balance";
}

function resolvePoseAndProportionsForCut(
  cut: StoryboardSeedCutV3,
  lensId: AnyLensId,
  cutIndex: number,
): {
  readonly posePresetId: StudioAsset3dMannequinPosePresetId;
  readonly headCountRatio: number;
  readonly heightCm: number;
} {
  const shot = cut.cameraShotCode as string;
  const cues = `${cut.actionDirectionKo} ${cut.compositionKo} ${cut.beatRoleKo}`;

  if (shot === "LOW") {
    return { posePresetId: "action", headCountRatio: 7.8, heightCm: 178 };
  }
  if (shot === "ECU" || shot === "CU") {
    if (lensId === "what-they-missed" || /(?:뒤돌|돌아|시선)/u.test(cues)) {
      return { posePresetId: "webtoon-lookback", headCountRatio: 7.6, heightCm: 173 };
    }
    return { posePresetId: "dramatic", headCountRatio: 7.7, heightCm: 174 };
  }
  if (shot === "OTS") {
    return { posePresetId: "webtoon-lookback", headCountRatio: 7.6, heightCm: 173 };
  }
  if (shot === "HIGH") {
    if (/(?:책상|작업대|의자|앉)/u.test(cues)) {
      return { posePresetId: "sitting", headCountRatio: 7.4, heightCm: 170 };
    }
    return { posePresetId: "standing", headCountRatio: 7.5, heightCm: 172 };
  }
  if (shot === "EWS" || shot === "WS" || shot === "WIDE") {
    if (/(?:질주|달리|돌진)/u.test(cues)) {
      return { posePresetId: "running", headCountRatio: 7.8, heightCm: 177 };
    }
    if (/(?:발|걸음|이동|진입|출발)/u.test(cues) || lensId === "practical-playbook") {
      return { posePresetId: "walking", headCountRatio: 7.5, heightCm: 174 };
    }
    return { posePresetId: "standing", headCountRatio: 7.5, heightCm: 173 };
  }
  if (shot === "MCU" && lensId === "personal-story-hook" && cutIndex === 0) {
    return { posePresetId: "sitting", headCountRatio: 7.4, heightCm: 171 };
  }
  return { posePresetId: "contrapposto", headCountRatio: 7.5, heightCm: 172 };
}

/**
 * 5-Lens 콘티 패킷의 특정 컷을 실시간 3D 포저 카메라(18/35/85mm), 관절 보정 솔버,
 * 마네킹 포즈 프리셋·등신 비율 패치로 결정론적 매핑한다.
 */
export function mapStoryboardCutToPoserStaging(
  packet: FreshIdeasThreeCutStoryboardPacket,
  cutIndex: number,
): PoserStoryboardCutStagingPlan | null {
  if (!packet || !Array.isArray(packet.cuts) || packet.cuts.length === 0) {
    return null;
  }
  const safeIndex = Math.min(
    packet.cuts.length - 1,
    Math.max(0, Math.trunc(Number.isFinite(cutIndex) ? cutIndex : 0)),
  );
  const cut = packet.cuts[safeIndex];
  if (!cut) return null;

  const cameraLensMm = resolveCameraLensMmForCut(cut.cameraShotCode);
  const lensPreset = LENS_PRESETS[cameraLensMm];
  const solverId = resolveSolverForCut(cut, packet.lensId);
  const { posePresetId, headCountRatio, heightCm } = resolvePoseAndProportionsForCut(
    cut,
    packet.lensId,
    safeIndex,
  );

  const bodyPatch: Partial<StudioMannequinBodyParams> = Object.freeze({
    heightCm,
    headCount: headCountRatio,
  });

  const solverLabel = SOLVER_LABELS[solverId];
  const poseLabel = POSE_LABELS[posePresetId];

  return Object.freeze({
    cutIndex: safeIndex,
    cutNumber: cut.cutNumber,
    beatRoleKo: cut.beatRoleKo,
    cameraShotCode: cut.cameraShotCode,
    lensId: packet.lensId,
    cameraLensId: lensPreset.id,
    cameraLensMm,
    cameraFovDeg: lensPreset.fovDeg,
    solverId,
    posePresetId,
    headCountRatio,
    heightCm,
    bodyPatch,
    summaryKo: `${cut.cutNumber}컷(${cut.cameraShotCode}) · ${lensPreset.labelKo} · ${solverLabel.ko} · ${poseLabel.ko} (${headCountRatio.toFixed(1)}등신)`,
    summaryEn: `Cut ${cut.cutNumber} (${cut.cameraShotCode}) · ${lensPreset.labelEn} · ${solverLabel.en} · ${poseLabel.en} (${headCountRatio.toFixed(1)} heads)`,
  });
}

export function isFreshIdeasThreeCutStoryboardPacket(
  candidate: unknown,
): candidate is FreshIdeasThreeCutStoryboardPacket {
  if (typeof candidate !== "object" || candidate === null) return false;
  const obj = candidate as Record<string, unknown>;
  return (
    obj.schemaVersion === 3 &&
    typeof obj.packetId === "string" &&
    typeof obj.sourceTitleKo === "string" &&
    typeof obj.lensId === "string" &&
    Array.isArray(obj.cuts) &&
    obj.cuts.length > 0
  );
}

function resolveCoreLensIdFromIndexTag(tag: string): CoreLensId {
  if (tag.includes("02")) return "personal-story-hook";
  if (tag.includes("03")) return "data-evidence-angle";
  if (tag.includes("04")) return "practical-playbook";
  if (tag.includes("05")) return "what-they-missed";
  return "contrarian-take";
}

function dispatchPoserBridgeSyncEvent(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent(FRESH_IDEAS_BRIDGE_EVENT));
  } catch {
    // CustomEvent 미지원 환경 무시
  }
}

/**
 * 생성된 5-Lens 3·4컷 스토리보드 패킷을 포저 브리지 세션 저장소에 기록하고
 * `subscribeFreshIdeasBridgeSync` 구독자에게 즉시 알린다.
 */
export function publishStoryboardPacketForPoser(
  packet: FreshIdeasThreeCutStoryboardPacket,
): void {
  memoryStoryboardPacket = packet;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        POSER_STORYBOARD_PACKET_STORAGE_KEY,
        JSON.stringify(packet),
      );
    } catch {
      // 저장소 용량 초과 및 읽기 전용 환경 안전 무시
    }
  }
  dispatchPoserBridgeSyncEvent();
}

export function resetPoserStoryboardPacketBridge(): void {
  memoryStoryboardPacket = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(POSER_STORYBOARD_PACKET_STORAGE_KEY);
    } catch {
      // 무시
    }
  }
}

function readStoredPoserStoryboardPacket(): FreshIdeasThreeCutStoryboardPacket | null {
  if (typeof window === "undefined") return memoryStoryboardPacket;
  try {
    const raw = window.sessionStorage.getItem(POSER_STORYBOARD_PACKET_STORAGE_KEY);
    if (!raw) return memoryStoryboardPacket;
    const parsed: unknown = JSON.parse(raw);
    if (isFreshIdeasThreeCutStoryboardPacket(parsed)) {
      memoryStoryboardPacket = parsed;
      return parsed;
    }
  } catch {
    return memoryStoryboardPacket;
  }
  return memoryStoryboardPacket;
}

/**
 * `loadFreshIdeasBridgeEnvelope()`에서 인바운드 5-Lens 콘티 패킷을 읽는다.
 * - 봉투에 전체 `FreshIdeasThreeCutStoryboardPacket`이 직결되어 있으면 그대로 사용한다.
 * - 전용 포저 패킷 저장소에 생성된 전체 패킷이 있으면 우선 사용한다.
 * - 봉투의 `storyboardToPace` / `sparkHandoff` / `paceHandoff`만 도착한 경우에도
 *   결정론적 5-Lens 패킷 생성기로 실제 3·4컷 패킷을 재구성해 즉시 연동한다.
 */
export function loadInboundStoryboardPacketForPoser(): FreshIdeasThreeCutStoryboardPacket | null {
  const envelope = loadFreshIdeasBridgeEnvelope() as unknown as Record<string, unknown>;
  const attachedDirect =
    envelope.storyboardPacket ?? envelope.latestStoryboardPacket ?? null;
  if (isFreshIdeasThreeCutStoryboardPacket(attachedDirect)) {
    return attachedDirect;
  }

  const storedPacket = readStoredPoserStoryboardPacket();
  if (storedPacket) {
    return storedPacket;
  }

  const typedEnvelope = loadFreshIdeasBridgeEnvelope();
  if (typedEnvelope.storyboardToPace) {
    const sync = typedEnvelope.storyboardToPace;
    const preferredLensId = resolveCoreLensIdFromIndexTag(sync.lensIndexTag);
    const bundle = ingestFreshIdeasSources([
      {
        id: sync.packetId,
        title: sync.sourceTitle,
        kind: "article",
        content: `${sync.sourceTitle} — ${sync.lensLabelKo} (${sync.cutCount}컷 콘티 연출 연동)`,
      },
    ]);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
      preferredLensId,
    });
    const lens =
      lenses.find((item) => item.id === preferredLensId) ?? lenses[0]!;
    return buildThreeCutStoryboardSeedPacket({
      lens,
      sourceTitle: sync.sourceTitle,
      cutCountOption: sync.cutCount,
    });
  }

  const handoff = typedEnvelope.sparkHandoff ?? typedEnvelope.paceHandoff;
  if (handoff) {
    const bundle = ingestFreshIdeasSources([
      {
        id: handoff.handoffId,
        title: handoff.sourceTitleKo,
        kind: "article",
        content: handoff.sourceContentKo,
      },
    ]);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
      preferredLensId: handoff.recommendedCoreLensId,
    });
    const lens =
      lenses.find((item) => item.id === handoff.recommendedCoreLensId) ??
      lenses[0]!;
    return buildThreeCutStoryboardSeedPacket({
      lens,
      sourceTitle: handoff.sourceTitleKo,
      cutCountOption: handoff.recommendedCutCount,
    });
  }

  return null;
}
