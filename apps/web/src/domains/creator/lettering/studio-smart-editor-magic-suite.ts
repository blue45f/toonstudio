/**
 * 말풍선, 스마트 캐릭터, 편집 가능한 컷 도형을 만드는 계산.
 *
 * - 아트보드 크기 9종과 페이지 수 상한
 * - 말풍선 모양 6종과 감정 7종, 말풍선 2~5개의 윤곽 합치기, SVG 내보내기
 * - 꼭짓점마다 둥글기를 정하는 다각형 컷
 * - 부품 16칸으로 나눈 2D 스마트 캐릭터의 기본값
 */

export type EdArtboardPresetId =
  | "Webtoon"
  | "Naver"
  | "Kakao"
  | "A4"
  | "A3"
  | "A2"
  | "SocialMedia"
  | "Presentation"
  | "Custom";

export interface EdArtboardPresetSpec {
  readonly id: EdArtboardPresetId;
  readonly labelKo: string;
  readonly widthPx: number;
  readonly heightPx: number;
}

export const ED_MAX_PAGES = 20;
export const ED_CUSTOM_ARTBOARD_LIMITS = {
  minWidthPx: 100,
  maxWidthPx: 4000,
  minHeightPx: 100,
  maxHeightPx: 30000,
} as const;

export const ED_ARTBOARD_PRESETS: readonly EdArtboardPresetSpec[] = [
  { id: "Webtoon", labelKo: "투닝 웹툰 표준 (700×2000)", widthPx: 700, heightPx: 2000 },
  { id: "Naver", labelKo: "네이버 웹툰 (690×2000)", widthPx: 690, heightPx: 2000 },
  { id: "Kakao", labelKo: "카카오페이지 웹툰 (720×2000)", widthPx: 720, heightPx: 2000 },
  { id: "A4", labelKo: "A4 인쇄 원고 (595×842)", widthPx: 595, heightPx: 842 },
  { id: "A3", labelKo: "A3 포스터 (842×1191)", widthPx: 842, heightPx: 1191 },
  { id: "A2", labelKo: "A2 대형 판형 (1191×1684)", widthPx: 1191, heightPx: 1684 },
  { id: "SocialMedia", labelKo: "소셜 미디어 카드뉴스 (1080×1080)", widthPx: 1080, heightPx: 1080 },
  { id: "Presentation", labelKo: "프레젠테이션 16:9 (1920×1080)", widthPx: 1920, heightPx: 1080 },
  { id: "Custom", labelKo: "사용자 정의 크기 (최대 4000×30000)", widthPx: 800, heightPx: 2400 },
] as const;

export type EdSpeechBubbleShapeType =
  | "Rectangle"
  | "Ellipse"
  | "Thought"
  | "Shout"
  | "SelfTalk"
  | "Squircle";

export type EdSpeechBubbleEmotionType =
  | "General"
  | "Daily"
  | "Serious"
  | "Action"
  | "Comedy"
  | "Fury"
  | "Custom";

export interface EdProceduralBubbleParams {
  readonly shapeType: EdSpeechBubbleShapeType;
  readonly emotionType: EdSpeechBubbleEmotionType;
  readonly width: number;
  readonly height: number;
  // Shout (burst)
  readonly numPoints: number; // default 24
  readonly sharpness: number; // default 2.2
  readonly radiusVariance: number; // 0..1
  readonly angleVariance: number; // 0..1
  // SelfTalk (sunburst)
  readonly normalSpacing: number; // default 6
  readonly innerRatio: number; // default 0.78
  readonly normalLength: number; // default 18
  readonly lengthVariance: number; // 0..1
  readonly taperWidth: number; // default 2
  // Thought (cloud)
  readonly numCurves: number; // default 14
  readonly convexity: number; // default 0.85
  // Squircle
  readonly exponent: number; // default 4
  // Tail
  readonly hasTail: boolean;
  readonly tailThickness: number; // 10..100 step 10
  readonly tailTipOffset: readonly [number, number];
}

export function clampCustomArtboardSize(
  widthPx: number,
  heightPx: number,
): { readonly widthPx: number; readonly heightPx: number; readonly clamped: boolean } {
  const safeW = Number.isFinite(widthPx) ? Math.round(widthPx) : 700;
  const safeH = Number.isFinite(heightPx) ? Math.round(heightPx) : 2000;
  const clampedW = Math.max(
    ED_CUSTOM_ARTBOARD_LIMITS.minWidthPx,
    Math.min(ED_CUSTOM_ARTBOARD_LIMITS.maxWidthPx, safeW),
  );
  const clampedH = Math.max(
    ED_CUSTOM_ARTBOARD_LIMITS.minHeightPx,
    Math.min(ED_CUSTOM_ARTBOARD_LIMITS.maxHeightPx, safeH),
  );
  return {
    widthPx: clampedW,
    heightPx: clampedH,
    clamped: clampedW !== safeW || clampedH !== safeH,
  };
}

function deterministicUnitSigned(index: number, salt: number): number {
  const s = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  const frac = s - Math.floor(s);
  return frac * 2 - 1;
}

export function createDefaultEdProceduralBubbleParams(
  shapeType: EdSpeechBubbleShapeType = "Ellipse",
  emotionType: EdSpeechBubbleEmotionType = "General",
): EdProceduralBubbleParams {
  return {
    shapeType,
    emotionType,
    width: 240,
    height: 140,
    numPoints: emotionType === "Fury" ? 36 : 24,
    sharpness: emotionType === "Action" || emotionType === "Fury" ? 3.0 : 2.0,
    radiusVariance: 0.15,
    angleVariance: 0.1,
    normalSpacing: 6,
    innerRatio: 0.78,
    normalLength: 18,
    lengthVariance: 0.12,
    taperWidth: 2,
    numCurves: 14,
    convexity: 0.85,
    exponent: 4,
    hasTail: shapeType !== "SelfTalk",
    tailThickness: 30,
    tailTipOffset: [-24, 92],
  };
}

/**
 * Generates deterministic SVG path geometry for all 6 Tooning Editor procedural speech bubble shapes.
 */
export function generateEdProceduralSpeechBubbleSvgPath(params: EdProceduralBubbleParams): {
  readonly bodyPathD: string;
  readonly tailPathD: string;
  readonly strokeDasharray?: string;
} {
  const cx = params.width / 2;
  const cy = params.height / 2;
  const rx = params.width / 2 - 8;
  const ry = params.height / 2 - 8;

  let bodyPathD: string;
  let strokeDasharray: string | undefined;

  switch (params.shapeType) {
    case "Rectangle": {
      const r = 12;
      bodyPathD = `M ${8 + r} 8 H ${params.width - 8 - r} Q ${params.width - 8} 8 ${params.width - 8} ${8 + r} V ${params.height - 8 - r} Q ${params.width - 8} ${params.height - 8} ${params.width - 8 - r} ${params.height - 8} H ${8 + r} Q 8 ${params.height - 8} 8 ${params.height - 8 - r} V ${8 + r} Q 8 8 ${8 + r} 8 Z`;
      break;
    }
    case "Squircle": {
      const n = Math.max(2, Math.min(10, params.exponent));
      const steps = 48;
      const pts: string[] = [];
      for (let i = 0; i < steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const x = cx + rx * Math.sign(cosT) * Math.pow(Math.abs(cosT), 2 / n);
        const y = cy + ry * Math.sign(sinT) * Math.pow(Math.abs(sinT), 2 / n);
        pts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
      }
      bodyPathD = `${pts.join(" ")} Z`;
      break;
    }
    case "Shout": {
      const count = Math.max(8, Math.min(60, Math.round(params.numPoints)));
      const innerScale = 1 / Math.max(1.2, params.sharpness * 0.65);
      const rVar = Math.max(0, Math.min(1, params.radiusVariance));
      const aVar = Math.max(0, Math.min(1, params.angleVariance));
      const stepAngle = (Math.PI * 2) / (count * 2);
      const pts: string[] = [];
      for (let i = 0; i < count * 2; i++) {
        const isSpike = i % 2 === 0;
        const baseAngle = i * stepAngle;
        const angleJitter = deterministicUnitSigned(i, 31) * stepAngle * 0.42 * aVar;
        const radiusJitter = 1 + deterministicUnitSigned(i, 73) * (isSpike ? 0.24 : 0.16) * rVar;
        const radX = (isSpike ? rx : rx * innerScale) * radiusJitter;
        const radY = (isSpike ? ry : ry * innerScale) * radiusJitter;
        const x = cx + radX * Math.cos(baseAngle + angleJitter);
        const y = cy + radY * Math.sin(baseAngle + angleJitter);
        pts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
      }
      bodyPathD = `${pts.join(" ")} Z`;
      break;
    }
    case "Thought": {
      const lobes = Math.max(6, Math.min(30, Math.round(params.numCurves)));
      const pts: string[] = [];
      for (let i = 0; i < lobes; i++) {
        const a1 = (i / lobes) * Math.PI * 2;
        const a2 = ((i + 1) / lobes) * Math.PI * 2;
        const aMid = (a1 + a2) / 2;
        const x1 = cx + rx * 0.85 * Math.cos(a1);
        const y1 = cy + ry * 0.85 * Math.sin(a1);
        const ctrlX = cx + rx * (0.85 + 0.2 * params.convexity) * Math.cos(aMid);
        const ctrlY = cy + ry * (0.85 + 0.2 * params.convexity) * Math.sin(aMid);
        const x2 = cx + rx * 0.85 * Math.cos(a2);
        const y2 = cy + ry * 0.85 * Math.sin(a2);
        if (i === 0) pts.push(`M ${x1.toFixed(1)} ${y1.toFixed(1)}`);
        pts.push(`Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
      }
      bodyPathD = `${pts.join(" ")} Z`;
      break;
    }
    case "SelfTalk": {
      strokeDasharray = `${Math.max(1, params.normalSpacing)} ${Math.max(2, params.taperWidth * 2)}`;
      const needles = Math.max(12, Math.min(48, Math.round(params.numPoints)));
      const innerRx = rx * Math.max(0.45, Math.min(0.95, params.innerRatio));
      const innerRy = ry * Math.max(0.45, Math.min(0.95, params.innerRatio));
      const lenVar = Math.max(0, Math.min(1, params.lengthVariance));
      const stepAngle = Math.PI * 2 / needles;
      const burstParts: string[] = [];
      for (let i = 0; i < needles; i++) {
        const theta = i * stepAngle;
        const spineLen = Math.max(0, params.normalLength) * (1 + deterministicUnitSigned(i, 19) * 0.35 * lenVar);
        const tangentSpeed = Math.hypot(innerRx * Math.sin(theta), innerRy * Math.cos(theta));
        const halfRootAngle = Math.min(stepAngle * 0.4, Math.max(0.25, params.taperWidth) / (2 * tangentSpeed));
        const rootX = innerRx * Math.cos(theta), rootY = innerRy * Math.sin(theta);
        const tipScale = 1 + spineLen / Math.hypot(rootX, rootY);
        const leftX = cx + innerRx * Math.cos(theta - halfRootAngle), leftY = cy + innerRy * Math.sin(theta - halfRootAngle);
        const rightX = cx + innerRx * Math.cos(theta + halfRootAngle), rightY = cy + innerRy * Math.sin(theta + halfRootAngle);
        // 가시를 본체의 닫힌 외곽에 이어 붙인다. 열린 선을 덧붙이면 합집합에서 사라진다.
        burstParts.push(`${i === 0 ? "M" : "L"} ${leftX.toFixed(2)} ${leftY.toFixed(2)} L ${(cx + rootX * tipScale).toFixed(2)} ${(cy + rootY * tipScale).toFixed(2)} L ${rightX.toFixed(2)} ${rightY.toFixed(2)}`);
      }
      bodyPathD = `${burstParts.join(" ")} Z`;
      break;
    }
    case "Ellipse":
    default: {
      bodyPathD = `M ${(cx - rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx + rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx - rx).toFixed(1)} ${cy.toFixed(1)} Z`;
      break;
    }
  }

  // 중심에서 tailTipOffset 방향 광선으로 외곽 윤곽 앵커 투영
  const clampedTailThickness = Math.max(10, Math.min(100, Math.round(params.tailThickness / 10) * 10));
  const tipX = cx + params.tailTipOffset[0];
  const tipY = cy + params.tailTipOffset[1];
  const rawDx = tipX - cx;
  const rawDy = tipY - cy;
  const rayDist = Math.hypot(rawDx, rawDy);
  const ux = rayDist > 1e-4 ? rawDx / rayDist : 0;
  const uy = rayDist > 1e-4 ? rawDy / rayDist : 1;

  let anchorX = cx + ux * rx;
  let anchorY = cy + uy * ry;
  if (params.shapeType === "Rectangle") {
    const tx = Math.abs(ux) > 1e-4 ? rx / Math.abs(ux) : Number.POSITIVE_INFINITY;
    const ty = Math.abs(uy) > 1e-4 ? ry / Math.abs(uy) : Number.POSITIVE_INFINITY;
    const t = Math.min(tx, ty);
    anchorX = cx + ux * t;
    anchorY = cy + uy * t;
  } else if (params.shapeType === "Squircle") {
    const n = Math.max(2, Math.min(10, params.exponent));
    const norm = Math.max(1e-4, Math.pow(Math.pow(Math.abs(ux) / rx, n) + Math.pow(Math.abs(uy) / ry, n), 1 / n));
    const t = 1 / norm;
    anchorX = cx + ux * t;
    anchorY = cy + uy * t;
  } else if (params.shapeType === "SelfTalk") {
    const innerRatio = Math.max(0.45, Math.min(0.95, params.innerRatio));
    anchorX = cx + ux * rx * innerRatio;
    anchorY = cy + uy * ry * innerRatio;
  }

  const halfBase = Math.min(Math.min(rx, ry) * 0.45, clampedTailThickness * 0.25);
  const rootX = anchorX - ux * 2;
  const rootY = anchorY - uy * 2;
  const perpX = -uy;
  const perpY = ux;
  const tailPathD = params.hasTail
    ? `M ${(rootX + perpX * halfBase).toFixed(1)} ${(rootY + perpY * halfBase).toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)} L ${(rootX - perpX * halfBase).toFixed(1)} ${(rootY - perpY * halfBase).toFixed(1)} Z`
    : "";

  return {
    bodyPathD,
    tailPathD,
    ...(strokeDasharray ? { strokeDasharray } : {}),
  };
}

function escapeXmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * 6+1 감정 말풍선을 투명 배경 또는 불투명 배경의 독립 SVG 문서로 생성한다.
 */
export function buildEdSpeechBubbleExportSvg(
  params: EdProceduralBubbleParams,
  options?: {
    readonly transparentBackground?: boolean;
    readonly fillHex?: string;
    readonly strokeHex?: string;
    readonly backgroundHex?: string;
    readonly dialogueText?: string;
  },
): string {
  const transparent = options?.transparentBackground ?? true;
  const fillHex = options?.fillHex ?? "#ffffff";
  const strokeHex = options?.strokeHex ?? "#18181b";
  const innerRatio = Math.max(0.45, Math.min(0.95, params.innerRatio));
  const maxSpine = params.shapeType === "SelfTalk"
    ? Math.max(0, params.normalLength) * (1 + 0.35 * Math.max(0, Math.min(1, params.lengthVariance))) : 0;
  const spineOutset = Math.max(0,
    (params.width / 2 - 8) * innerRatio + maxSpine - params.width / 2,
    (params.height / 2 - 8) * innerRatio + maxSpine - params.height / 2);
  const pad = Math.max(16, params.width * 0.12, params.height * 0.12, spineOutset + 4);
  const tipReachX = params.hasTail ? Math.max(0, Math.abs(params.tailTipOffset[0]) - params.width * 0.5 + 16) : 0;
  const tipReachBottom = params.hasTail ? Math.max(0, params.tailTipOffset[1] - params.height * 0.5 + 16) : 0;
  const tipReachTop = params.hasTail ? Math.max(0, -params.tailTipOffset[1] - params.height * 0.5 + 16) : 0;
  const vbX = -(pad + tipReachX);
  const vbY = -(pad + tipReachTop);
  const vbW = params.width + (pad + tipReachX) * 2;
  const vbH = params.height + pad * 2 + tipReachBottom + tipReachTop;
  const { bodyPathD, tailPathD, strokeDasharray } = generateEdProceduralSpeechBubbleSvgPath(params);
  const dashAttr = strokeDasharray ? ` stroke-dasharray="${strokeDasharray}"` : "";
  const bgRect = transparent
    ? ""
    : `<rect x="${vbX.toFixed(1)}" y="${vbY.toFixed(1)}" width="${vbW.toFixed(1)}" height="${vbH.toFixed(1)}" fill="${options?.backgroundHex ?? "#faf8f3"}" />`;
  const text = options?.dialogueText?.trim();
  const textNode = text
    ? `<text x="${(params.width / 2).toFixed(1)}" y="${(params.height / 2 + 6).toFixed(1)}" text-anchor="middle" font-family="Pretendard, Apple SD Gothic Neo, sans-serif" font-size="16" font-weight="600" fill="${strokeHex}">${escapeXmlText(text)}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}" width="${Math.round(vbW)}" height="${Math.round(vbH)}">${bgRect}<path d="${bodyPathD}" fill="${fillHex}" stroke="${strokeHex}" stroke-width="2.5" stroke-linejoin="round"${dashAttr} />${tailPathD ? `<path d="${tailPathD}" fill="${fillHex}" stroke="${strokeHex}" stroke-width="2.5" stroke-linejoin="round" />` : ""}${textNode}</svg>`;
}

/**
 * 투명 배경 지원 PNG/WebP 래스터 내보내기(SVG -> Canvas 2D -> Blob) 및 Vello 안전 검증.
 */
export async function exportEdSpeechBubbleAsset(
  params: EdProceduralBubbleParams,
  format: "svg" | "png" | "webp",
  options?: {
    readonly transparentBackground?: boolean;
    readonly dialogueText?: string;
    readonly scale?: number;
  },
): Promise<{ readonly blob: Blob; readonly mimeType: string; readonly safeSvgAuditPassed: boolean }> {
  const svgSource = buildEdSpeechBubbleExportSvg(params, options);
  const { exportSpeechBubbleSvgAsset } = await import("./speech-bubble-asset-export");
  return exportSpeechBubbleSvgAsset(svgSource, format, options?.scale);
}

/** 이 생성기가 만드는 절대 좌표 경로만 이동한다. 외부 SVG는 입력받지 않는다. */
function translateGeneratedBubblePath(path: string, x: number, y: number): string {
  const arity: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, Q: 4, A: 7, Z: 0 };
  return path.replace(/([MLHVQAZ])([^MLHVQAZ]*)/gu, (_match, command: string, source: string) => {
    const values = source.trim() ? source.trim().split(/[\s,]+/u).map(Number) : [];
    if (values.length !== arity[command] || values.some((value) => !Number.isFinite(value))) {
      throw new Error("생성한 말풍선의 경로를 이동할 수 없어요.");
    }
    const moved = values.map((value, index) => {
      if (command === "A") return value + (index === 5 ? x : index === 6 ? y : 0);
      if (command === "H") return value + x;
      if (command === "V") return value + y;
      return value + (index % 2 === 0 ? x : y);
    });
    return `${command} ${moved.map((value) => Number(value.toFixed(3))).join(" ")} `;
  }).trim();
}

/** 실제 위치를 반영해 2~5개 말풍선의 윤곽을 합집합으로 만든다. */
export async function mergeEdSpeechBubbles(
  bubbles: readonly { readonly id: string; readonly params: EdProceduralBubbleParams; readonly offsetX: number; readonly offsetY: number }[],
): Promise<{
  readonly merged: boolean;
  readonly reasonKo?: string;
  readonly compoundSvgPathD: string;
  readonly sourceBubbleIds: readonly string[];
}> {
  if (bubbles.length < 2 || bubbles.length > 5) {
    return {
      merged: false,
      reasonKo: "말풍선 병합(그룹 말풍선)은 2개 이상 5개 이하의 말풍선을 선택해야 실행돼요.",
      compoundSvgPathD: "",
      sourceBubbleIds: [],
    };
  }
  try {
    const paths = bubbles.flatMap((bubble) => {
      if (![bubble.offsetX, bubble.offsetY].every((value) => Number.isFinite(value) && Math.abs(value) <= 32768)) {
        throw new Error("말풍선 위치가 올바르지 않아요.");
      }
      const { bodyPathD, tailPathD } = generateEdProceduralSpeechBubbleSvgPath(bubble.params);
      return [bodyPathD, tailPathD].filter(Boolean)
        .map((path) => translateGeneratedBubblePath(path, bubble.offsetX, bubble.offsetY));
    });
    const { mergeBubbleChain } = await import("../drawing/studio-lineart-vectorizer");
    const result = await mergeBubbleChain(paths);
    if (!result.ok || !result.pathData.trim()) throw new Error(result.error || "말풍선을 연결하지 못했어요.");
    return { merged: true, compoundSvgPathD: result.pathData, sourceBubbleIds: bubbles.map((bubble) => bubble.id) };
  } catch (error) {
    return { merged: false, reasonKo: error instanceof Error ? error.message : "말풍선을 연결하지 못했어요.", compoundSvgPathD: "", sourceBubbleIds: [] };
  }
}

// Editable Polygon Cut (`editableCut`) with per-vertex corner radius
export interface EdPolygonCutVertex {
  readonly x: number;
  readonly y: number;
  readonly cornerRadius: number;
}

export function buildEdEditableCutSvgPath(vertices: readonly EdPolygonCutVertex[]): string {
  if (vertices.length < 3 || vertices.length > 128
    || vertices.some((vertex) => ![vertex.x, vertex.y, vertex.cornerRadius].every(Number.isFinite))) return "";
  const rounded = vertices.map((vertex, index) => {
    const previous = vertices[(index + vertices.length - 1) % vertices.length];
    const next = vertices[(index + 1) % vertices.length];
    if (!previous || !next) return null;
    const previousLength = Math.hypot(previous.x - vertex.x, previous.y - vertex.y);
    const nextLength = Math.hypot(next.x - vertex.x, next.y - vertex.y);
    if (previousLength < 0.001 || nextLength < 0.001) return null;
    const radius = Math.min(Math.max(0, vertex.cornerRadius), previousLength / 2, nextLength / 2);
    const startX = vertex.x + (previous.x - vertex.x) * radius / previousLength;
    const startY = vertex.y + (previous.y - vertex.y) * radius / previousLength;
    const endX = vertex.x + (next.x - vertex.x) * radius / nextLength;
    const endY = vertex.y + (next.y - vertex.y) * radius / nextLength;
    return { vertex, startX, startY, endX, endY, radius };
  });
  if (rounded.some((corner) => corner === null)) return "";
  return rounded.map((corner, index) => {
    if (!corner) return "";
    const { vertex, startX, startY, endX, endY, radius } = corner;
    const start = `${index === 0 ? "M" : "L"} ${startX.toFixed(2)} ${startY.toFixed(2)}`;
    return radius === 0 ? start : `${start} Q ${vertex.x.toFixed(2)} ${vertex.y.toFixed(2)} ${endX.toFixed(2)} ${endY.toFixed(2)}`;
  }).join(" ") + " Z";
}

// 16 SVG Part Slots for 2D Smart Character (`smart-character`)
export const ED_SMART_CHARACTER_PART_SLOTS = [
  "body",
  "left_arm",
  "left_hand",
  "right_arm",
  "right_hand",
  "leg",
  "face_shape",
  "face_expression",
  "front_hair",
  "back_hair",
  "glasses",
  "beard",
  "wrinkle",
  "face_effect",
  "accessary",
  "accessary_head",
] as const;

export type EdSmartCharacterPartSlot = (typeof ED_SMART_CHARACTER_PART_SLOTS)[number];

export interface EdSmartCharacterState {
  readonly characterSetId: string;
  readonly viewDirection: "front" | "side" | "back";
  readonly flipX: boolean;
  readonly flipY: boolean;
  readonly headAngleDeg: number; // -45..+45
  readonly bodyAngleDeg: number; // -45..+45
  readonly partPresets: Readonly<Record<EdSmartCharacterPartSlot, string>>;
  readonly partColorsHex: Readonly<Record<EdSmartCharacterPartSlot, string>>;
}

export function createDefaultEdSmartCharacterState(
  characterSetId = "tooning-smart-student",
): EdSmartCharacterState {
  const partPresets = {} as Record<EdSmartCharacterPartSlot, string>;
  const partColorsHex = {} as Record<EdSmartCharacterPartSlot, string>;
  for (const slot of ED_SMART_CHARACTER_PART_SLOTS) {
    partPresets[slot] = `${characterSetId}-${slot}-01`;
    partColorsHex[slot] = slot.includes("hair") ? "#1e293b" : "#f8fafc";
  }
  return {
    characterSetId,
    viewDirection: "front",
    flipX: false,
    flipY: false,
    headAngleDeg: 0,
    bodyAngleDeg: 0,
    partPresets,
    partColorsHex,
  };
}
