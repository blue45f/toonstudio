import { createRoot } from "react-dom/client";

import { MotionProductionWorkspace } from "../../src/domains/creator/generative/MotionProductionWorkspace";
import "../../src/app/styles/globals.css";
import "../../src/app/styles/design-themes.css";

const root = document.getElementById("root");
if (!root) throw new Error("검증 화면의 root 요소가 없어요.");
createRoot(root).render(<main className="mx-auto min-w-0 max-w-6xl p-4 md:p-8"><h1 className="mb-6 text-2xl font-bold">미디어 제작</h1><MotionProductionWorkspace ownerId="render-actor" projectId="render-project" image={null} onGenerated={() => undefined} /></main>);
