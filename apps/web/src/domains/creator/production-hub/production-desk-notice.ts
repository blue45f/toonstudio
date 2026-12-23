import { createContext } from "react";

/** 화면이 알리는 저장 결과. 판이 화면을 덮는 동안에는 판이 이 말을 대신 보여 준다. */
export const ProductionDeskNoticeContext = createContext<string | null>(null);
