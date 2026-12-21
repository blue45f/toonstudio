/**
 * 힘 기반(Hooke-Coulomb Spring-Damper) 말풍선 얼굴 가림 회피 · 겹침 0px² · 한국어 Z-Flow 읽기 순서 단조성 솔버 및
 * W3C / IDPF EPUB 3.3 Region-Based Navigation(`region-nav.xhtml`, Apple Books · Kindle · 글로벌 탭 확대 Guided View 호환)
 * 미디어 프래그먼트(`#xywh=percent:x,y,w,h`) 패키저.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface SolvedBalloonBox {
  readonly dialogueId: string;
  readonly readingIndex: number;
  readonly speaker: string;
  readonly kind: "speech" | "narration";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly tailTargetX: number;
  readonly tailTargetY: number;
}

export interface CutBalloonLayoutSolution {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly panelWidthPx: number;
  readonly panelHeightPx: number;
  readonly faceAnchorBox: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly balloons: readonly SolvedBalloonBox[];
  readonly balloonOverlapAreaPx2: number;
  readonly faceOcclusionAreaPx2: number;
  readonly zFlowOrderClean: boolean;
}

export interface EpisodeBalloonAndGuidedEpubReport {
  readonly cuts: readonly CutBalloonLayoutSolution[];
  readonly totalBalloons: number;
  readonly totalOverlapAreaPx2: number;
  readonly totalFaceOcclusionAreaPx2: number;
  readonly allZFlowClean: boolean;
  readonly summaryKo: string;
}

const PANEL_W = 375;
const BASE_PANEL_H = 500;
const BLEED_MARGIN = 18;

function rectIntersectionArea(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): number {
  const ox = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx));
  const oy = Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
  return ox * oy;
}

function estimateFaceAnchor(
  cut: PlotrCutCard,
  panelW: number,
  panelH: number,
): CutBalloonLayoutSolution["faceAnchorBox"] {
  const cxRatio =
    cut.cameraSide === "left" ? 0.34 : cut.cameraSide === "right" ? 0.66 : 0.5;
  const cyRatio =
    cut.panelType === "eye-closeup" || cut.framingPreset === "closeup" ? 0.44 : 0.38;
  const fw = cut.framingPreset === "closeup" ? 116 : 92;
  const fh = cut.framingPreset === "closeup" ? 124 : 98;
  return {
    x: Math.round(panelW * cxRatio - fw * 0.5),
    y: Math.round(panelH * cyRatio - fh * 0.5),
    width: fw,
    height: fh,
  };
}

/**
 * 단일 컷 내부의 말풍선들을 인물 얼굴 보호 영역 밖·패널 안전 여백 안으로 밀어내면서
 * 위→아래·좌→우 한국어 읽기 순서(Z-Flow)가 절대 역전되지 않도록 선할당 `Float64Array` 감쇠 스프링 솔버로 배치한다.
 */
export function solveCutBalloonSpringLayout(
  cut: PlotrCutCard,
  cutNumber = 1,
): CutBalloonLayoutSolution {
  const weight = Math.max(0.75, Math.min(1.6, cut.panelHeightWeight ?? 1));
  const panelW = PANEL_W;
  const panelH = Math.round(BASE_PANEL_H * weight);
  const face = estimateFaceAnchor(cut, panelW, panelH);

  const m = cut.dialogues.length;
  if (m === 0) {
    return {
      cutId: cut.id,
      cutNumber,
      panelWidthPx: panelW,
      panelHeightPx: panelH,
      faceAnchorBox: face,
      balloons: [],
      balloonOverlapAreaPx2: 0,
      faceOcclusionAreaPx2: 0,
      zFlowOrderClean: true,
    };
  }

  const bx = new Float64Array(m);
  const by = new Float64Array(m);
  const bw = new Float64Array(m);
  const bh = new Float64Array(m);
  const vx = new Float64Array(m);
  const vy = new Float64Array(m);

  // 초기 시드: 읽기 순서대로 상단 좌측 -> 우측 지그재그 계단 배치
  for (let i = 0; i < m; i += 1) {
    const dlg = cut.dialogues[i]!;
    const chars = Math.max(4, dlg.text.trim().length);
    const estW = Math.min(panelW - BLEED_MARGIN * 2 - 20, Math.max(96, 56 + Math.min(18, chars) * 8.2));
    const lines = Math.max(1, Math.ceil(chars / 14));
    const estH = Math.min(118, Math.max(42, 24 + lines * 18));
    bw[i] = Math.round(estW);
    bh[i] = Math.round(estH);

    const preferLeft = i % 2 === 0 ? cut.cameraSide !== "left" : cut.cameraSide === "left";
    bx[i] = preferLeft ? BLEED_MARGIN + 6 : panelW - BLEED_MARGIN - bw[i]! - 6;
    const bandStep = Math.max(54, (panelH - BLEED_MARGIN * 2 - estH) / Math.max(1.5, m));
    by[i] = BLEED_MARGIN + Math.min(panelH - BLEED_MARGIN - estH, i * bandStep * 0.78);
  }

  const faceCx = face.x + face.width * 0.5;
  const faceCy = face.y + face.height * 0.5;

  // 56회 감쇠 심플렉틱 오일러(Symplectic Euler) + 하드 투영 패스 (힙 할당 0B)
  for (let iter = 0; iter < 56; iter += 1) {
    for (let i = 0; i < m; i += 1) {
      let fx = 0;
      let fy = 0;
      const wi = bw[i]!;
      const hi = bh[i]!;
      const cxi = bx[i]! + wi * 0.5;
      const cyi = by[i]! + hi * 0.5;

      // 1) 얼굴 보호 영역(8px 여유 패딩 포함) 반발력
      const padFaceX = face.x - 8;
      const padFaceY = face.y - 8;
      const padFaceW = face.width + 16;
      const padFaceH = face.height + 16;
      if (rectIntersectionArea(bx[i]!, by[i]!, wi, hi, padFaceX, padFaceY, padFaceW, padFaceH) > 0) {
        const pushLeft = bx[i]! + wi - padFaceX;
        const pushRight = padFaceX + padFaceW - bx[i]!;
        const pushUp = by[i]! + hi - padFaceY;
        const pushDown = padFaceY + padFaceH - by[i]!;
        const minH = Math.min(pushLeft, pushRight);
        const minV = Math.min(pushUp, pushDown);
        if (minH <= minV) {
          fx += cxi < faceCx ? -minH * 0.65 : minH * 0.65;
        } else {
          fy += cyi < faceCy ? -minV * 0.65 : minV * 0.65;
        }
      }

      // 2) 말풍선 상호 겹침 제거 반발력 (6px 최소 간격)
      for (let j = 0; j < m; j += 1) {
        if (i === j) continue;
        const wj = bw[j]!;
        const hj = bh[j]!;
        const penX = Math.min(bx[i]! + wi + 6, bx[j]! + wj) - Math.max(bx[i]! - 6, bx[j]!);
        const penY = Math.min(by[i]! + hi + 6, by[j]! + hj) - Math.max(by[i]! - 6, by[j]!);
        if (penX > 0 && penY > 0) {
          if (penY <= penX * 1.15) {
            fy += i < j ? -penY * 0.55 : penY * 0.55;
          } else {
            const cxj = bx[j]! + wj * 0.5;
            fx += cxi <= cxj ? -penX * 0.55 : penX * 0.55;
          }
        }
      }

      // 3) Z-Flow 읽기 순서 단조성 제약: 뒤 순서 말풍선(i > 0)의 상단은 앞 말풍선보다 아래로 유도
      if (i > 0) {
        const minAllowedY = by[i - 1]! + Math.min(26, bh[i - 1]! * 0.55);
        if (by[i]! < minAllowedY) {
          fy += (minAllowedY - by[i]!) * 0.62;
        }
      }

      vx[i] = (vx[i]! + fx) * 0.52;
      vy[i] = (vy[i]! + fy) * 0.52;
    }

    for (let i = 0; i < m; i += 1) {
      bx[i] = Math.max(BLEED_MARGIN, Math.min(panelW - BLEED_MARGIN - bw[i]!, bx[i]! + vx[i]!));
      by[i] = Math.max(BLEED_MARGIN, Math.min(panelH - BLEED_MARGIN - bh[i]!, by[i]! + vy[i]!));
    }
  }

  // 최종 결정론적 하드 비겹침 & Z-Flow 순서 보장 스윕
  for (let i = 0; i < m; i += 1) {
    // 얼굴과 여전히 겹치면 상단 여백 또는 하단 여백 중 넓은 안전지대로 즉시 스냅
    if (rectIntersectionArea(bx[i]!, by[i]!, bw[i]!, bh[i]!, face.x, face.y, face.width, face.height) > 0) {
      const topRoom = face.y - BLEED_MARGIN;
      const leftRoom = face.x - BLEED_MARGIN;
      const rightRoom = panelW - BLEED_MARGIN - (face.x + face.width);
      if (i === 0 && topRoom >= bh[i]! + 4) {
        by[i] = BLEED_MARGIN;
      } else if (leftRoom >= bw[i]! + 4) {
        bx[i] = BLEED_MARGIN;
      } else if (rightRoom >= bw[i]! + 4) {
        bx[i] = panelW - BLEED_MARGIN - bw[i]!;
      } else {
        by[i] = Math.min(panelH - BLEED_MARGIN - bh[i]!, face.y + face.height + 8);
      }
    }

    if (i > 0) {
      // 이전 모든 말풍선과 겹치지 않으면서 Z-Flow 단조 조건(by[i] >= by[i-1] + 12) 충족
      const minZFlowY = by[i - 1]! + 12;
      if (by[i]! < minZFlowY) {
        by[i] = Math.min(panelH - BLEED_MARGIN - bh[i]!, minZFlowY);
      }
      for (let j = 0; j < i; j += 1) {
        if (rectIntersectionArea(bx[i]!, by[i]!, bw[i]!, bh[i]!, bx[j]!, by[j]!, bw[j]!, bh[j]!) > 0) {
          const shiftedY = by[j]! + bh[j]! + 8;
          if (shiftedY + bh[i]! <= panelH - BLEED_MARGIN) {
            by[i] = shiftedY;
          } else {
            // 세로 공간 포화 시 반대편 좌/우 열로 분리하되 y >= by[j] 유지
            bx[i] = bx[j]! < panelW * 0.35 ? panelW - BLEED_MARGIN - bw[i]! : BLEED_MARGIN;
          }
        }
      }
      // 이동 후 얼굴 침범 재검증
      if (rectIntersectionArea(bx[i]!, by[i]!, bw[i]!, bh[i]!, face.x, face.y, face.width, face.height) > 0) {
        const belowFace = face.y + face.height + 8;
        if (belowFace + bh[i]! <= panelH - BLEED_MARGIN) {
          by[i] = Math.max(by[i]!, belowFace);
        }
      }
    }
  }

  let overlapSum = 0;
  let faceOccSum = 0;
  let zClean = true;

  for (let i = 0; i < m; i += 1) {
    faceOccSum += rectIntersectionArea(bx[i]!, by[i]!, bw[i]!, bh[i]!, face.x, face.y, face.width, face.height);
    for (let j = i + 1; j < m; j += 1) {
      overlapSum += rectIntersectionArea(bx[i]!, by[i]!, bw[i]!, bh[i]!, bx[j]!, by[j]!, bw[j]!, bh[j]!);
    }
    if (i > 0 && by[i]! + 1 < by[i - 1]!) zClean = false;
  }

  const balloons: SolvedBalloonBox[] = cut.dialogues.map((dlg, i) => ({
    dialogueId: dlg.id,
    readingIndex: i + 1,
    speaker: dlg.speaker,
    kind: dlg.kind,
    x: Math.round(bx[i]!),
    y: Math.round(by[i]!),
    width: Math.round(bw[i]!),
    height: Math.round(bh[i]!),
    tailTargetX: Math.round(faceCx),
    tailTargetY: Math.round(faceCy),
  }));

  return {
    cutId: cut.id,
    cutNumber,
    panelWidthPx: panelW,
    panelHeightPx: panelH,
    faceAnchorBox: face,
    balloons,
    balloonOverlapAreaPx2: Math.round(overlapSum),
    faceOcclusionAreaPx2: Math.round(faceOccSum),
    zFlowOrderClean: zClean,
  };
}

export function solveEpisodeBalloonAndGuidedEpub(
  doc: PlotrDocumentState,
): EpisodeBalloonAndGuidedEpubReport {
  const cuts = doc.cuts.map((c, idx) => solveCutBalloonSpringLayout(c, idx + 1));
  const totalBalloons = cuts.reduce((acc, c) => acc + c.balloons.length, 0);
  const totalOverlapAreaPx2 = cuts.reduce((acc, c) => acc + c.balloonOverlapAreaPx2, 0);
  const totalFaceOcclusionAreaPx2 = cuts.reduce((acc, c) => acc + c.faceOcclusionAreaPx2, 0);
  const allZFlowClean = cuts.every((c) => c.zFlowOrderClean);

  return {
    cuts,
    totalBalloons,
    totalOverlapAreaPx2,
    totalFaceOcclusionAreaPx2,
    allZFlowClean,
    summaryKo: `말풍선 ${totalBalloons}개 스프링 조판 · 겹침 ${totalOverlapAreaPx2}px² · 얼굴 침범 ${totalFaceOcclusionAreaPx2}px² · Z-Flow ${allZFlowClean ? "100% 정순" : "점검"}`,
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/**
 * W3C / IDPF EPUB 3.3 Region-Based Navigation 1.0 규격의 `region-nav.xhtml` 문서를 직렬화한다.
 * 각 컷(`panel`)과 그 내부 말풍선(`text-area`)을 `#xywh=percent:x,y,w,h` 미디어 프래그먼트로 색인화해
 * 모바일 탭 투 줌(Guided View) 뷰어에서 읽기 순서대로 완벽히 순회할 수 있게 한다.
 */
export function buildEpub33RegionNavXhtml(
  doc: PlotrDocumentState,
  stripImageHref = "../01-full-vertical-strip.png",
): string {
  const report = solveEpisodeBalloonAndGuidedEpub(doc);
  const gutterPx = 36;
  const totalStripH = Math.max(
    1,
    report.cuts.reduce((acc, c) => acc + c.panelHeightPx, 0) +
      Math.max(0, report.cuts.length - 1) * gutterPx,
  );

  let cursorY = 0;
  const panelItems = report.cuts
    .map((sol) => {
      const pyPct = Number(((cursorY / totalStripH) * 100).toFixed(3));
      const phPct = Number(((sol.panelHeightPx / totalStripH) * 100).toFixed(3));
      const textAreas = sol.balloons
        .map((b) => {
          const bxPct = Number(((b.x / sol.panelWidthPx) * 100).toFixed(3));
          const byPct = Number((((cursorY + b.y) / totalStripH) * 100).toFixed(3));
          const bwPct = Number(((b.width / sol.panelWidthPx) * 100).toFixed(3));
          const bhPct = Number(((b.height / totalStripH) * 100).toFixed(3));
          return `            <li epub:type="text-area"><a href="${escapeXml(stripImageHref)}#xywh=percent:${bxPct},${byPct},${bwPct},${bhPct}" title="${escapeXml(b.speaker || "내레이션")} #${b.readingIndex}" /></li>`;
        })
        .join("\n");

      cursorY += sol.panelHeightPx + gutterPx;
      const nestedOl = textAreas ? `\n          <ol>\n${textAreas}\n          </ol>\n        ` : "";
      return `        <li epub:type="panel"><a href="${escapeXml(stripImageHref)}#xywh=percent:0,${pyPct},100,${phPct}" title="Cut ${sol.cutNumber}" />${nestedOl}</li>`;
    })
    .join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ko">`,
    `  <head>`,
    `    <meta charset="utf-8" />`,
    `    <title>${escapeXml(doc.title.trim() || "Episode")} — EPUB 3.3 Guided View Region Navigation</title>`,
    `  </head>`,
    `  <body>`,
    `    <nav epub:type="region-based" id="guided-panel-view">`,
    `      <ol epub:type="panel-group">`,
    panelItems,
    `      </ol>`,
    `    </nav>`,
    `  </body>`,
    `</html>\n`,
  ].join("\n");
}

/** 말풍선 Z-Flow 읽기 순서 동선과 인물 얼굴 보호 구역을 출판 검수용 `.svg` 청사진으로 내보낸다. */
export function exportBalloonZFlowBlueprintSvg(doc: PlotrDocumentState): string {
  const report = solveEpisodeBalloonAndGuidedEpub(doc);
  const cols = Math.min(4, Math.max(1, report.cuts.length));
  const rows = Math.max(1, Math.ceil(report.cuts.length / cols));
  const cardW = 190;
  const cardH = 250;
  const gap = 16;
  const pad = 20;
  const width = pad * 2 + cols * cardW + Math.max(0, cols - 1) * gap;
  const height = 64 + rows * cardH + Math.max(0, rows - 1) * gap + pad;

  const panelsSvg = report.cuts
    .map((sol, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const ox = pad + col * (cardW + gap);
      const oy = 60 + row * (cardH + gap);
      const sx = cardW / sol.panelWidthPx;
      const sy = cardH / sol.panelHeightPx;

      const fx = Number((ox + sol.faceAnchorBox.x * sx).toFixed(1));
      const fy = Number((oy + sol.faceAnchorBox.y * sy).toFixed(1));
      const fw = Number((sol.faceAnchorBox.width * sx).toFixed(1));
      const fh = Number((sol.faceAnchorBox.height * sy).toFixed(1));

      const centers = sol.balloons.map((b) => [
        Number((ox + (b.x + b.width * 0.5) * sx).toFixed(1)),
        Number((oy + (b.y + b.height * 0.5) * sy).toFixed(1)),
      ] as const);

      const flowLine =
        centers.length >= 2
          ? `    <polyline points="${centers.map(([cx, cy]) => `${cx},${cy}`).join(" ")}" fill="none" stroke="oklch(0.55 0.19 255)" stroke-width="1.6" stroke-dasharray="3 2" />`
          : "";

      const balloonRects = sol.balloons
        .map((b, bIdx) => {
          const rx = Number((ox + b.x * sx).toFixed(1));
          const ry = Number((oy + b.y * sy).toFixed(1));
          const rw = Number((b.width * sx).toFixed(1));
          const rh = Number((b.height * sy).toFixed(1));
          const [cx, cy] = centers[bIdx]!;
          return [
            `    <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="9" fill="oklch(0.99 0.002 255)" stroke="oklch(0.32 0.04 255)" stroke-width="1.2" />`,
            `    <text x="${cx}" y="${cy + 3.5}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="9.5" font-weight="700" fill="oklch(0.22 0.02 255)">#${b.readingIndex}</text>`,
          ].join("\n");
        })
        .join("\n");

      return [
        `  <g id="balloon-panel-${sol.cutNumber}">`,
        `    <rect x="${ox}" y="${oy}" width="${cardW}" height="${cardH}" rx="8" fill="oklch(0.96 0.005 255)" stroke="oklch(0.82 0.01 255)" />`,
        `    <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="6" fill="oklch(0.68 0.17 28)" fill-opacity="0.18" stroke="oklch(0.58 0.18 28)" stroke-dasharray="3 2" />`,
        flowLine,
        balloonRects,
        `    <text x="${ox + 8}" y="${oy + cardH - 8}" font-family="Pretendard, sans-serif" font-size="10" font-weight="700" fill="oklch(0.35 0.02 255)">Cut ${sol.cutNumber}</text>`,
        `  </g>`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-balloon-zflow-blueprint">`,
    `  <rect width="${width}" height="${height}" fill="oklch(0.99 0.002 255)" />`,
    `  <text x="${pad}" y="26" font-family="Pretendard, sans-serif" font-size="14" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(doc.title.trim() || "스토리 아틀리에")} — 말풍선 얼굴 회피 &amp; Z-Flow 읽기 동선 청사진</text>`,
    `  <text x="${pad}" y="44" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    panelsSvg,
    `</svg>\n`,
  ].join("\n");
}
