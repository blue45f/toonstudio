/**
 * 가로형 근접 카드 자리(화면 px, 무대 기준). 후보 순서: 토큰 위 → 아래 → 오른쪽 → 왼쪽(간격 12).
 * 무대 안쪽 8px 밖으로 나가거나 '나'(48px 사각)·회피 상자(미니맵·무대 조작)와 겹치는 후보는 버린다.
 * 넷 다 안 되면 무대 안으로 당긴 후보 가운데 회피 상자와 겹치지 않는 자리를 우선 고르고, 불가피하면 회피 상자 위로 올린다.
 */

export const CARD_GAP_PX = 12;
export const CARD_INSET_PX = 8;
export const ME_BOX_PX = 48;

export type CardSide = "top" | "bottom" | "right" | "left";

export interface CardPlacement {
  readonly x: number;
  readonly y: number;
  readonly side: CardSide;
}

export interface CardBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function overlaps(a: CardBox, b: CardBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function placeCard(input: {
  /** 토큰(또는 간판) 가운데와 반지름. */
  readonly anchor: { readonly x: number; readonly y: number; readonly r: number };
  readonly card: { readonly w: number; readonly h: number };
  readonly stage: { readonly w: number; readonly h: number };
  readonly me: { readonly x: number; readonly y: number } | null;
  /** 바닥 위 고정 조작(우하단 미니맵·좌하단 무대 HUD 등) 회피 영역. */
  readonly avoidBoxes?: readonly CardBox[];
}): CardPlacement {
  const { anchor, card, stage, me, avoidBoxes = [] } = input;
  const reach = anchor.r + CARD_GAP_PX;
  const candidates: readonly CardPlacement[] = [
    { side: "top", x: anchor.x - card.w / 2, y: anchor.y - reach - card.h },
    { side: "bottom", x: anchor.x - card.w / 2, y: anchor.y + reach },
    { side: "right", x: anchor.x + reach, y: anchor.y - card.h / 2 },
    { side: "left", x: anchor.x - reach - card.w, y: anchor.y - card.h / 2 },
  ];
  const meBox: CardBox | null = me ? { x: me.x - ME_BOX_PX / 2, y: me.y - ME_BOX_PX / 2, w: ME_BOX_PX, h: ME_BOX_PX } : null;
  const hitsAvoid = (x: number, y: number) => avoidBoxes.some((box) => overlaps({ x, y, w: card.w, h: card.h }, box));
  const hitsMe = (x: number, y: number) => Boolean(meBox && overlaps({ x, y, w: card.w, h: card.h }, meBox));

  const fits = (c: CardPlacement) =>
    c.x >= CARD_INSET_PX &&
    c.y >= CARD_INSET_PX &&
    c.x + card.w <= stage.w - CARD_INSET_PX &&
    c.y + card.h <= stage.h - CARD_INSET_PX &&
    !hitsMe(c.x, c.y) &&
    !hitsAvoid(c.x, c.y);

  const found = candidates.find(fits);
  if (found) return found;

  const maxX = Math.max(CARD_INSET_PX, stage.w - CARD_INSET_PX - card.w);
  const maxY = Math.max(CARD_INSET_PX, stage.h - CARD_INSET_PX - card.h);
  const clamped = [candidates[0], candidates[3], candidates[2], candidates[1]].map((c) => ({
    side: c.side,
    x: clamp(c.x, CARD_INSET_PX, maxX),
    y: clamp(c.y, CARD_INSET_PX, maxY),
  }));

  const clearAll = clamped.find((c) => !hitsAvoid(c.x, c.y) && !hitsMe(c.x, c.y));
  if (clearAll) return clearAll;

  const clearAvoid = clamped.find((c) => !hitsAvoid(c.x, c.y));
  if (clearAvoid) return clearAvoid;

  const fallback = clamped[0];
  let nx = fallback.x;
  let ny = fallback.y;
  for (const box of avoidBoxes) {
    if (!overlaps({ x: nx, y: ny, w: card.w, h: card.h }, box)) continue;
    const aboveY = clamp(box.y - CARD_GAP_PX - card.h, CARD_INSET_PX, maxY);
    if (!hitsAvoid(nx, aboveY)) {
      ny = aboveY;
      break;
    }
    const leftX = clamp(box.x - CARD_GAP_PX - card.w, CARD_INSET_PX, maxX);
    if (!hitsAvoid(leftX, ny)) {
      nx = leftX;
      break;
    }
    ny = aboveY;
  }
  return { side: "top", x: clamp(nx, CARD_INSET_PX, maxX), y: clamp(ny, CARD_INSET_PX, maxY) };
}
