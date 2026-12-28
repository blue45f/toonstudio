import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";

// 고급 채우기·올가미 채우기·ColorDrop 실행 어댑터는 채우기 실행 시점에만 불러온다.
const loader = createStudioIntentLazyLoader(() => import("./studio-cuttoon-advanced-fill-run"));
export const loadStudioAdvancedFillRun = loader.load;
