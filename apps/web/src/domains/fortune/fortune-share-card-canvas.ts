import { charHue } from "./fortune-theme";
import { getTarotVisual } from "./tarot-visuals";

import type { FortuneResult, FortuneTab } from "./FortunePage";

import { resolveAssetUrl } from "@/shared/catalog/catalog-static";

/**
 * 운세 공유 포스터 카드를 외부 DOM 캡처 라이브러리 없이 Canvas 2D로 직접 그린다.
 * `skipFonts: true`로 시스템 폰트 렌더를 쓰던 기존 동작을 그대로 유지하면서
 * Chrome·Safari 어디서나 foreignObject 제약과 CORS 오염 없이 3배 해상도 PNG를 만든다.
 */

export interface FortuneShareCardCanvasCharacter {
  id: string;
  name: string;
  origin: string;
  avatarUrl: string;
}

export interface RenderFortuneShareCardOptions {
  result: FortuneResult;
  character: FortuneShareCardCanvasCharacter;
  tab: FortuneTab;
  dateLabel: string;
  cardElement?: HTMLElement | null;
  pixelRatio?: number;
  cacheBust?: boolean;
}

const CARD_WIDTH = 380;
const CARD_PADDING = 22;
const INNER_WIDTH = CARD_WIDTH - CARD_PADDING * 2;
const CARD_RADIUS = 24;
const FONT_FAMILY = "Pretendard, system-ui, -apple-system, sans-serif";
const ELEMENT_KO: Record<string, string> = { wood: "목", fire: "화", earth: "토", metal: "금", water: "수" };
const TAB_LABEL: Record<FortuneTab, string> = {
  today: "오늘의 운세",
  monthly: "이달의 운세",
  yearly: "올해의 운세",
  zodiac: "별자리 운세",
  saju: "사주팔자",
  compatibility: "인연 궁합",
  tarot: "오늘의 타로",
  prescription: "독서 처방",
};

function clampChannel(value: number): number {
  const gamma = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, gamma)) * 255);
}

/** 구형 Canvas 2D·jsdom 구현까지 호환되도록 OKLCH 색상을 sRGB rgba()로 변환한다. */
export function oklchToRgba(lightness: number, chroma: number, hueDeg: number, alpha = 1): string {
  const rad = (hueDeg * Math.PI) / 180;
  const a = chroma * Math.cos(rad);
  const b = chroma * Math.sin(rad);

  const l_ = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = lightness - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = clampChannel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clampChannel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clampChannel(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
  return alpha >= 1 ? `rgb(${r}, ${g}, ${bl})` : `rgba(${r}, ${g}, ${bl}, ${alpha})`;
}

function highlightLine(result: FortuneResult): string {
  const lines = result.panels?.flatMap((panel) => panel.lines) ?? [];
  const spoken = lines.find((line) => line.text && line.speaker) ?? lines.find((line) => line.text);
  return spoken?.text ?? "";
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function sliceCodePoints(text: string, maxLength: number): string {
  const points = Array.from(text);
  return points.length > maxLength ? `${points.slice(0, maxLength).join("")}…` : text;
}

function firstCodePoint(text: string): string {
  return Array.from(text)[0] ?? "?";
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "…";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const points = Array.from(text);
  while (points.length > 0 && ctx.measureText(`${points.join("")}…`).width > maxWidth) {
    points.pop();
  }
  return `${points.join("")}…`;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  const lines: string[] = [];
  let current = "";
  for (const char of normalized) {
    if (char === "\n") {
      lines.push(current);
      current = "";
      continue;
    }
    const next = current + char;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current.trimEnd());
      current = char === " " ? "" : char;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current.trimEnd());
  return lines;
}

function withCacheBust(url: string, cacheBust: boolean): string {
  if (!cacheBust || /^(?:data|blob):/iu.test(url)) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}_cb=${Date.now()}`;
}

const IMAGE_LOAD_TIMEOUT_MS = 6_000;

function loadImage(src: string, crossOrigin = false, timeoutMs = IMAGE_LOAD_TIMEOUT_MS): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };
    const timer = window.setTimeout(() => {
      img.src = "";
      finish(null);
    }, timeoutMs);
    if (crossOrigin) img.crossOrigin = "anonymous";
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

function sanitizeSvgTree(root: SVGElement, strokeColor: string): void {
  for (const dangerous of Array.from(root.querySelectorAll("script, foreignObject, iframe, object, embed"))) {
    dangerous.remove();
  }
  for (const node of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) {
        node.removeAttribute(attr.name);
        continue;
      }
      if ((name === "href" || name === "xlink:href") && !attr.value.trim().startsWith("#")) {
        node.removeAttribute(attr.name);
        continue;
      }
      if ((name === "stroke" || name === "fill") && attr.value.trim() === "currentColor") {
        node.setAttribute(attr.name, strokeColor);
      }
    }
  }
}

export function serializeSvgMotif(svg: Element, strokeColor: string, size: number): string | null {
  try {
    const clone = svg.cloneNode(true) as SVGElement;
    sanitizeSvgTree(clone, strokeColor);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(size));
    clone.setAttribute("height", String(size));
    clone.setAttribute("stroke", strokeColor);
    const serialized = new XMLSerializer().serializeToString(clone);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
  } catch {
    return null;
  }
}

interface DrawContext {
  ctx: CanvasRenderingContext2D;
  accent: string;
  accentBorder: string;
  ink: string;
  sub: string;
  avatar: HTMLImageElement | null;
  motifs: Array<HTMLImageElement | null>;
}

function setFont(ctx: CanvasRenderingContext2D, weight: number, size: number): void {
  ctx.font = `${weight} ${size}px ${FONT_FAMILY}`;
}

function drawCardHero(dc: DrawContext, result: FortuneResult, tab: FortuneTab, startY: number, dryRun: boolean): number {
  const { ctx, accent, ink, sub, motifs } = dc;
  let y = startY;

  if (tab === "today" && result.today) {
    const t = result.today;
    setFont(ctx, 900, 52);
    const scoreText = String(t.score);
    const scoreWidth = ctx.measureText(scoreText).width;
    if (!dryRun) {
      ctx.fillStyle = accent;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(scoreText, CARD_PADDING, y + 46);
      ctx.fillStyle = ink;
      setFont(ctx, 700, 16);
      const unitWidth = ctx.measureText("점").width;
      ctx.fillText("점", CARD_PADDING + scoreWidth + 8, y + 46);
      if (result.iljin?.themeName) {
        ctx.fillStyle = sub;
        setFont(ctx, 700, 12);
        const maxThemeWidth = Math.max(0, INNER_WIDTH - (scoreWidth + 8 + unitWidth + 10));
        ctx.textAlign = "right";
        ctx.fillText(truncateText(ctx, result.iljin.themeName, maxThemeWidth), CARD_WIDTH - CARD_PADDING, y + 46);
        ctx.textAlign = "left";
      }
    }
    y += 64;
    const chips: Array<[string, string | number]> = [
      ["행운 컬러", t.color],
      ["행운 방향", t.direction],
      ["행운 시간", t.time],
      ["행운 숫자", t.luckyNumber],
    ];
    const gap = 7;
    const chipW = (INNER_WIDTH - gap) / 2;
    const chipH = 52;
    if (!dryRun) {
      chips.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const cx = CARD_PADDING + col * (chipW + gap);
        const cy = y + row * (chipH + gap);
        roundRectPath(ctx, cx, cy, chipW, chipH, 11);
        ctx.fillStyle = oklchToRgba(0.14, 0.01, 60, 0.55);
        ctx.fill();
        ctx.textBaseline = "top";
        ctx.fillStyle = accent;
        setFont(ctx, 700, 11);
        ctx.fillText(label, cx + 10, cy + 8);
        ctx.fillStyle = ink;
        setFont(ctx, 800, 14);
        ctx.fillText(truncateText(ctx, String(value), chipW - 20), cx + 10, cy + 26);
      });
    }
    return y + chipH * 2 + gap;
  }

  if (tab === "saju" && result.saju) {
    const dp = result.saju.dayPillar;
    const a = result.analysis;
    const r = result.saju.elementsRatio;
    setFont(ctx, 900, 34);
    const pillar = `${dp.kanKorean}${dp.jiKorean}`;
    const pillarWidth = ctx.measureText(pillar).width;
    if (!dryRun) {
      ctx.fillStyle = accent;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(pillar, CARD_PADDING, y + 32);
      ctx.fillStyle = sub;
      setFont(ctx, 400, 12);
      const unitWidth = ctx.measureText("일주").width;
      ctx.fillText("일주", CARD_PADDING + pillarWidth + 10, y + 32);
      if (a) {
        setFont(ctx, 700, 12);
        const analysisLabel = `${a.strength} · 용신 ${ELEMENT_KO[a.usefulElementEn] ?? a.usefulElement}`;
        const maxAnalysisWidth = Math.max(0, INNER_WIDTH - (pillarWidth + 10 + unitWidth + 10));
        ctx.textAlign = "right";
        ctx.fillText(truncateText(ctx, analysisLabel, maxAnalysisWidth), CARD_WIDTH - CARD_PADDING, y + 32);
        ctx.textAlign = "left";
      }
    }
    y += 42;
    if (a?.personality) {
      setFont(ctx, 400, 12.5);
      const pLines = wrapText(ctx, a.personality, INNER_WIDTH);
      if (!dryRun) {
        ctx.fillStyle = ink;
        ctx.textBaseline = "top";
        pLines.forEach((line, idx) => ctx.fillText(line, CARD_PADDING, y + idx * 19));
      }
      y += pLines.length * 19 + 10;
    } else {
      y += 6;
    }
    const bars: Array<[string, number, number]> = [
      ["목", r.wood, 150],
      ["화", r.fire, 25],
      ["토", r.earth, 70],
      ["금", r.metal, 250],
      ["수", r.water, 230],
    ];
    const barSlotW = (INNER_WIDTH - 20) / 5;
    if (!dryRun) {
      bars.forEach(([name, val, h], idx) => {
        const centerX = CARD_PADDING + idx * (barSlotW + 5) + barSlotW / 2;
        const barH = (Math.max(8, Math.min(100, val)) / 100) * 44;
        roundRectPath(ctx, centerX - 7, y + (44 - barH), 14, barH, 3);
        ctx.fillStyle = oklchToRgba(0.7, 0.15, h);
        ctx.fill();
        ctx.fillStyle = sub;
        setFont(ctx, 400, 11);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(`${name} ${val}`, centerX, y + 48);
        ctx.textAlign = "left";
      });
    }
    return y + 64;
  }

  if (tab === "tarot" && result.cards && result.cards.length === 3) {
    const gap = 8;
    const cardW = (INNER_WIDTH - gap * 2) / 3;
    if (!dryRun) {
      result.cards.forEach((card, idx) => {
        const v = getTarotVisual(card.id);
        const cardAccent = oklchToRgba(0.82, 0.13, v.hue);
        const cx = CARD_PADDING + idx * (cardW + gap);
        ctx.fillStyle = accent;
        setFont(ctx, 800, 11);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(card.position ?? "", cx + cardW / 2, y);

        const faceY = y + 18;
        const grad = ctx.createLinearGradient(cx, faceY, cx + cardW, faceY + 132);
        grad.addColorStop(0, oklchToRgba(0.42, 0.13, v.hue));
        grad.addColorStop(1, oklchToRgba(0.18, 0.05, v.hue));
        roundRectPath(ctx, cx, faceY, cardW, 132, 11);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = cardAccent;
        ctx.stroke();

        ctx.fillStyle = cardAccent;
        setFont(ctx, 800, 11);
        ctx.fillText(truncateText(ctx, v.roman, cardW - 12), cx + cardW / 2, faceY + 22);
        const motif = motifs[idx];
        if (motif) {
          ctx.save();
          ctx.translate(cx + cardW / 2, faceY + 56);
          if (card.type === "reversed") ctx.rotate(Math.PI);
          ctx.drawImage(motif, -15, -15, 30, 30);
          ctx.restore();
        }
        ctx.fillStyle = ink;
        setFont(ctx, 800, 11);
        ctx.fillText(truncateText(ctx, card.name, cardW - 10), cx + cardW / 2, faceY + 80);
        ctx.fillStyle = sub;
        setFont(ctx, 400, 11);
        ctx.fillText(card.type === "reversed" ? "역" : "정", cx + cardW / 2, faceY + 98);
        ctx.textAlign = "left";
      });
    }
    return y + 150;
  }

  if (tab === "tarot" && result.card) {
    const v = getTarotVisual(result.card.id);
    const cardAccent = oklchToRgba(0.82, 0.13, v.hue);
    if (!dryRun) {
      const grad = ctx.createLinearGradient(CARD_PADDING, y, CARD_PADDING + 84, y + 126);
      grad.addColorStop(0, oklchToRgba(0.42, 0.13, v.hue));
      grad.addColorStop(1, oklchToRgba(0.18, 0.05, v.hue));
      roundRectPath(ctx, CARD_PADDING, y, 84, 126, 12);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = cardAccent;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = cardAccent;
      setFont(ctx, 800, 11);
      ctx.fillText(truncateText(ctx, v.roman, 72), CARD_PADDING + 42, y + 20);
      const motif = motifs[0];
      if (motif) {
        ctx.save();
        ctx.translate(CARD_PADDING + 42, y + 58);
        if (result.card.type === "reversed") ctx.rotate(Math.PI);
        ctx.drawImage(motif, -18, -18, 36, 36);
        ctx.restore();
      }
      ctx.fillStyle = ink;
      setFont(ctx, 800, 13);
      ctx.fillText(truncateText(ctx, result.card.name, 74), CARD_PADDING + 42, y + 86);
      ctx.textAlign = "left";
    }

    const rx = CARD_PADDING + 98;
    if (!dryRun) {
      ctx.fillStyle = cardAccent;
      setFont(ctx, 700, 12);
      ctx.fillText(
        truncateText(ctx, `${result.card.type === "reversed" ? "역방향" : "정방향"} · ${result.card.nameEn}`, INNER_WIDTH - 98),
        rx,
        y + 32,
      );
    }

    let chipX = rx;
    let chipY = y + 58;
    const keywords = result.card.keywords.slice(0, 3);
    setFont(ctx, 400, 11);
    for (const keyword of keywords) {
      const label = `#${keyword}`;
      const pillW = Math.min(INNER_WIDTH - 98, ctx.measureText(label).width + 16);
      if (chipX + pillW > CARD_WIDTH - CARD_PADDING && chipX > rx) {
        chipX = rx;
        chipY += 26;
      }
      if (!dryRun) {
        roundRectPath(ctx, chipX, chipY, pillW, 21, 999);
        ctx.fillStyle = oklchToRgba(0.14, 0.01, 60, 0.6);
        ctx.fill();
        ctx.fillStyle = ink;
        ctx.fillText(truncateText(ctx, label, pillW - 12), chipX + 8, chipY + 4);
      }
      chipX += pillW + 5;
    }
    return Math.max(y + 126, keywords.length > 0 ? chipY + 21 : y + 126);
  }

  if (tab === "compatibility" && result.compat) {
    const c = result.compat;
    if (!dryRun) {
      setFont(ctx, 900, 48);
      const scoreText = String(c.score);
      const scoreW = ctx.measureText(scoreText).width;
      ctx.fillStyle = accent;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(scoreText, CARD_PADDING, y + 42);
      setFont(ctx, 800, 18);
      const pctWidth = ctx.measureText("%").width;
      ctx.fillText("%", CARD_PADDING + scoreW + 8, y + 42);
      ctx.fillStyle = ink;
      setFont(ctx, 700, 14);
      const maxGradeWidth = Math.max(0, INNER_WIDTH - (scoreW + 8 + pctWidth + 10));
      ctx.textAlign = "right";
      ctx.fillText(truncateText(ctx, c.grade, maxGradeWidth), CARD_WIDTH - CARD_PADDING, y + 42);
      ctx.textAlign = "left";
    }
    y += 52;
    if (result.mySaju && result.partnerSaju) {
      if (!dryRun) {
        ctx.fillStyle = sub;
        setFont(ctx, 400, 12);
        ctx.textBaseline = "top";
        ctx.fillText(
          `나 ${result.mySaju.dayPillar.kanKorean}${result.mySaju.dayPillar.jiKorean} · 상대 ${result.partnerSaju.dayPillar.kanKorean}${result.partnerSaju.dayPillar.jiKorean}`,
          CARD_PADDING,
          y,
        );
      }
      y += 22;
    }
    if (c.factors[0]) {
      setFont(ctx, 400, 12);
      const lines = wrapText(ctx, c.factors[0], INNER_WIDTH);
      if (!dryRun) {
        ctx.fillStyle = ink;
        ctx.textBaseline = "top";
        lines.forEach((line, idx) => ctx.fillText(line, CARD_PADDING, y + idx * 18));
      }
      y += lines.length * 18;
    }
    return y;
  }

  if (tab === "zodiac" && result.zodiac) {
    const z = result.zodiac;
    if (!dryRun) {
      ctx.save();
      ctx.shadowColor = accent;
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = ink;
      setFont(ctx, 400, 52);
      ctx.textBaseline = "top";
      ctx.fillText(z.glyph, CARD_PADDING, y + 6);
      ctx.restore();

      const rx = CARD_PADDING + 68;
      ctx.fillStyle = accent;
      setFont(ctx, 900, 38);
      ctx.textBaseline = "alphabetic";
      const sw = ctx.measureText(String(z.score)).width;
      ctx.fillText(String(z.score), rx, y + 36);
      ctx.fillStyle = ink;
      setFont(ctx, 700, 14);
      ctx.fillText("점", rx + sw + 6, y + 36);
      ctx.textBaseline = "top";
      setFont(ctx, 700, 13);
      ctx.fillText(`${z.ko} · ${z.element}의 별자리`, rx, y + 42);
      ctx.fillStyle = sub;
      setFont(ctx, 400, 11);
      ctx.fillText(truncateText(ctx, `#${z.traits.join(" #")}`, CARD_WIDTH - CARD_PADDING - rx), rx, y + 61);
    }
    return y + 78;
  }

  if (tab === "prescription") {
    const shown = `“${sliceCodePoints(result.query ?? "", 60)}”`;
    setFont(ctx, 400, 13.5);
    const lines = wrapText(ctx, shown, INNER_WIDTH);
    if (!dryRun) {
      ctx.fillStyle = accent;
      setFont(ctx, 700, 11);
      ctx.textBaseline = "top";
      ctx.fillText("진단된 고민", CARD_PADDING, y);
      ctx.fillStyle = ink;
      setFont(ctx, 400, 13.5);
      lines.forEach((line, idx) => ctx.fillText(line, CARD_PADDING, y + 18 + idx * 20));
      ctx.fillStyle = sub;
      setFont(ctx, 400, 12);
      ctx.fillText(`마음을 어루만질 ${result.recommendations.length}권을 처방했어요.`, CARD_PADDING, y + 26 + lines.length * 20);
    }
    return y + 44 + lines.length * 20;
  }

  return y;
}

function drawPoster(dc: DrawContext, options: RenderFortuneShareCardOptions, dryRun: boolean): number {
  const { ctx, accent, accentBorder, ink, sub, avatar } = dc;
  const { result, character, tab, dateLabel } = options;

  let y = CARD_PADDING;

  if (!dryRun) {
    ctx.textBaseline = "middle";
    ctx.fillStyle = accent;
    setFont(ctx, 800, 12);
    ctx.fillText("✦ TOONSTUDIO", CARD_PADDING, y + 10);

    const badge = TAB_LABEL[tab];
    setFont(ctx, 700, 11);
    const badgeW = ctx.measureText(badge).width + 20;
    const badgeX = CARD_WIDTH - CARD_PADDING - badgeW;
    roundRectPath(ctx, badgeX, y, badgeW, 21, 999);
    ctx.fillStyle = oklchToRgba(0.12, 0.01, 60, 0.6);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = accentBorder;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.textAlign = "center";
    ctx.fillText(badge, badgeX + badgeW / 2, y + 10.5);
    ctx.textAlign = "left";
  }
  y += 35;

  if (!dryRun) {
    const cx = CARD_PADDING + 27;
    const cy = y + 27;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = oklchToRgba(0.2, 0.02, 60);
    ctx.fillRect(CARD_PADDING, y, 54, 54);
    if (avatar && avatar.naturalWidth > 0 && avatar.naturalHeight > 0) {
      // Match the DOM preview's object-fit: cover without distorting portraits.
      const cropSide = Math.min(avatar.naturalWidth, avatar.naturalHeight);
      const cropX = (avatar.naturalWidth - cropSide) / 2;
      const cropY = (avatar.naturalHeight - cropSide) / 2;
      ctx.drawImage(avatar, cropX, cropY, cropSide, cropSide, CARD_PADDING, y, 54, 54);
    } else if (character.name) {
      ctx.fillStyle = accent;
      setFont(ctx, 800, 20);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(firstCodePoint(character.name), cx, cy);
      ctx.textAlign = "left";
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.stroke();

    ctx.textBaseline = "top";
    ctx.fillStyle = ink;
    setFont(ctx, 800, 17);
    ctx.fillText(truncateText(ctx, character.name, INNER_WIDTH - 66), CARD_PADDING + 66, y + 9);
    ctx.fillStyle = sub;
    setFont(ctx, 400, 11);
    ctx.fillText(truncateText(ctx, `《${character.origin}》가 전하는 운세`, INNER_WIDTH - 66), CARD_PADDING + 66, y + 32);
  }
  y += 70;

  y = drawCardHero(dc, result, tab, y, dryRun);

  const quote = highlightLine(result);
  if (quote) {
    y += 14;
    const shownQuote = `“${sliceCodePoints(quote, 70)}”`;
    setFont(ctx, 600, 13.5);
    const quoteLines = wrapText(ctx, shownQuote, INNER_WIDTH - 28);
    const boxH = 22 + quoteLines.length * 20;
    if (!dryRun) {
      roundRectPath(ctx, CARD_PADDING, y, INNER_WIDTH, boxH, 14);
      ctx.fillStyle = oklchToRgba(0.94, 0.018, 85);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = oklchToRgba(0.2, 0.02, 60);
      ctx.stroke();
      ctx.fillStyle = oklchToRgba(0.24, 0.02, 60);
      ctx.textBaseline = "top";
      quoteLines.forEach((line, idx) => ctx.fillText(line, CARD_PADDING + 14, y + 11 + idx * 20));
    }
    y += boxH;
  }

  const recommendations = result.recommendations.slice(0, 3);
  if (recommendations.length > 0) {
    y += 14;
    if (!dryRun) {
      ctx.fillStyle = accent;
      setFont(ctx, 700, 11);
      ctx.textBaseline = "top";
      ctx.fillText("행운의 작품", CARD_PADDING, y);
    }
    y += 20;
    recommendations.forEach((item, index) => {
      if (!dryRun) {
        ctx.textBaseline = "top";
        ctx.fillStyle = accent;
        setFont(ctx, 800, 12.5);
        ctx.fillText(String(index + 1), CARD_PADDING, y);
        ctx.fillStyle = ink;
        setFont(ctx, 600, 12.5);
        ctx.fillText(truncateText(ctx, item.title, INNER_WIDTH - 21), CARD_PADDING + 21, y);
      }
      y += 21;
    });
  }

  y += 16;
  if (!dryRun) {
    ctx.strokeStyle = oklchToRgba(0.5, 0.02, 70, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(CARD_PADDING, y);
    ctx.lineTo(CARD_WIDTH - CARD_PADDING, y);
    ctx.stroke();

    ctx.textBaseline = "top";
    const footerUrl = "www.toonstudio.cloud/fortune";
    setFont(ctx, 700, 11);
    const urlText = truncateText(ctx, footerUrl, INNER_WIDTH * 0.6);
    const urlWidth = ctx.measureText(urlText).width;
    ctx.fillStyle = sub;
    setFont(ctx, 400, 11);
    ctx.fillText(truncateText(ctx, dateLabel, Math.max(0, INNER_WIDTH - urlWidth - 10)), CARD_PADDING, y + 12);
    ctx.fillStyle = accent;
    setFont(ctx, 700, 11);
    ctx.textAlign = "right";
    ctx.fillText(urlText, CARD_WIDTH - CARD_PADDING, y + 12);
    ctx.textAlign = "left";
    ctx.fillStyle = sub;
    setFont(ctx, 400, 11);
    ctx.fillText("재미·자기성찰 콘텐츠예요. 점수는 확률이 아니에요.", CARD_PADDING, y + 32);
  }
  y += 48 + CARD_PADDING;
  return y;
}

export async function renderFortuneShareCardPng(options: RenderFortuneShareCardOptions): Promise<string> {
  const { character, result, tab, cardElement, pixelRatio = 3, cacheBust = true } = options;
  const safePixelRatio = Math.min(4, Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 3));
  const canvas = document.createElement("canvas");
  try {
    const measureCtx = canvas.getContext("2d");
    if (!measureCtx) {
      throw new Error("2D 캔버스 컨텍스트를 열 수 없어요.");
    }

    const hue = charHue(character.id);
    const accent = oklchToRgba(0.84, 0.13, hue);
    const accentBorder = oklchToRgba(0.84, 0.13, hue, 0.33);
    const ink = oklchToRgba(0.96, 0.01, 90);
    const sub = oklchToRgba(0.74, 0.012, 78);

    const avatarUrl = character.avatarUrl ? resolveAssetUrl(character.avatarUrl) : "";
    const avatar = avatarUrl ? await loadImage(withCacheBust(avatarUrl, cacheBust), true) : null;

    const motifs: Array<HTMLImageElement | null> = [];
    if (tab === "tarot" && cardElement) {
      const markedSvgs = Array.from(cardElement.querySelectorAll("[data-tarot-motif] svg"));
      const svgs = markedSvgs.length > 0 ? markedSvgs : Array.from(cardElement.querySelectorAll("svg"));
      const cards = result.cards?.length === 3 ? result.cards : result.card ? [result.card] : [];
      const motifSize = cards.length === 3 ? 30 : 36;
      for (let i = 0; i < cards.length; i += 1) {
        const svg = svgs[i];
        if (!svg) {
          motifs.push(null);
          continue;
        }
        const visual = getTarotVisual(cards[i]!.id);
        const dataUrl = serializeSvgMotif(svg, oklchToRgba(0.82, 0.13, visual.hue), motifSize);
        motifs.push(dataUrl ? await loadImage(dataUrl) : null);
      }
    }

    const dc: DrawContext = { ctx: measureCtx, accent, accentBorder, ink, sub, avatar, motifs };
    const totalHeight = Math.ceil(drawPoster(dc, options, true));

    canvas.width = CARD_WIDTH * safePixelRatio;
    canvas.height = totalHeight * safePixelRatio;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D 캔버스 컨텍스트를 열 수 없어요.");
    }
    ctx.scale(safePixelRatio, safePixelRatio);

    // 배경 그라디언트 + 망점 텍스처
    ctx.save();
    roundRectPath(ctx, 1, 1, CARD_WIDTH - 2, totalHeight - 2, CARD_RADIUS);
    ctx.clip();
    const bg = ctx.createLinearGradient(0, 0, CARD_WIDTH * 0.27, totalHeight);
    bg.addColorStop(0, oklchToRgba(0.26, 0.05, hue));
    bg.addColorStop(0.55, oklchToRgba(0.16, 0.03, hue));
    bg.addColorStop(1, oklchToRgba(0.12, 0.015, hue));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CARD_WIDTH, totalHeight);

    ctx.fillStyle = "rgba(255, 255, 255, 0.025)";
    for (let py = 3.5; py < totalHeight; py += 7) {
      for (let px = 3.5; px < CARD_WIDTH; px += 7) {
        ctx.beginPath();
        ctx.arc(px, py, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    dc.ctx = ctx;
    drawPoster(dc, options, false);

    // 최상위 카드 테두리
    roundRectPath(ctx, 1, 1, CARD_WIDTH - 2, totalHeight - 2, CARD_RADIUS);
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.stroke();

    return canvas.toDataURL("image/png");
  } finally {
    // Safari/iOS 오프스크린 캔버스 백킹 스토어 메모리 즉시 해제
    canvas.width = 0;
    canvas.height = 0;
  }
}
