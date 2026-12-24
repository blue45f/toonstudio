import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { describeStudioElementKinds } from "../page/studio-element-kind-copy";

import { studioCutMergeGateCopy } from "./studio-cut-merge-gate";

import type { StudioCutMerge, StudioCutMergeBlock } from "./studio-cut-merge";

const say = (ko: string, en: string, values: Readonly<Record<string, string | number>> = {}): string =>
  formatI18nTemplate(translateBilingualPair("studio.cutMerge", ko, en), values);

export function studioCutMergeBlockCopy(reason: StudioCutMergeBlock): string {
  switch (reason) {
    case "apart": return say(
      "두 컷이 마주 보지 않아 하나로 이을 수 없어요. 위아래나 양옆으로 이웃한 컷을 고르세요.",
      "These cuts don't face each other, so they can't be joined. Pick two cuts that sit above and below or side by side.",
    );
    case "cut-between": return say("두 컷 사이에 다른 컷이 있어요. 그 컷을 먼저 합치거나 옮겨 주세요.", "Another cut sits between these two. Merge or move that one first.");
    case "hole": return say("합치면 가운데가 비는 모양이라 한 컷으로 만들 수 없어요.", "Merging these would leave a hole in the middle, which a single cut can't have.");
    case "too-complex": return say("컷의 둘레가 너무 복잡해 한 컷으로 만들 수 없어요.", "The outlines are too complex to make one cut.");
    default: return studioCutMergeGateCopy(reason);
  }
}

/** 무엇이 바뀌었는지. 보이는 모습이 달라진 것만 적는다. */
export function studioCutMergeDoneCopy({ gap, hasOtherLook, hasPicture, joinedTwins, revealed, foldersStayApart, leftTeamPins }: StudioCutMerge["notes"]): string {
  return [
    gap > 0 ? say("간격 {n}px을 메워 한 컷으로 합쳤어요.", "Filled the {n}px gap and merged the two cuts.", { n: gap }) : say("두 컷을 한 컷으로 합쳤어요.", "Merged the two cuts."),
    hasOtherLook ? say("테두리와 바탕은 먼저 읽는 컷의 것을 썼어요.", "The border and paper come from the cut that reads first.") : null,
    hasPicture ? say("배경 그림은 합친 컷에 맞춰 다시 채웠어요.", "The background picture now fills the merged cut.") : null,
    joinedTwins > 0 ? say("나눌 때 두 장이 된 똑같은 그림 {n}개는 한 장씩으로 모았어요.", "Pictures the split had doubled are single again: {n}.", { n: joinedTwins }) : null,
    revealed.length > 0 ? say("컷 선에서 잘려 있던 {kinds}가 이어져 보여요.", "Parts that the cut line was hiding now show: {kinds}.", { kinds: describeStudioElementKinds(revealed) }) : null,
    foldersStayApart ? say("하나로 모으면 그림이 달라 보여서 컷 폴더는 둘로 남겼어요.", "The two cut folders stay separate, because joining them would change how the art looks.") : null,
    leftTeamPins > 0 ? say("팀 댓글 {n}개는 옮기지 못해 핀이 사라졌어요. 댓글 목록에는 남아 있어요.", "Team comments that lost their pin: {n}. They are still in the comment list.", { n: leftTeamPins }) : null,
  ].filter((line) => line !== null).join(" ");
}

export function studioCutMergeRefusedCopy(): string {
  return say("지금은 컷을 합칠 수 없어요. 편집 잠금을 풀거나 하던 그리기를 마친 뒤 다시 눌러 주세요.", "Cuts can't be merged right now. Unlock editing or finish the current stroke, then try again.");
}
