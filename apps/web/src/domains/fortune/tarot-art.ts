// 타로 카드 그림의 경로. 스물일곱 장(메이저 22·슈트 4·뒷면 1)이 사이트의 원고 그림체 한 벌이다.
// 메이저 아르카나는 카드마다, 마이너 아르카나는 슈트마다 한 장을 쓴다.
// 그림을 못 받으면 소비처가 onError로 벡터 문양(카드별 색 + TarotMotif)으로 대신한다.
// 생성 경로·권리 근거·파일 해시는 apps/web/public/images/tarot/PROVENANCE.md 와
// provenance.json이 정본이다. 그림을 추가·교체하면 그 기록도 같은 변경에서 갱신한다.

const TAROT_ART_FOLDER = "/images/tarot";
const MAJOR_CARD_COUNT = 22;
const CARDS_PER_SUIT = 14;

// getTarotVisual의 슈트 순서(WANDS·CUPS·SWORDS·PENTACLES)와 같은 순서.
const SUIT_ART_FILES: readonly string[] = [
  "suit-wands.webp",
  "suit-cups.webp",
  "suit-swords.webp",
  "suit-pentacles.webp",
];

/** 뒤집기 전의 카드 뒷면. */
export const TAROT_BACK_ART_PATH = `${TAROT_ART_FOLDER}/tarot-back.webp`;

export function getTarotArtPath(id: number): string | null {
  if (!Number.isInteger(id) || id < 0) return null;
  if (id < MAJOR_CARD_COUNT) return `${TAROT_ART_FOLDER}/major-${String(id).padStart(2, "0")}.webp`;
  const suitFile = SUIT_ART_FILES[Math.floor((id - MAJOR_CARD_COUNT) / CARDS_PER_SUIT)];
  return suitFile ? `${TAROT_ART_FOLDER}/${suitFile}` : null;
}
