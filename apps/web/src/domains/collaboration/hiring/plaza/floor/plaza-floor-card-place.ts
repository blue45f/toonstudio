/**
 * 가로형 근접 카드 자리(화면 px, 무대 기준). 후보 순서: 토큰 위 → 아래 → 오른쪽 → 왼쪽(간격 12).
 * 무대 안쪽 8px 밖으로 나가거나 '나'(48px 사각)와 겹치는 후보는 버린다. 넷 다 안 되면 위에 두고 무대 안으로 당긴다.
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

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function placeCard(input: {
  /** 토큰(또는 간판) 가운데와 반지름. */
  readonly anchor: { readonly x: number; readonly y: number; readonly r: number };
  readonly card: { readonly w: number; readonly h: number };
  readonly stage: { readonly w: number; readonly h: number };
  readonly me: { readonly x: number; readonly y: number } | null;
}): CardPlacement {
  const { anchor, card, stage, me } = input;
  const reach = anchor.r + CARD_GAP_PX;
  const candidates: readonly CardPlacement[] = [
    { side: "top", x: anchor.x - card.w / 2, y: anchor.y - reach - card.h },
    { side: "bottom", x: anchor.x - card.w / 2, y: anchor.y + reach },
    { side: "right", x: anchor.x + reach, y: anchor.y - card.h / 2 },
    { side: "left", x: anchor.x - reach - card.w, y: anchor.y - card.h / 2 },
  ];
  const meBox: Box | null = me ? { x: me.x - ME_BOX_PX / 2, y: me.y - ME_BOX_PX / 2, w: ME_BOX_PX, h: ME_BOX_PX } : null;
  const fits = (c: CardPlacement) =>
    c.x >= CARD_INSET_PX &&
    c.y >= CARD_INSET_PX &&
    c.x + card.w <= stage.w - CARD_INSET_PX &&
    c.y + card.h <= stage.h - CARD_INSET_PX &&
    !(meBox && overlaps({ x: c.x, y: c.y, w: card.w, h: card.h }, meBox));
  const found = candidates.find(fits);
  if (found) return found;
  const top = candidates[0];
  const maxX = Math.max(CARD_INSET_PX, stage.w - CARD_INSET_PX - card.w);
  const maxY = Math.max(CARD_INSET_PX, stage.h - CARD_INSET_PX - card.h);
  return { side: "top", x: Math.min(maxX, Math.max(CARD_INSET_PX, top.x)), y: Math.min(maxY, Math.max(CARD_INSET_PX, top.y)) };
}
