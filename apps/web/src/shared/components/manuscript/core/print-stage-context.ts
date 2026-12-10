import { createContext, useContext } from "react";

import type { PrintRevealState } from "./print-types";

export interface PrintStageValue {
  /** 판 맞춤 연출을 해도 되는가(쪽당 하나뿐인 자리를 얻었거나 사용자가 다시 그리기를 눌렀다). */
  readonly heroToken: boolean;
  readonly state: PrintRevealState;
}

/** 무대 밖에서 쓴 부품은 처음부터 맞은 판·끝 그림이다. */
export const PrintStageContext = createContext<PrintStageValue>({ heroToken: false, state: "static" });

export function usePrintStage(): PrintStageValue {
  return useContext(PrintStageContext);
}
