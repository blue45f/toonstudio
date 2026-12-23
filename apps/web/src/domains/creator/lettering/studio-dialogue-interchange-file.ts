import { readWrittenText } from "../text-import/read-written-text";
import {
  parseStudioDialogueInterchange,
  type StudioDialogueInterchangeFormat,
  type StudioDialogueInterchangeResult,
} from "./studio-dialogue-interchange";

/** 파일로 받은 대사. 한국어 엑셀의 CSV처럼 UTF-8이 아닌 글도 읽고, 읽을 수 없는 파일은 해석기가 알맞은 안내를 하게 그대로 넘긴다. */
export async function parseStudioDialogueInterchangeFile(
  format: StudioDialogueInterchangeFormat,
  file: File,
): Promise<StudioDialogueInterchangeResult> {
  return parseStudioDialogueInterchange(format, await readWrittenText(file).catch(() => file.arrayBuffer()));
}
