import { createContext } from "react";
import type { StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";

/** 같은 제작 화면의 검토와 자료실은 하나의 저장 세션과 CAS 버전을 공유한다. */
export const StudioComicWorldLibraryContext = createContext<StudioComicWorldLibraryController | null>(null);
