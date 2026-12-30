import { isStoryParticle } from "../story-subplots";
import type { ReferenceMotif } from "./reference-motifs";

// 작가가 입력한 짧은 이름만 비교한다. 다른 명사의 일부, 앞뒤 문장과 화자 이름은 단서가 아니다.
function appearsIn(line: string, parts: readonly string[]) {
  // 말풍선 하나 안의 줄바꿈만 띄어쓰기로 읽고, 따로 읽은 말풍선이나 대본 행은 합치지 않는다.
  const chunks = line.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").split(/[^\p{L}\p{N}\p{M}_ -]+/gu);
  for (const chunk of chunks) {
    const words = chunk.trim().split(" ");
    for (let i = 0; i <= words.length - parts.length; i++) {
      if (parts.every((part, j) => {
        const token = words[i + j] ?? "";
        return token === part || (j === parts.length - 1 && token.startsWith(part) && isStoryParticle(token.slice(part.length)));
      })) return true;
    }
  }
  return false;
}

/** 원문을 보관하지 않고 작품 속 위치만 회차별로 모은다. */
export function trackReferenceProp(word: string) {
  const parts = word.toLowerCase().split(" ");
  const hits = new Map<number, Set<number>>();
  function read(source: number, panel: number | undefined, text: string) {
    if (!word || !appearsIn(text, parts)) return;
    const numbers = hits.get(source) ?? new Set<number>();
    if (panel !== undefined) numbers.add(panel);
    hits.set(source, numbers);
  }
  function result(): ReferenceMotif {
    const evidence = [...hits].map(([source, numbers]) => ({ source, panels: [...numbers].sort((a, b) => a - b) }));
    return { word, personal: true, evidence };
  }
  return { read, result };
}
