import { fnv1a64Hex } from "./svg-safety";

import type {
  BalloonLayoutItemInput, BalloonLayoutItemResult, BalloonLineBox, BalloonSafeZone,
  BalloonTailAnchor, BatchBalloonLayoutResult,
} from "./balloon-batch";

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function validateBalloonInputs(items: readonly BalloonLayoutItemInput[]): void {
  if (items.length > 1024) throw new RangeError("말풍선은 한 번에 1,024개까지 배치할 수 있어요.");
  const ids = new Set<string>();
  for (const item of items) {
    const numbers = [item.x, item.y, item.width, item.height, item.fontSize, item.minFontSize,
      item.maxFontSize, item.paddingPx, item.tailThickness, item.spikeDepthPx, item.squircleExponent,
      item.numPoints, ...(item.tailTarget ?? [])];
    if (!item.id.trim() || ids.has(item.id) || Array.from(item.text).length > 8192
      || numbers.some((value) => value !== undefined && !Number.isFinite(value))
      || item.width <= 0 || item.height <= 0 || item.width > 65536 || item.height > 65536
      || Math.abs(item.x) > 10_000_000 || Math.abs(item.y) > 10_000_000
      || item.tailTarget?.some((value) => Math.abs(value) > 10_000_000)
      || (item.numPoints !== undefined && (!Number.isInteger(item.numPoints) || item.numPoints < 0))) {
      throw new TypeError("말풍선 식별자·대사·위치·크기를 확인해 주세요.");
    }
    ids.add(item.id);
  }
}

function safeZone(item: BalloonLayoutItemInput): BalloonSafeZone {
  const w = Math.max(32, item.width);
  const h = Math.max(32, item.height);
  const pad = clamp(item.paddingPx ?? 14, 4, 48);
  const shape = item.shape ?? "ellipse";
  let rx = 0.76;
  let ry = 0.72;
  let extra = 0;
  if (shape === "rectangle" || shape === "caption") {
    rx = 1; ry = 1;
  } else if (shape === "squircle") {
    const fill = 0.76 + 0.14 * ((clamp(item.squircleExponent ?? 4, 2, 10) - 2) / 8);
    rx = fill; ry = fill;
  } else if (shape === "thought") {
    rx = 0.7; ry = 0.66; extra = Math.min(w, h) * 0.06;
  } else if (shape === "self-talk") {
    rx = 0.68; ry = 0.66; extra = clamp(item.spikeDepthPx ?? 16, 0, 32) * 0.5;
  } else if (shape === "shout") {
    rx = 0.64; ry = 0.6; extra = clamp(item.spikeDepthPx ?? 16, 4, 48) * 0.75;
  }
  const insetX = Math.max(4, Math.min(w * 0.38, w * (1 - rx) * 0.5 + pad + extra));
  const insetY = Math.max(4, Math.min(h * 0.38, h * (1 - ry) * 0.5 + pad + extra));
  return { x: item.x + insetX, y: item.y + insetY,
    width: Math.max(16, w - insetX * 2), height: Math.max(16, h - insetY * 2), insetX, insetY };
}

function bodyPath(item: BalloonLayoutItemInput): string {
  const w = Math.max(32, item.width), h = Math.max(32, item.height);
  const rx = w / 2, ry = h / 2, cx = item.x + rx, cy = item.y + ry;
  const fixed = (value: number) => value.toFixed(1);
  if (item.shape === "rectangle" || item.shape === "caption") {
    const r = Math.min(8, rx * 0.4, ry * 0.4);
    const x = item.x, y = item.y;
    return `M ${fixed(x + r)} ${fixed(y)} H ${fixed(x + w - r)} Q ${fixed(x + w)} ${fixed(y)} ${fixed(x + w)} ${fixed(y + r)} V ${fixed(y + h - r)} Q ${fixed(x + w)} ${fixed(y + h)} ${fixed(x + w - r)} ${fixed(y + h)} H ${fixed(x + r)} Q ${fixed(x)} ${fixed(y + h)} ${fixed(x)} ${fixed(y + h - r)} V ${fixed(y + r)} Q ${fixed(x)} ${fixed(y)} ${fixed(x + r)} ${fixed(y)} Z`;
  }
  if (item.shape === "squircle" || item.shape === "shout") {
    const count = item.shape === "squircle" ? 40 : Math.round(clamp(item.numPoints ?? 24, 8, 60)) * 2;
    const exponent = clamp(item.squircleExponent ?? 4, 2, 10);
    const inset = clamp(item.spikeDepthPx ?? 16, 4, 48);
    const points = Array.from({ length: count }, (_, index) => {
      const angle = index / count * Math.PI * 2;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const x = item.shape === "squircle"
        ? rx * Math.sign(cos) * Math.abs(cos) ** (2 / exponent)
        : (index % 2 ? Math.max(rx - inset, rx * 0.45) : rx) * cos;
      const y = item.shape === "squircle"
        ? ry * Math.sign(sin) * Math.abs(sin) ** (2 / exponent)
        : (index % 2 ? Math.max(ry - inset, ry * 0.45) : ry) * sin;
      return `${index ? "L" : "M"} ${fixed(cx + x)} ${fixed(cy + y)}`;
    });
    return `${points.join(" ")} Z`;
  }
  if (item.shape === "thought") {
    const count = Math.round(clamp(item.numPoints ?? 24, 8, 28));
    let path = `M ${fixed(cx + rx * 0.84)} ${fixed(cy)} `;
    for (let index = 0; index < count; index += 1) {
      const end = (index + 1) / count * Math.PI * 2;
      const mid = (index + 0.5) / count * Math.PI * 2;
      path += `Q ${fixed(cx + rx * 1.03 * Math.cos(mid))} ${fixed(cy + ry * 1.03 * Math.sin(mid))} ${fixed(cx + rx * 0.84 * Math.cos(end))} ${fixed(cy + ry * 0.84 * Math.sin(end))} `;
    }
    return `${path}Z`;
  }
  return `M ${fixed(cx - rx)} ${fixed(cy)} A ${fixed(rx)} ${fixed(ry)} 0 1 0 ${fixed(cx + rx)} ${fixed(cy)} A ${fixed(rx)} ${fixed(ry)} 0 1 0 ${fixed(cx - rx)} ${fixed(cy)} Z`;
}

function tailAnchor(item: BalloonLayoutItemInput, tip: readonly [number, number]): BalloonTailAnchor {
  const rx = Math.max(32, item.width) / 2, ry = Math.max(32, item.height) / 2;
  const cx = item.x + rx, cy = item.y + ry;
  let dx = tip[0] - cx, dy = tip[1] - cy;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-4) { dx = 0; dy = 1; } else { dx /= distance; dy /= distance; }
  let ax: number, ay: number;
  if (item.shape === "rectangle" || item.shape === "caption") {
    const t = Math.min(Math.abs(dx) > 1e-5 ? rx / Math.abs(dx) : Infinity,
      Math.abs(dy) > 1e-5 ? ry / Math.abs(dy) : Infinity);
    ax = cx + dx * t; ay = cy + dy * t;
  } else if (item.shape === "squircle") {
    const n = clamp(item.squircleExponent ?? 4, 2, 10);
    const t = 1 / Math.max(1e-5, ((Math.abs(dx) / rx) ** n + (Math.abs(dy) / ry) ** n) ** (1 / n));
    ax = cx + dx * t; ay = cy + dy * t;
  } else if (item.shape === "shout") {
    const inset = clamp(item.spikeDepthPx ?? 16, 4, 48) * 0.45;
    const angle = Math.atan2(dy, dx);
    ax = cx + Math.max(12, rx - inset) * Math.cos(angle);
    ay = cy + Math.max(12, ry - inset) * Math.sin(angle);
  } else {
    const t = 1 / Math.hypot(dx / rx, dy / ry);
    ax = cx + dx * t; ay = cy + dy * t;
  }
  const half = clamp(item.tailThickness ?? 30, 10, 100) * 0.5;
  const rootX = ax - dx * 2, rootY = ay - dy * 2;
  const baseLeft: readonly [number, number] = [rootX - dy * half, rootY + dx * half];
  const baseRight: readonly [number, number] = [rootX + dy * half, rootY - dx * half];
  return { contourAnchor: [ax, ay], baseLeft, baseRight, tip,
    svgPathD: `M ${baseLeft[0].toFixed(1)} ${baseLeft[1].toFixed(1)} L ${tip[0].toFixed(1)} ${tip[1].toFixed(1)} L ${baseRight[0].toFixed(1)} ${baseRight[1].toFixed(1)} Z` };
}

function advance(character: string, size: number): number {
  if (character === " " || character === "\t") return size * 0.34;
  if (/^[a-z0-9]$/iu.test(character)) return size * 0.58;
  return (character.codePointAt(0) ?? 128) < 128 ? size * 0.48 : size * 0.96;
}

function measure(text: string, zone: BalloonSafeZone, size: number, vertical: boolean) {
  const lines: BalloonLineBox[] = [];
  if (vertical) {
    const cell = size * 1.08, column = size * 1.35;
    const rows = Math.max(1, Math.floor(zone.height / cell));
    const columns = text.split("\n").flatMap((paragraph) => {
      const characters = Array.from(paragraph);
      return Array.from({ length: Math.max(1, Math.ceil(characters.length / rows)) },
        (_, index) => characters.slice(index * rows, (index + 1) * rows).join(""));
    });
    const width = columns.length * column;
    const height = Math.max(0, ...columns.map((value) => Array.from(value).length * cell));
    const right = zone.x + zone.width - Math.max(0, zone.width - width) / 2;
    columns.forEach((value, index) => lines.push({
      text: value, x: right - (index + 1) * column, y: zone.y,
      width: column, height: Array.from(value).length * cell,
    }));
    return { lines, width, height, columns: columns.length };
  }
  const wrapped: { text: string; width: number }[] = [];
  for (const paragraph of text.split("\n")) {
    let value = "", width = 0;
    if (!paragraph) { wrapped.push({ text: "", width: 0 }); continue; }
    for (const character of paragraph) {
      const next = advance(character, size);
      if (value && width + next > zone.width) {
        wrapped.push({ text: value.trimEnd(), width });
        value = ""; width = 0;
        if (character === " ") continue;
      }
      value += character; width += next;
    }
    if (value) wrapped.push({ text: value.trimEnd(), width });
  }
  const lineHeight = size * 1.32, height = wrapped.length * lineHeight;
  const width = Math.max(0, ...wrapped.map((line) => line.width));
  const top = zone.y + Math.max(0, zone.height - height) / 2;
  wrapped.forEach((line, index) => lines.push({
    text: line.text, x: zone.x + Math.max(0, zone.width - line.width) / 2,
    y: top + index * lineHeight, width: line.width, height: lineHeight,
  }));
  return { lines, width, height, columns: 1 };
}

/** 폰트가 없는 명시적 미리보기. 실제 폰트 셰이핑을 수행했다는 표시를 반환하지 않는다. */
export function layoutBalloonPreview(inputs: readonly BalloonLayoutItemInput[]): BatchBalloonLayoutResult {
  const items = inputs.map((input): BalloonLayoutItemResult => {
    const zone = safeZone(input), vertical = input.writingMode === "vertical";
    const min = clamp(input.minFontSize ?? 10, 6, 48);
    const max = clamp(input.maxFontSize ?? 48, min, 96);
    let size = clamp(input.fontSize ?? 18, min, max);
    let measured = measure(input.text, zone, size, vertical);
    const overflows = () => measured.width > zone.width + 0.5 || measured.height > zone.height + 0.5;
    while (overflows() && size > min + 0.25) {
      size = Math.max(min, size - 1);
      measured = measure(input.text, zone, size, vertical);
    }
    const result: BalloonLayoutItemResult = {
      id: input.id, shape: input.shape ?? "ellipse", writingMode: input.writingMode ?? "horizontal",
      safeZone: zone, fittedFontSize: size, lineCount: measured.lines.length,
      columnCount: measured.columns, glyphCount: Array.from(input.text).filter((value) => !/\s/u.test(value)).length,
      measuredWidth: measured.width, measuredHeight: measured.height, overflowed: overflows(),
      lines: measured.lines, tailAnchor: input.tailTarget ? tailAnchor(input, input.tailTarget) : null,
      bodySvgPathD: bodyPath(input), itemSnapshotHashHex: "",
    };
    return { ...result, itemSnapshotHashHex: fnv1a64Hex(JSON.stringify(result)) };
  });
  return {
    items,
    profile: {
      totalItems: items.length, horizontalCount: items.filter((item) => item.writingMode === "horizontal").length,
      verticalCount: items.filter((item) => item.writingMode === "vertical").length,
      overflowedCount: items.filter((item) => item.overflowed).length,
      totalLines: items.reduce((sum, item) => sum + item.lineCount, 0),
      totalGlyphs: items.reduce((sum, item) => sum + item.glyphCount, 0),
      elapsedUs: 0, usedFontShaper: false,
    },
    batchSnapshotHashHex: fnv1a64Hex(items.map((item) => item.itemSnapshotHashHex).join("|")),
  };
}
