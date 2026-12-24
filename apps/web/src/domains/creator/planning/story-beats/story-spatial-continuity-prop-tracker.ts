/**
 * 스크립트 슈퍼바이저(Script Supervisor) 물리 공간·소품·시간대 연속성 상태 기계:
 * 1) 설정샷 없는 인물 급작 공간 순간이동(Abrupt Portal Teleport) 검출
 * 2) 동일 연속 일자 내 시간대 역행(밤/노을 -> 한낮 역전) 검출
 * 3) 파손·유실된 소품의 미회수 재등장(Broken Prop Resurrection) 검출
 * 4) 대사 원문 100% 보존 자동 공간 브리지·조명·소품 상태 보정 및 연속성 점검표(`.tsv`).
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { PlotrCutCard, PlotrDocumentState, PlotrLightingMoodId } from "./story-beat-types";

export type SpatialPropViolationKind =
  | "abrupt-location-teleport"
  | "time-of-day-regression"
  | "broken-prop-resurrection";

export interface SpatialPropContinuityFinding {
  readonly kind: SpatialPropViolationKind;
  readonly cutId: string;
  readonly cutNumber: number;
  readonly entityName: string;
  readonly messageKo: string;
}

export interface CutSupervisorStateRow {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly locationName: string;
  readonly diurnalPhaseIndex: number;
  readonly diurnalPhaseLabelKo: string;
  readonly activePropStatesKo: string;
  readonly transitionClean: boolean;
}

export interface SpatialPropContinuityReport {
  readonly supervisorScore: number;
  readonly teleportCount: number;
  readonly timeRegressionCount: number;
  readonly brokenPropLeakCount: number;
  readonly findings: readonly SpatialPropContinuityFinding[];
  readonly rows: readonly CutSupervisorStateRow[];
  readonly isSupervisorClean: boolean;
  readonly summaryKo: string;
}

const DIURNAL_LABELS = ["새벽·아침", "한낮", "석양·저녁", "심야"] as const;
const NEXT_DAY_BRIDGE_RE = /(?:다음\s*날|이튿날|아침이\s*밝|새벽이\s*오|며칠\s*뒤|시간이\s*흘러)/u;
const PORTAL_TRANSITION_CUE_RE =
  /(?:문을?\s*열|걸어\s*나|들어오|이동해|도착|계단을|복도를\s*지나|전경|외경|도입)/u;
const PROP_BREAK_RE = /(?:산산조각|부서진|깨진|부러진|불타\s*버린|산산이\s*깨)/u;
const PROP_RECOVER_RE = /(?:수리한|되찾은|예비|새로\s*꺼낸|복원한)/u;

function inferDiurnalPhase(cut: PlotrCutCard): number {
  const env = `${cut.sceneEnvironment ?? ""} ${cut.actionSummary}`;
  if (/심야|자정|한밤|암전/u.test(env) || cut.lightingMood === "neon-night") return 3;
  if (/노을|석양|해질녘|저녁/u.test(env) || cut.lightingMood === "sunset") return 2;
  if (/새벽|아침/u.test(env)) return 0;
  return 1;
}

function phaseToLightingMood(phase: number, fallback?: PlotrLightingMoodId): PlotrLightingMoodId {
  if (phase >= 3) return "neon-night";
  if (phase === 2) return "sunset";
  if (fallback === "rain") return "rain";
  return "sunny";
}

function collectCutActiveCharacterNames(
  cut: PlotrCutCard,
  doc: PlotrDocumentState,
): readonly string[] {
  const names = new Set<string>();
  for (const d of cut.dialogues) {
    if (d.kind === "speech" && d.speaker.trim()) names.add(d.speaker.trim());
  }
  for (const asset of doc.assets) {
    if (asset.category !== "character") continue;
    if (
      cut.referencedAssetIds.includes(asset.id) ||
      (asset.name.trim().length >= 2 && cut.actionSummary.includes(asset.name.trim()))
    ) {
      names.add(asset.name.trim());
    }
  }
  return [...names];
}

/**
 * 회차 전 컷의 장소 전이·일중 시간대 단조성·소품 파손 생애주기를 선할당 `Int32Array` 상태 테이블로 감사한다.
 */
export function auditSpatialPropAndChronologyState(
  doc: PlotrDocumentState,
): SpatialPropContinuityReport {
  const n = doc.cuts.length;
  const props = doc.assets.filter((a) => a.category === "prop" && a.name.trim().length >= 2);
  // propState: 0=미등장, 1=정상보유, 2=파손/소멸
  const propStates = new Int32Array(Math.max(1, props.length));
  const phases = new Int32Array(n);

  const findings: SpatialPropContinuityFinding[] = [];
  const rows: CutSupervisorStateRow[] = [];
  let teleportCount = 0;
  let timeRegressionCount = 0;
  let brokenPropLeakCount = 0;

  let prevLocation = "";
  let prevChars: readonly string[] = [];
  let prevWasFlashback = false;

  for (let i = 0; i < n; i += 1) {
    const cut = doc.cuts[i]!;
    const loc = cut.locationName.trim() || "기본 무대";
    const phase = inferDiurnalPhase(cut);
    phases[i] = phase;
    const chars = collectCutActiveCharacterNames(cut, doc);
    let cutClean = true;

    // 1) 비회상 연속 컷에서 동일 인물이 설정샷·이동 단서 없이 다른 장소로 순간이동했는지 검사
    if (
      i > 0 &&
      !cut.isFlashback &&
      !prevWasFlashback &&
      prevLocation &&
      loc !== prevLocation
    ) {
      const sharedChar = chars.find((c) => prevChars.includes(c));
      const hasEstablishingBridge =
        cut.panelType === "establishing" ||
        cut.framingPreset === "full" ||
        PORTAL_TRANSITION_CUE_RE.test(cut.actionSummary);
      if (sharedChar && !hasEstablishingBridge) {
        teleportCount += 1;
        cutClean = false;
        findings.push({
          kind: "abrupt-location-teleport",
          cutId: cut.id,
          cutNumber: i + 1,
          entityName: sharedChar,
          messageKo: resolveJosa(`${i + 1}컷에서 '${sharedChar}'이(가) 공간 전환 설정샷 없이 '${prevLocation}'→'${loc}'(으)로 급작 이동했어요.`),
        });
      }
    }

    // 2) 다음 날 전환 단서 없이 심야/석양 -> 한낮으로 시간대가 역행하는지 검사
    if (
      i > 0 &&
      !cut.isFlashback &&
      !prevWasFlashback &&
      !NEXT_DAY_BRIDGE_RE.test(cut.actionSummary)
    ) {
      const prevPhase = phases[i - 1] ?? 1;
      if (prevPhase >= 2 && phase < prevPhase) {
        timeRegressionCount += 1;
        cutClean = false;
        findings.push({
          kind: "time-of-day-regression",
          cutId: cut.id,
          cutNumber: i + 1,
          entityName: loc,
          messageKo: resolveJosa(`${i + 1}컷('${loc}') 조명이 직전 '${DIURNAL_LABELS[prevPhase]}'에서 시간 경과 설명 없이 '${DIURNAL_LABELS[phase]}'(으)로 역행했어요.`),
        });
      }
    }

    // 3) 소품 상태 전이 검사 (파손된 소품이 회상·복원 단서 없이 정상 사용됨)
    const activePropNotes: string[] = [];
    const cutCorpus = `${cut.actionSummary} ${cut.dialogues.map((d) => d.text).join(" ")}`;
    props.forEach((prop, pIdx) => {
      const pName = prop.name.trim();
      const mentioned = cut.referencedAssetIds.includes(prop.id) || cutCorpus.includes(pName);
      if (!mentioned) return;

      if (!cut.isFlashback) {
        if (propStates[pIdx] === 2 && !PROP_RECOVER_RE.test(cut.actionSummary)) {
          brokenPropLeakCount += 1;
          cutClean = false;
          findings.push({
            kind: "broken-prop-resurrection",
            cutId: cut.id,
            cutNumber: i + 1,
            entityName: pName,
            messageKo: resolveJosa(`앞서 파손된 소품 '${pName}'이(가) ${i + 1}컷에 복원·회수 단서 없이 다시 등장했어요.`),
          });
        }
        if (PROP_BREAK_RE.test(cut.actionSummary)) {
          propStates[pIdx] = 2;
          activePropNotes.push(`${pName}:파손`);
        } else {
          if (propStates[pIdx] === 0) propStates[pIdx] = 1;
          activePropNotes.push(`${pName}:${propStates[pIdx] === 2 ? "파손유지" : "보유"}`);
        }
      } else {
        activePropNotes.push(`${pName}:회상`);
      }
    });

    rows.push({
      cutNumber: i + 1,
      cutId: cut.id,
      locationName: loc,
      diurnalPhaseIndex: phase,
      diurnalPhaseLabelKo: DIURNAL_LABELS[phase] ?? "한낮",
      activePropStatesKo: activePropNotes.join(", ") || "-",
      transitionClean: cutClean,
    });

    prevLocation = loc;
    prevChars = chars;
    prevWasFlashback = Boolean(cut.isFlashback);
  }

  const penalty = teleportCount * 16 + timeRegressionCount * 15 + brokenPropLeakCount * 18;
  const supervisorScore = Math.max(15, 100 - penalty);
  const isSupervisorClean = findings.length === 0;

  const summaryKo = isSupervisorClean
    ? `공간 이동·일중 시간대·소품 상태 연속성 100% 정합`
    : `공간 순간이동 ${teleportCount}건 · 시간 역행 ${timeRegressionCount}건 · 파손 소품 모순 ${brokenPropLeakCount}건`;

  return {
    supervisorScore,
    teleportCount,
    timeRegressionCount,
    brokenPropLeakCount,
    findings,
    rows,
    isSupervisorClean,
    summaryKo,
  };
}

export interface RepairedSpatialPropStateResult {
  readonly nextDocument: PlotrDocumentState;
  readonly repairedCount: number;
  readonly beforeReport: SpatialPropContinuityReport;
  readonly afterReport: SpatialPropContinuityReport;
}

/**
 * 대사 원문은 100% 보존한 채 급작 장소 전환 컷에 공간 진입 설정 프레이밍·지문을 보강하고,
 * 동일 일자 시간대 조명 역행 및 파손 소품 상태 기술 모순을 자동 정합한다.
 */
export function repairSpatialTransitionsAndPropState(
  doc: PlotrDocumentState,
): RepairedSpatialPropStateResult {
  const beforeReport = auditSpatialPropAndChronologyState(doc);
  if (beforeReport.isSupervisorClean) {
    return {
      nextDocument: doc,
      repairedCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const findingsByCut = new Map<string, SpatialPropContinuityFinding[]>();
  for (const f of beforeReport.findings) {
    const bucket = findingsByCut.get(f.cutId) ?? [];
    bucket.push(f);
    findingsByCut.set(f.cutId, bucket);
  }

  let runningMinPhase = 0;
  let repairedCount = 0;

  const nextCuts = doc.cuts.map((cut) => {
    if (cut.isFlashback) return cut;
    if (NEXT_DAY_BRIDGE_RE.test(cut.actionSummary)) runningMinPhase = 0;

    const currentPhase = inferDiurnalPhase(cut);
    const cutFindings = findingsByCut.get(cut.id) ?? [];
    if (cutFindings.length === 0 && currentPhase >= runningMinPhase) {
      runningMinPhase = currentPhase;
      return cut;
    }

    let actionSummary = cut.actionSummary.trim().replace(/[.]+$/u, "");
    let panelType = cut.panelType;
    let framingPreset = cut.framingPreset;
    let lightingMood = cut.lightingMood;
    let sceneEnvironment = cut.sceneEnvironment;

    for (const f of cutFindings) {
      if (f.kind === "abrupt-location-teleport") {
        panelType = "establishing";
        framingPreset = "full";
        actionSummary = `${cut.locationName || "새 무대"} 외경 전경과 함께 문을 열고 도착한다. ${actionSummary}`.trim();
        repairedCount += 1;
      } else if (f.kind === "broken-prop-resurrection") {
        actionSummary = `${actionSummary}. 앞서 손상된 '${f.entityName}'의 복원한 예비품을 고쳐 쥔다`;
        repairedCount += 1;
      }
    }

    const effectivePhase = Math.max(runningMinPhase, currentPhase);
    if (effectivePhase > currentPhase) {
      lightingMood = phaseToLightingMood(effectivePhase, cut.lightingMood);
      sceneEnvironment = `${cut.locationName || "실내"} · ${DIURNAL_LABELS[effectivePhase]} 조명 유지`;
      repairedCount += 1;
    }
    runningMinPhase = effectivePhase;

    return {
      ...cut,
      actionSummary: `${actionSummary}.`,
      ...(panelType ? { panelType } : {}),
      ...(framingPreset ? { framingPreset } : {}),
      ...(lightingMood ? { lightingMood } : {}),
      ...(sceneEnvironment ? { sceneEnvironment } : {}),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    repairedCount,
    beforeReport,
    afterReport: auditSpatialPropAndChronologyState(nextDocument),
  };
}

/** 스크립트 슈퍼바이저 현장 점검용 컷별 장소·시간대·소품 상태표를 `.tsv`로 직렬화한다. */
export function exportSceneStateContinuityTableTsv(
  report: SpatialPropContinuityReport,
): string {
  const header = ["Cut", "CutID", "Location", "TimeOfDay", "PropLifecycle", "Status"].join("\t");
  const lines = report.rows.map((r) =>
    [
      String(r.cutNumber),
      r.cutId,
      r.locationName.replace(/\t/gu, " "),
      r.diurnalPhaseLabelKo,
      r.activePropStatesKo.replace(/\t/gu, " "),
      r.transitionClean ? "CLEAN" : "CHECK",
    ].join("\t"),
  );
  return [header, ...lines].join("\n");
}
