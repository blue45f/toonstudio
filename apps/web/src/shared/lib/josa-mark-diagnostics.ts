import { replaceJosaMarks } from "./resolve-josa";

/** 글에 있는 두 벌 조사와 바로 앞말. `choice`가 null이면 `resolveJosa`를 거쳐도 두 벌로 남는다. */
export interface JosaMark {
  readonly word: string;
  readonly mark: string;
  readonly choice: string | null;
}

/** 작가의 글을 내보내기 전에 두 벌 조사가 남았는지 살필 때 쓴다. */
export function findJosaMarks(text: string): JosaMark[] {
  const marks: JosaMark[] = [];
  replaceJosaMarks(text, "", (head, mark, choice) => {
    marks.push({ word: head.trimEnd().split(/\s/u).at(-1) ?? "", mark, choice });
  });
  return marks;
}
