// 회차 기획, 세계관 역분석, 복원 대본의 빈 컷 이동에서 같은 표기를 읽는다.
export const panelMarker = /^(?:\[\s*)?(?:(?:컷|CUT|PANEL)\s*#?(\d{1,4})|(\d{1,4})\s*컷)(?=$|[\]\s:：.\-–—])\s*\]?(?:\s*[:：.\-–—])?\s*(.*)$/iu;
export const sceneMarker = /^(?:\[\s*)?(?:S#|씬|장면|SCENE)\s*(\d{1,4})(?=$|[\]\s:：.\-–—])\s*\]?(?:\s*[:：.\-–—])?\s*(.*)$/iu;

const episodeMarker = /^(?:#{1,3}\s*)?(?:(?:제\s*)?(\d{1,4})\s*[화장]|(?:EP|Episode)\.?\s*(\d{1,4}))/iu;
interface Marker {
  readonly episode: number;
  readonly panel: number;
  readonly caret: number;
}

/** 커서 뒤에서 번호만 있는 첫 컷을 찾는다. 끝을 지나면 첫 번째로 돌아간다. */
export function nextEmptyPanel(text: string, after: number) {
  const empty: Marker[] = [];
  let heading = 1;
  let pending: Marker | undefined;
  for (const match of text.matchAll(/[^\n]+/gu)) {
    const raw = match[0];
    const line = raw.trim();
    if (!line) continue;
    const episode = episodeMarker.exec(line);
    const cut = panelMarker.exec(line);
    if (pending && (cut || episode)) empty.push(pending);
    pending = undefined;
    if (episode) heading = Number(episode[1] ?? episode[2]);
    if (cut && !cut[3]?.trim()) {
      pending = { episode: heading, panel: Number(cut[1] ?? cut[2]), caret: match.index + raw.trimEnd().length };
    }
  }
  if (pending) empty.push(pending);
  const index = Math.max(0, empty.findIndex(item => item.caret > after));
  const marker = empty[index];
  return marker && { ...marker, index: index + 1, total: empty.length };
}
