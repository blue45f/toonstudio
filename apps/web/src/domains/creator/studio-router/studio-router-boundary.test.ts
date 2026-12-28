import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const routerSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-router/StudioRouter.tsx"),
  "utf8",
);
const appRouterSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/app/routes/AppRouter.tsx"),
  "utf8",
);
const appRouteTreeSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/app/routes/app-route-tree.tsx"),
  "utf8",
);
const creatorRoutesSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/app/routes/groups/creator.routes.tsx"),
  "utf8",
);
const creatorRoutePagesSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/app/routes/groups/creator-route-pages.ts"),
  "utf8",
);
const editorRouteSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-router/routes/StudioEditorRoute.tsx"),
  "utf8",
);
const publishRouteSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-router/routes/StudioPublishRoute.tsx"),
  "utf8",
);
const legacyEditorSource = readStudioCuttoonEditorHostSource();
const legacyEditorAdapterSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-legacy-editor-adapter.tsx"),
  "utf8",
);
const documentLayoutSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-router/StudioDocumentLayout.tsx"),
  "utf8",
);
const dccWorkbenchNavigationSource = readFileSync(
  resolve(
    process.cwd(),
    "apps/web/src/domains/creator/studio-router/studio-dcc-workbench-navigation.ts",
  ),
  "utf8",
);
const dccWorkbenchSurfaceSource = readFileSync(
  resolve(
    process.cwd(),
    "apps/web/src/domains/creator/studio-router/StudioDccWorkbenchRoute.tsx",
  ),
  "utf8",
);
const dccWorkbenchRouteSource =
  `${dccWorkbenchNavigationSource}\n${dccWorkbenchSurfaceSource}`;

describe("Studio router bundle boundaries", () => {
  it("loads editor and publish surfaces through independent route modules", () => {
    expect(publishRouteSource).toMatch(/import\("\.\.\/\.\.\/StudioPublishingCommandCenter"\)/u);
    expect(editorRouteSource).toMatch(/import\("\.\.\/\.\.\/studio-legacy-editor-adapter"\)/u);
    expect(routerSource).not.toContain("StudioPublishingCommandCenter");
    expect(routerSource).not.toContain("studio-legacy-editor-adapter");
    expect(routerSource).not.toMatch(/from\s+["']\.\.\/StudioPage["']/u);
    expect(legacyEditorSource).not.toContain("StudioPublishingCommandCenter,");
  });

  it("gives AppRouter one domain-owned lazy Studio entry instead of competing flat routes", () => {
    expect(appRouterSource).toContain('import { appRoutes } from "./groups/app-routes"');
    expect(appRouterSource).toContain('import { AppRouteTree } from "./app-route-tree"');
    expect(appRouterSource).toContain("<AppRouteTree");
    expect(appRouteTreeSource).toContain('import { appRoutes } from "./groups/app-routes"');
    expect(appRouteTreeSource).toContain("appRoutes.map");
    expect(creatorRoutePagesSource).toContain(
      'import("@/domains/creator/studio-router/StudioRouter")',
    );
    expect(creatorRoutesSource).toContain(
      '{ id: "creator-studio", path: "/studio/*", element: <StudioRouter /> }',
    );
    expect(creatorRoutesSource).not.toContain('path: "/studio/tools-companion"');
    expect(creatorRoutesSource).not.toContain('import("@/domains/creator/StudioPage")');
  });

  it("keeps URL and editor-key ownership outside the legacy adapter", () => {
    const adapterSource = legacyEditorAdapterSource;
    expect(adapterSource).toContain("export function LegacyStudioEditorAdapter");
    expect(adapterSource).toContain("remixId={remixId}");
    expect(adapterSource).not.toContain("useLocation");
    expect(adapterSource).not.toContain("useSearchParams");
    expect(adapterSource).not.toContain("studioEditorInstanceKey");
  });

  it("nests the document layout inside the runtime boundary without collapsing the key layers", () => {
    // Two-layer keying: the boundary keys by auth+epoch (studioEditorInstanceKey), the layout does
    // not key at all — it inherits the boundary's lifetime so surface switches preserve it.
    const boundaryOpenIndex = editorRouteSource.indexOf(
      "<StudioDocumentRuntimeBoundary documentKey={editorKey}>",
    );
    const layoutOpenIndex = editorRouteSource.indexOf("<StudioDocumentLayout");
    const adapterIndex = editorRouteSource.indexOf("<LegacyStudioEditorAdapter");
    expect(boundaryOpenIndex).toBeGreaterThanOrEqual(0);
    expect(layoutOpenIndex).toBeGreaterThan(boundaryOpenIndex);
    expect(adapterIndex).toBeGreaterThan(layoutOpenIndex);
    expect(editorRouteSource).toContain("draftSessionEpoch={draftScope.epoch}");
    expect(documentLayoutSource).not.toMatch(/import[^;]*studio-editor-scope/u);
    expect(documentLayoutSource).not.toMatch(/\skey=\{/u);
  });

  it("moves live-session identity ownership out of the legacy page and into the layout", () => {
    expect(documentLayoutSource).toContain("useSearchParams");
    expect(documentLayoutSource).toContain("readStudioLiveRoomQuery");
    expect(documentLayoutSource).toContain("useStudioDocumentRuntime()");
    // 주소를 교체할 때 해시·방문 상태는 보존하되, 협업 문서 식별은 정본 레이아웃 컨텍스트와 쿼리만 사용한다.
    expect(documentLayoutSource).toMatch(/const \{ pathname, hash, state \} = useLocation\(\)/u);
    expect(documentLayoutSource).not.toMatch(/useLocation\(\)\.(?:search|key)|location\.search/u);
    expect(documentLayoutSource).toContain("readStudioLiveRoomQuery(params)");
    expect(documentLayoutSource).toMatch(/useStudioLocalDraftOwner\(\{[\s\S]*?roomId: liveRoomParam, workId, remixId,/u);
    expect(legacyEditorSource).not.toContain("readStudioLiveRoomQuery");
    expect(legacyEditorSource).not.toContain("setSearchParams");
    expect(legacyEditorSource).toContain("useStudioDocumentLayout()");
  });

  it("moves the DCC route/navigation half out of the legacy page into the workbench route", () => {
    // DCC 주소와 반환 영수증은 워크벤치가 소유한다. 원고 주소의 세트장도 같은 원고 범위에서 열고 닫는다.
    for (const symbol of [
      "createStudioDccNavigationState",
      "studioCanvasHref",
      "studioCanvasReturnHref",
      "studioDccNavigationHref",
      "studioWorkspaceReturnHref",
    ]) {
      expect(dccWorkbenchRouteSource).toContain(symbol);
      expect(legacyEditorSource).not.toContain(symbol);
    }
    expect(dccWorkbenchNavigationSource).toMatch(
      /const returnHref = studioWorkspaceReturnHref\(location\.state, studioRoute\);\s*if \(returnHref\) \{\s*navigate\(-1\);\s*return;/u,
    );
    // 호스트가 기록을 한 칸 되돌릴 수 있는 경우는 같은 원고의 2D 도구 복귀 판정뿐이다.
    const documentToolBack = /const next = studioDocumentToolNavigation\(studioRoute, surface, location\);\s*if \(next\.back\) \{\s*navigate\(-1\);\s*return;\s*\}/u;
    expect(legacyEditorSource).toMatch(documentToolBack);
    // 스토리보드·타임라인·브러시 스튜디오를 열 때 원고를 떠나지 않는다.
    expect(legacyEditorSource).toMatch(/navigate\(-1\);\s*return;\s*\}\s*if \(next\.stay\) return;/u);
    expect(legacyEditorSource.replace(documentToolBack, "")).not.toMatch(/\bnavigate\(\s*-1\s*\)/u);
    // Surface-scoped lifecycle (pagehide flush, denied-access auto-close) moved with it, and it
    // lives in the component half so it can only run while the DCC surface node is mounted.
    expect(dccWorkbenchSurfaceSource).toContain('globalThis.addEventListener("pagehide"');
    expect(dccWorkbenchSurfaceSource).toContain('dccRouteAccess !== "denied"');
    expect(dccWorkbenchSurfaceSource).not.toContain("useNavigate");
    expect(legacyEditorSource).not.toContain('globalThis.addEventListener("pagehide", flushBeforeDocumentExit)');
    // The route reads document identity from the layout instead of re-parsing the URL.
    expect(dccWorkbenchNavigationSource).toContain("useStudioDocumentLayout()");
    expect(dccWorkbenchRouteSource).not.toContain("useSearchParams");
    // 순수 판정기는 내비게이션 모듈에 한 번 정의하며 훅·표면은 주입된 결과만 소비한다.
    expect(dccWorkbenchNavigationSource.match(/resolveStudioDccRouteAccess\(/gu)).toHaveLength(1);
    expect(dccWorkbenchNavigationSource).toContain("export function resolveStudioDccRouteAccess(");
    expect(
      dccWorkbenchNavigationSource.slice(
        dccWorkbenchNavigationSource.indexOf("export function useStudioDccWorkbenchNavigation("),
      ),
    ).not.toContain("resolveStudioDccRouteAccess");
    expect(dccWorkbenchSurfaceSource).not.toContain("resolveStudioDccRouteAccess");
    // 표면 컴포넌트는 권한 결과만 소비하고, Host는 순수 판정기에 현재 편집 권위를 연결한다.
    expect(legacyEditorSource).toContain("resolveStudioDccRouteAccess({");
    const accessStart = legacyEditorSource.indexOf("const hybridDccRouteAccess = resolveStudioDccRouteAccess({");
    const accessEnd = legacyEditorSource.indexOf("\n  });", accessStart);
    expect(accessStart).toBeGreaterThanOrEqual(0);
    expect(accessEnd).toBeGreaterThan(accessStart);
    const accessBinding = legacyEditorSource.slice(accessStart, accessEnd);
    expect(accessBinding).toContain("liveRoom: joinedStudioLiveJam,");
    expect(accessBinding).not.toContain("liveRoom: isRealtimeTeamSession,");
    expect(accessBinding).toContain('studioLiveParticipant?.role === "editor"');
    expect(accessBinding).toContain("&& studioCrdtOperationSyncReady");
    expect(legacyEditorSource).toContain("useStudioDccWorkbenchNavigation({");
    expect(legacyEditorSource).toContain("<StudioDccWorkbenchRoute");
  });
});
