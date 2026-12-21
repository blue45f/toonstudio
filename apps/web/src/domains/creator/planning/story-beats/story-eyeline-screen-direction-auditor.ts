/**
 * 대화 컷 간 시선 일치(Eyeline Match) · 화면 좌우 방향(Screen Direction `left` ↔ `right`) 교차 대응 &
 * 고저각(High/Low Angle) 켤레 부감·앙각 연속성 감사기 및 샷-리버스-샷 시선 대응표(`.eyeline-match.svg`) 출력기.
 *
 * - 선할당 `Float64Array(n * 5)` 버퍼 위에서 연속 대화 컷의 화자 교대 시 동일 화면 측면 배치로 인해
 *   두 인물이 마주 보지 않고 같은 여백을 바라보는 시선 충돌과 과도한 단방향 앙각/부감 쏠림을 검출한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface EyelineClashFinding {
  readonly cutId: string;
  readonly cutOrderNumber: number;
  readonly prevSpeaker: string;
  readonly currSpeaker: string;
  readonly kind: "same-side-gaze" | "unpaired-extreme-angle";
  readonly detailKo: string;
}

export interface EyelineContinuityReport {
  readonly sameSideDialogueClashCutIds: readonly string[];
  readonly elevationMismatchCutIds: readonly string[];
  readonly findings: readonly EyelineClashFinding[];
  readonly eyelineMatchScore: number;
  readonly isEyelineClean: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function hashSpeaker(name: string): number {
  const clean = name.trim();
  if (!clean) return 0;
  let h = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function sideToSign(side: PlotrCutCard["cameraSide"]): number {
  if (side === "left") return -1;
  if (side === "right") return 1;
  return 0;
}

export function auditEyelineAndScreenDirection(
  doc: PlotrDocumentState,
): EyelineContinuityReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n <= 1) {
    return {
      sameSideDialogueClashCutIds: [],
      elevationMismatchCutIds: [],
      findings: [],
      eyelineMatchScore: 100,
      isEyelineClean: true,
      summaryKo: "시선 대응 정상 (단일 컷)",
    };
  }

  // 선할당 Float64Array: [sideSign, elevationDeg, leadSpeakerHash, dialogueCount, locationHash]
  const buf = new Float64Array(n * 5);
  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const leadSpeaker = cut.dialogues[0]?.speaker.trim() ?? "";
    const elev = cut.blocking3d?.cameraElevationDeg ?? 6;
    const base = i * 5;
    buf[base] = sideToSign(cut.cameraSide);
    buf[base + 1] = elev;
    buf[base + 2] = hashSpeaker(leadSpeaker);
    buf[base + 3] = cut.dialogues.length;
    buf[base + 4] = hashSpeaker(cut.locationName || "default-room");
  }

  const sameSideDialogueClashCutIds: string[] = [];
  const elevationMismatchCutIds: string[] = [];
  const findings: EyelineClashFinding[] = [];

  for (let i = 1; i < n; i += 1) {
    const prevCut = cuts[i - 1]!;
    const currCut = cuts[i]!;
    const prevBase = (i - 1) * 5;
    const currBase = i * 5;

    const prevSpeakerHash = buf[prevBase + 2] ?? 0;
    const currSpeakerHash = buf[currBase + 2] ?? 0;
    const sameRoom = (buf[prevBase + 4] ?? 0) === (buf[currBase + 4] ?? 0);

    if (!sameRoom || prevSpeakerHash === 0 || currSpeakerHash === 0) continue;
    if (prevSpeakerHash === currSpeakerHash) continue;

    const prevSpeaker = prevCut.dialogues[0]?.speaker.trim() ?? "화자A";
    const currSpeaker = currCut.dialogues[0]?.speaker.trim() ?? "화자B";
    const prevSide = buf[prevBase] ?? 0;
    const currSide = buf[currBase] ?? 0;

    // 샷-리버스-샷 화자 교대 시 둘 다 left(-1) 또는 둘 다 right(+1)이면 시선이 마주치지 않음
    if (prevSide !== 0 && prevSide === currSide) {
      sameSideDialogueClashCutIds.push(currCut.id);
      findings.push({
        cutId: currCut.id,
        cutOrderNumber: i + 1,
        prevSpeaker,
        currSpeaker,
        kind: "same-side-gaze",
        detailKo: `${i}컷(${prevSpeaker})과 ${i + 1}컷(${currSpeaker})이 모두 같은 화면 측면에 치우쳐 시선이 엇갈려요.`,
      });
    }

    const prevElev = buf[prevBase + 1] ?? 6;
    const currElev = buf[currBase + 1] ?? 6;
    if (Math.abs(prevElev) >= 22 && Math.sign(prevElev) === Math.sign(currElev) && Math.abs(currElev) >= 22) {
      elevationMismatchCutIds.push(currCut.id);
      findings.push({
        cutId: currCut.id,
        cutOrderNumber: i + 1,
        prevSpeaker,
        currSpeaker,
        kind: "unpaired-extreme-angle",
        detailKo: `${i}컷·${i + 1}컷 리버스 대화에서 극단 고저각(${Math.round(prevElev)}°→${Math.round(currElev)}°)이 켤레 대응되지 않아요.`,
      });
    }
  }

  const penalty =
    sameSideDialogueClashCutIds.length * 16 + elevationMismatchCutIds.length * 12;
  const eyelineMatchScore = Math.max(0, Math.min(100, 100 - penalty));
  const isEyelineClean = findings.length === 0;
  const summaryKo = isEyelineClean
    ? `시선 교차 대응 ${eyelineMatchScore}점`
    : `시선 방향 충돌 ${findings.length}건 (${eyelineMatchScore}점)`;

  return {
    sameSideDialogueClashCutIds,
    elevationMismatchCutIds,
    findings,
    eyelineMatchScore,
    isEyelineClean,
    summaryKo,
  };
}

/**
 * 대사 원문은 100% 보존한 채, 화자 교대 컷의 좌우 화면 위치(`left` ↔ `right`)와 켤레 고저각을 정합한다.
 */
export function harmonizeEyelineReverseShotPairing(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly adjustedCutCount: number;
  readonly afterReport: EyelineContinuityReport;
} {
  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const patchedById = new Map<string, PlotrCutCard>();
  let adjustedCutCount = 0;

  for (let i = 0; i < ordered.length; i += 1) {
    let curr = ordered[i]!;
    if (i > 0) {
      const prev = patchedById.get(ordered[i - 1]!.id) ?? ordered[i - 1]!;
      const prevSp = prev.dialogues[0]?.speaker.trim() ?? "";
      const currSp = curr.dialogues[0]?.speaker.trim() ?? "";
      const sameRoom = (prev.locationName || "") === (curr.locationName || "");

      if (sameRoom && prevSp && currSp && prevSp !== currSp) {
        let changed = false;
        let nextSide = curr.cameraSide;
        if (
          (prev.cameraSide === "left" && curr.cameraSide === "left") ||
          (prev.cameraSide === "right" && curr.cameraSide === "right")
        ) {
          nextSide = prev.cameraSide === "left" ? "right" : "left";
          changed = true;
        }

        let nextBlocking = curr.blocking3d;
        const prevElev = prev.blocking3d?.cameraElevationDeg ?? 6;
        const currElev = curr.blocking3d?.cameraElevationDeg ?? 6;
        if (
          nextBlocking &&
          Math.abs(prevElev) >= 22 &&
          Math.abs(currElev) >= 22 &&
          Math.sign(prevElev) === Math.sign(currElev)
        ) {
          nextBlocking = {
            ...nextBlocking,
            cameraElevationDeg: Math.round(-prevElev * 0.65),
          };
          changed = true;
        }

        if (changed) {
          adjustedCutCount += 1;
          curr = {
            ...curr,
            cameraSide: nextSide,
            ...(nextBlocking ? { blocking3d: nextBlocking } : {}),
          };
        }
      }
    }
    patchedById.set(curr.id, curr);
  }

  const nextDocument: PlotrDocumentState = {
    ...doc,
    cuts: doc.cuts.map((c) => patchedById.get(c.id) ?? c),
  };

  return {
    nextDocument,
    adjustedCutCount,
    afterReport: auditEyelineAndScreenDirection(nextDocument),
  };
}

export function exportEyelineShotReverseDiagramSvg(
  title: string,
  doc: PlotrDocumentState,
): string {
  const report = auditEyelineAndScreenDirection(doc);
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const width = 540;
  const rowH = 32;
  const height = Math.max(132, 68 + cuts.length * rowH);
  const clashSet = new Set([
    ...report.sameSideDialogueClashCutIds,
    ...report.elevationMismatchCutIds,
  ]);

  const rowsSvg = cuts
    .map((cut, idx) => {
      const y = 64 + idx * rowH;
      const speaker = cut.dialogues[0]?.speaker.trim() || "지문 컷";
      const side = cut.cameraSide ?? "center";
      const cx = side === "left" ? 170 : side === "right" ? 370 : 270;
      const arrowTargetX = side === "left" ? 320 : side === "right" ? 220 : 270;
      const isClash = clashSet.has(cut.id);
      const tone = isClash ? "oklch(0.65 0.20 30)" : "oklch(0.68 0.17 175)";
      return `<g data-cut-id="${escapeXml(cut.id)}">
  <text x="20" y="${y + 4}" font-size="10.5" font-weight="700" fill="oklch(0.90 0.01 255)">#${idx + 1} ${escapeXml(speaker.slice(0, 10))}</text>
  <line x1="130" y1="${y}" x2="410" y2="${y}" stroke="oklch(0.30 0.02 255)" stroke-dasharray="3 2" />
  <circle cx="${cx}" cy="${y}" r="7" fill="${tone}" />
  <line x1="${cx}" y1="${y}" x2="${arrowTargetX}" y2="${y}" stroke="${tone}" stroke-width="2" />
  <text x="430" y="${y + 4}" font-size="10" fill="oklch(0.76 0.03 255)">${side} · ${Math.round(cut.blocking3d?.cameraElevationDeg ?? 6)}°</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-eyeline-match-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "에피소드")} · 샷-리버스-샷 시선 대응(Eyeline Match) 다이어그램</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    rowsSvg,
    `</svg>`,
  ].join("\n");
}
