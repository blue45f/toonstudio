import type { CliffhangerKind } from "../../storyworld/reverse-analysis/reverse-analysis-types";
import { panelPeak, type ReferenceEpisode } from "./episode-reference";

// 원문의 고유명사나 대사는 가져오지 않는다. 작가가 선택한 경우에만 첫 빈 사건으로 들어간다.
const turns: Record<CliffhangerKind, [string, string]> = {
  question: ["대답을 기다리는데, 엉뚱한 사람이 먼저 손을 든다.", "Before anyone can answer, the last person anyone expected raises a hand."],
  revelation: ["방금 들은 사실을 확인하려고 날짜를 맞춰 보니 하루가 비어 있다.", "Checking the dates against the revelation leaves one day unaccounted for."],
  danger: ["가까스로 몸을 피한 뒤, 자신을 밀어낸 손이 떨리는 걸 본다.", "Just out of danger, they see that the hand that pushed them clear is shaking."],
  decision: ["결심을 실행하러 나서자, 말리던 사람이 먼저 와서 기다리고 있다.", "The person who argued against the plan is already waiting at the meeting point."],
  ellipsis: ["꺼내지 못한 말을 종이에 적어 건네자, 상대가 같은 문장을 펼쳐 보인다.", "They pass a note across the table. The other person unfolds the same sentence."],
  "calm-close": ["다음 날 같은 시각, 늘 비어 있던 자리에 누군가 앉아 있다.", "At the same time the next day, someone is sitting in the usually empty seat."],
};

export function referenceTurn(episode: ReferenceEpisode) {
  const ending = episode.script?.ending;
  if (ending) return { cue: "ending", text: turns[ending] } as const;
  if (!episode.pages?.length || !episode.count || episode.check) return;
  const text = panelPeak(episode.panels, "characters");
  if (text) return {
    cue: "speech",
    text: ["대답 대신 사진 한쪽을 손끝으로 짚는다. 접힌 모서리 아래에 숫자가 보인다.",
      "Instead of answering, they point to the corner of a photo. A number peeks out from under the fold."],
  } as const;
  const gap = panelPeak(episode.panels, "gap");
  if (!gap) return;
  return gap.number > episode.count / 2 ? {
    cue: "late",
    text: ["발소리가 멎는다. 한참 뒤, 문 아래로 접힌 쪽지가 들어온다.",
      "Footsteps stop. After a long pause, a folded note slides under the door."],
  } as const : {
    cue: "early",
    text: ["빈 복도를 오래 바라본다. 불이 켜지자 발자국이 하나씩 나타난다.",
      "They stare down an empty hall. As the lights come on, footprints appear one by one."],
  } as const;
}
