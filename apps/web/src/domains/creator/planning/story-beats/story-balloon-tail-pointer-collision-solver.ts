/**
 * 말풍선 꼬리(Balloon Tail Pointer) 발화자 지시 벡터 `X`자 교차 충돌(Crossed-Tail Taboo) 검출기 ·
 * 발화 순서 보존 좌우 배우 배치 정합 솔버 및 2차 베지어 말풍선 꼬리 귀속 도면(`.balloon-tails.svg`) 출력기.
 *
 * - 선할당 `Float64Array(M * 8)` 세그먼트 버퍼 위에서 `orient2d`(CCW 부호 판별식)로
 *   다중 화자 컷 내 말풍선 중심 $(b_x, b_y)$ → 발화 배우 입 위치 $(a_x, a_y)$ 지시선 교차를 정확히 계산한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface CrossedBalloonTailFinding {
  readonly cutId: string;
  readonly cutOrderNumber: number;
  readonly firstSpeaker: string;
  readonly secondSpeaker: string;
  readonly detailKo: string;
}

export interface BalloonTailCollisionReport {
  readonly crossedTailCutIds: readonly string[];
  readonly findings: readonly CrossedBalloonTailFinding[];
  readonly tailAttributionScore: number;
  readonly allTailsUncrossed: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function orient2d(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function segmentsProperlyIntersect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number,
): boolean {
  const o1 = orient2d(x1, y1, x2, y2, x3, y3);
  const o2 = orient2d(x1, y1, x2, y2, x4, y4);
  const o3 = orient2d(x3, y3, x4, y4, x1, y1);
  const o4 = orient2d(x3, y3, x4, y4, x2, y2);
  return o1 * o2 < -1e-6 && o3 * o4 < -1e-6;
}

function resolveActorScreenX(cut: PlotrCutCard, speaker: string, fallbackIdx: number): number {
  const clean = speaker.trim();
  if (cut.blocking3d) {
    const matched = cut.blocking3d.actors.find(
      (a) => a.labelKo.trim() === clean || clean.includes(a.labelKo.trim()),
    );
    if (matched) return matched.x;
  }
  if (fallbackIdx === 0) {
    return cut.cameraSide === "right" ? 248 : 112;
  }
  return cut.cameraSide === "right" ? 112 : 248;
}

export function auditBalloonTailPointerCollisions(
  doc: PlotrDocumentState,
): BalloonTailCollisionReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const crossedTailCutIds: string[] = [];
  const findings: CrossedBalloonTailFinding[] = [];

  for (let cIdx = 0; cIdx < cuts.length; cIdx += 1) {
    const cut = cuts[cIdx]!;
    const speechTurns = cut.dialogues.filter(
      (d) => d.kind === "speech" && d.speaker.trim().length > 0,
    );
    if (speechTurns.length < 2) continue;

    const m = Math.min(4, speechTurns.length);
    // 선할당 Float64Array: [balloonX, balloonY, actorMouthX, actorMouthY] * m
    const segs = new Float64Array(m * 4);
    for (let i = 0; i < m; i += 1) {
      const turn = speechTurns[i]!;
      // 한국 웹툰 Z-Flow 읽기 순서: 첫 말풍선은 좌상단(96, 36), 이후 말풍선은 우중단(264, 54..)
      const bx = i % 2 === 0 ? 96 : 264;
      const by = 34 + i * 18;
      const ax = resolveActorScreenX(cut, turn.speaker, i);
      const ay = 132;
      const base = i * 4;
      segs[base] = bx;
      segs[base + 1] = by;
      segs[base + 2] = ax;
      segs[base + 3] = ay;
    }

    let cutCrossed = false;
    for (let i = 0; i < m && !cutCrossed; i += 1) {
      for (let j = i + 1; j < m; j += 1) {
        if (speechTurns[i]!.speaker.trim() === speechTurns[j]!.speaker.trim()) continue;
        const b1 = i * 4;
        const b2 = j * 4;
        if (
          segmentsProperlyIntersect(
            segs[b1]!,
            segs[b1 + 1]!,
            segs[b1 + 2]!,
            segs[b1 + 3]!,
            segs[b2]!,
            segs[b2 + 1]!,
            segs[b2 + 2]!,
            segs[b2 + 3]!,
          )
        ) {
          cutCrossed = true;
          crossedTailCutIds.push(cut.id);
          findings.push({
            cutId: cut.id,
            cutOrderNumber: cIdx + 1,
            firstSpeaker: speechTurns[i]!.speaker.trim(),
            secondSpeaker: speechTurns[j]!.speaker.trim(),
            detailKo: `#${cIdx + 1}컷 첫 발화자(${speechTurns[i]!.speaker.trim()})가 우측에 서 있어 좌상단 첫 말풍선 꼬리와 다음 말풍선 꼬리가 X자로 교차해요.`,
          });
          break;
        }
      }
    }
  }

  const tailAttributionScore = Math.max(
    0,
    Math.min(100, 100 - crossedTailCutIds.length * 20),
  );
  const allTailsUncrossed = crossedTailCutIds.length === 0;
  const summaryKo = allTailsUncrossed
    ? `말풍선 꼬리 무교차 ${tailAttributionScore}점`
    : `말풍선 꼬리 X교차 ${crossedTailCutIds.length}컷 (${tailAttributionScore}점)`;

  return {
    crossedTailCutIds,
    findings,
    tailAttributionScore,
    allTailsUncrossed,
    summaryKo,
  };
}

/**
 * 대사 순서와 원문은 100% 보존한 채, X자로 꼬리가 교차하는 컷의 첫 발화자가 화면 좌측(`x=112`)에 오도록 배우 블로킹과 카메라 측면을 정합한다.
 */
export function uncrossEpisodeBalloonTailPointers(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly resolvedCutCount: number;
  readonly afterReport: BalloonTailCollisionReport;
} {
  const before = auditBalloonTailPointerCollisions(doc);
  const targetSet = new Set(before.crossedTailCutIds);
  if (targetSet.size === 0) {
    return {
      nextDocument: doc,
      resolvedCutCount: 0,
      afterReport: before,
    };
  }

  let resolvedCutCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    if (!targetSet.has(cut.id)) return cut;
    const speechTurns = cut.dialogues.filter(
      (d) => d.kind === "speech" && d.speaker.trim().length > 0,
    );
    const firstSp = speechTurns[0]?.speaker.trim() ?? "화자A";
    const secondSp =
      speechTurns.find((d) => d.speaker.trim() !== firstSp)?.speaker.trim() ?? "화자B";

    resolvedCutCount += 1;
    const baseBlocking = cut.blocking3d ?? {
      actors: [
        { id: "actor-a" as const, labelKo: firstSp, x: 112, z: 76 },
        { id: "actor-b" as const, labelKo: secondSp, x: 248, z: 76 },
      ],
      cameraAzimuthDeg: -20,
      cameraElevationDeg: 6,
      focalLengthMm: 50,
      roomPreset: "room-studio" as const,
    };

    return {
      ...cut,
      cameraSide: "left" as const,
      blocking3d: {
        ...baseBlocking,
        actors: [
          { id: "actor-a" as const, labelKo: firstSp, x: 112, z: baseBlocking.actors[0].z },
          { id: "actor-b" as const, labelKo: secondSp, x: 248, z: baseBlocking.actors[1].z },
        ] as const,
      },
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    resolvedCutCount,
    afterReport: auditBalloonTailPointerCollisions(nextDocument),
  };
}

export function exportBalloonTailAttributionSvg(doc: PlotrDocumentState): string {
  const report = auditBalloonTailPointerCollisions(doc);
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex).slice(0, 6);
  const width = 540;
  const height = Math.max(196, 68 + Math.ceil(cuts.length / 3) * 144);
  const crossedSet = new Set(report.crossedTailCutIds);

  const cards = cuts
    .map((cut, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const ox = 16 + col * 172;
      const oy = 56 + row * 136;
      const speechTurns = cut.dialogues
        .filter((d) => d.kind === "speech" && d.speaker.trim().length > 0)
        .slice(0, 2);
      const isCrossed = crossedSet.has(cut.id);
      const strokeTone = isCrossed
        ? "oklch(0.64 0.20 28)"
        : "oklch(0.68 0.17 175)";

      const tails = speechTurns
        .map((turn, tIdx) => {
          const bx = ox + (tIdx === 0 ? 44 : 118);
          const by = oy + (tIdx === 0 ? 34 : 46);
          const rawAx = resolveActorScreenX(cut, turn.speaker, tIdx);
          const ax = ox + Math.round((rawAx / 360) * 156);
          const ay = oy + 106;
          const ctrlX = Number(((bx + ax) * 0.5).toFixed(1));
          const ctrlY = Number((by + 28).toFixed(1));
          return `<g>
  <ellipse cx="${bx}" cy="${by}" rx="28" ry="13" fill="oklch(0.96 0.01 255)" stroke="${strokeTone}" stroke-width="1.5" />
  <path d="M ${bx - 4} ${by + 12} Q ${ctrlX} ${ctrlY} ${ax} ${ay - 10} Q ${ctrlX + 5} ${ctrlY - 2} ${bx + 5} ${by + 12} Z" fill="oklch(0.96 0.01 255)" stroke="${strokeTone}" stroke-width="1.1" />
  <circle cx="${ax}" cy="${ay}" r="7" fill="${strokeTone}" />
  <text x="${bx}" y="${by + 3}" text-anchor="middle" font-size="8.5" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(turn.speaker.slice(0, 5))}</text>
</g>`;
        })
        .join("\n");

      return `<g data-cut-id="${escapeXml(cut.id)}">
  <rect x="${ox}" y="${oy}" width="160" height="124" rx="9" fill="oklch(0.21 0.02 255)" stroke="${strokeTone}" />
  <text x="${ox + 8}" y="${oy + 15}" font-size="9.5" font-weight="700" fill="oklch(0.92 0.01 255)">#${idx + 1} ${escapeXml(cut.sceneTitle.slice(0, 10))}</text>
  ${tails}
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-balloon-tail-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.15 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(doc.title || "에피소드")} · 말풍선 2차 베지어 꼬리 귀속 &amp; 무교차 검증 시트</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    cards,
    `</svg>`,
  ].join("\n");
}
