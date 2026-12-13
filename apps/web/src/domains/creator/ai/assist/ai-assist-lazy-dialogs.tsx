import { lazyRetry } from "@/shared/lib/lazy-retry";

/** 대화상자는 처음 열 때만 내려받는다. 컴포넌트만 내보내는 파일이라 Fast Refresh가 그대로 동작한다. */
export const ArtDirectorDialog = lazyRetry(
  () => import("./AssistArtDirectorDialog").then((module) => ({ default: module.AssistArtDirectorDialog })),
  "AssistArtDirectorDialog",
);
export const CommandPlanDialog = lazyRetry(
  () => import("./AssistCommandPlanDialog").then((module) => ({ default: module.AssistCommandPlanDialog })),
  "AssistCommandPlanDialog",
);
export const LocalizeDialog = lazyRetry(
  () => import("./AssistLocalizeDialog").then((module) => ({ default: module.AssistLocalizeDialog })),
  "AssistLocalizeDialog",
);
export const AltTextDialog = lazyRetry(
  () => import("./AssistAltTextDialog").then((module) => ({ default: module.AssistAltTextDialog })),
  "AssistAltTextDialog",
);
