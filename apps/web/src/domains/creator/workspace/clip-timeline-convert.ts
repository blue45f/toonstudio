/**
 * `.clip` 타임라인 때문에 달라진 레이어를 알린다.
 *
 * Studio 페이지는 한 순간의 그림이라 CSP가 현재 프레임에 그리는 레이어만 보이게 한다. 나머지 셀과 구간 밖의 레이어도 버리지 않고 숨긴 요소로 남긴다.
 * 키프레임이 켜진 레이어도 현재 프레임의 자리에 놓을 뿐 움직임은 옮기지 않는다.
 * 무엇을 숨길지는 판독기가 정한다(`packages/studio-format-gateway/src/chunked-sqlite-timeline.ts`).
 */
import type { ClipDocumentImportResult } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipTimelineCelName } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-timeline";

/** 숨긴 셀과 그 밖의 레이어 수, 키프레임이 걸린 레이어 수를 알리는 글. 해당하는 레이어가 없으면 비어 있다. */
export function clipTimelineNotes({ layers }: Pick<ClipDocumentImportResult, "layers">): readonly string[] {
  const hidden = layers.filter(({ timelineHidden }) => timelineHidden);
  const cels = hidden.filter(({ parentIndex }) => {
    const item = parentIndex === null ? null : (layers[parentIndex]?.timeline ?? null);
    return item !== null && clipTimelineCelName(item) !== undefined;
  }).length;
  const rest = hidden.length - cels;
  const keyframed = layers.filter(({ kind, transform, maskTransform }) => kind === "keyframe" || transform !== null || maskTransform !== null).length;
  return [
    ...(cels > 0 ? [`애니메이션 폴더는 현재 프레임의 셀만 보이게 하고 나머지 셀 ${cels.toLocaleString("ko-KR")}장은 숨겨 가져왔어요.`] : []),
    ...(rest > 0 ? [`현재 프레임에 나오지 않는 레이어 ${rest.toLocaleString("ko-KR")}개는 숨겨 가져왔어요.`] : []),
    ...(keyframed > 0 ? [`키프레임이 걸린 레이어 ${keyframed.toLocaleString("ko-KR")}개는 현재 프레임의 자리와 크기로 가져왔어요. 움직임은 가져오지 않아요.`] : []),
  ];
}
