import { AS_OF, same, t } from "./engineering-map-open-source-kit";
import { OPEN_SOURCE_ROWS_MORE } from "./engineering-map-open-source-rows-more";

import type { EngineeringMapRow } from "./engineering-map-types";

/**
 * 기술 지도 · open-source 의 행 — 앱 기반·저장, 2D, 3D. 나머지는 engineering-map-open-source-rows-more.ts 에 있다.
 * 작성 기준은 engineering-map-open-source-kit.ts 머리말을 따른다.
 */

/** 앱 기반 → 협업·저장 */
const APP_AND_STORAGE_ROWS: readonly EngineeringMapRow[] = [
  {
    id: "react",
    name: "React · React Router · React Compiler",
    status: "live",
    link: { title: "React", url: "https://react.dev/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "모든 화면을 그리는 UI 뼈대(React 19), 주소에 따라 화면을 바꾸는 라우터(React Router), 빌드할 때 불필요한 다시 그리기를 자동으로 줄여 주는 변환(React Compiler, 편집기 본체 등 일부는 'use no memo'로 제외).",
        "The UI skeleton that draws every screen (React 19), the router that swaps screens by address (React Router), and a build-time transform that trims needless re-rendering (React Compiler; the editor body and some other files opt out with 'use no memo').",
      ),
      license: same("MIT"),
      mode: t("런타임 · 정적", "Runtime · static"),
      note: t(
        "설치본은 React 19.2.7, Compiler 1.0.0. 린트 플러그인(eslint-plugin-react-compiler)은 아직 RC(19.1.0-rc.2)입니다. 개발 서버용 런타임 shim은 Vite 8.2.0 이상으로 고정되면 제거한다고 주석에 적혀 있습니다.",
        "Installed: React 19.2.7 and Compiler 1.0.0. The lint plugin (eslint-plugin-react-compiler) is still a release candidate (19.1.0-rc.2). A code comment says the dev-server runtime shim goes away once Vite is locked at 8.2.0 or later.",
      ),
    },
    evidence: ["package.json", "apps/web/src/app/main.tsx", "apps/web/src/app/routes/AppRouter.tsx", "apps/web/vite.config.ts"],
  },
  {
    id: "ui-kit",
    name: "Tailwind CSS · Radix UI · cmdk",
    status: "live",
    link: { title: "Tailwind CSS", url: "https://tailwindcss.com" },
    asOf: AS_OF,
    cells: {
      role: t(
        "화면 스타일(Tailwind CSS), 키보드·스크린리더를 지원하는 대화상자, 메뉴, 선택 상자(Radix UI), ⌘K 명령 팔레트(cmdk). 아이콘(lucide)·애니메이션(motion)·캐러셀(Embla)·긴 목록(TanStack Virtual)도 이 부류입니다.",
        "Styling (Tailwind CSS), dialogs, menus and selects with keyboard and screen-reader support (Radix UI), and the ⌘K command palette (cmdk). Icons (lucide), animation (motion), carousels (Embla) and long-list virtualization (TanStack Virtual) belong here too.",
      ),
      license: same("MIT · ISC"),
      mode: t("런타임 · 빌드(CSS)", "Runtime · build (CSS)"),
      note: t(
        "Tailwind 4.3.0은 PostCSS 플러그인으로 빌드할 때만 돌아 코드는 없고 생성 CSS만 담깁니다. lucide-react만 ISC이고 나머지는 MIT입니다. 연령 확인 창은 Radix Dialog 위에 만들었습니다.",
        "Tailwind 4.3.0 runs only at build time, as a PostCSS plugin, so its code is absent and only the generated CSS ships. Only lucide-react is ISC; the rest are MIT. The age-gate window is built on Radix Dialog.",
      ),
    },
    evidence: ["package.json", "postcss.config.mjs", "apps/web/src/shared/components/age-gate-modal.tsx", "apps/web/src/shared/components/command-palette.tsx"],
  },
  {
    id: "zustand",
    name: "Zustand",
    status: "live",
    link: { title: "Zustand", url: "https://github.com/pmndrs/zustand" },
    asOf: AS_OF,
    cells: {
      role: t(
        "여러 화면이 함께 쓰는 작은 상태(컷츠 피드(조회·좋아요)·평점, 참여, 언어와 모드 등)를 담는 가벼운 저장소. 일부는 IndexedDB(브라우저 안 데이터베이스)에 이어 저장합니다.",
        "A lightweight store for small bits of state that several screens share (Cuts feed views and likes, ratings, engagement, language and mode). Some of it is persisted to IndexedDB, the browser's built-in database.",
      ),
      license: same("MIT"),
      mode: t("런타임 · 정적", "Runtime · static"),
      note: t(
        "설치본 5.0.14. 테스트를 뺀 소스 17개 파일이 씁니다(2026-10-07 import 스캔). 다른 상태 라이브러리와 비교한 문서는 찾지 못했습니다.",
        "Installed 5.0.14, used by 17 non-test source files (import scan, 2026-10-07). We found no document comparing it with other state libraries.",
      ),
    },
    evidence: ["package.json", "apps/web/src/domains/cuts/cuts-store.ts", "apps/web/src/shared/lib/idb-json-storage.ts"],
  },
  {
    id: "zod",
    name: "Zod",
    status: "live",
    link: { title: "Zod", url: "https://zod.dev" },
    asOf: AS_OF,
    cells: {
      role: t(
        "'이 데이터가 약속한 모양인가'를 검사하는 도구. 프로젝트 문서 형식, API 요청 본문, 환경변수, 로그인 폼 입력을 같은 방식으로 검증합니다.",
        "Checks whether data has the shape it promised. One tool validates the project document format, API request bodies, environment variables and sign-in form input.",
      ),
      license: same("MIT"),
      mode: t("런타임 · 서버·웹 공용", "Runtime · server and web"),
      note: t(
        "8개 워크스페이스가 같은 4.6.7로 정확히 고정합니다. 폼 쪽은 React Hook Form과 @hookform/resolvers/zod로 이어 씁니다.",
        "Eight workspaces pin the exact same version, 4.6.7. On forms it connects to React Hook Form through @hookform/resolvers/zod.",
      ),
    },
    evidence: ["package.json", "apps/api/src/config/env.ts", "apps/web/src/domains/auth/components/auth-form.tsx"],
  },
  {
    id: "vite-vitest-playwright",
    name: "Vite · Vitest · Playwright · TypeScript",
    status: "live",
    link: { title: "Vite", url: "https://vite.dev" },
    asOf: AS_OF,
    cells: {
      role: t(
        "소스를 브라우저가 받을 파일로 묶는 빌드(Vite 8), 타입 검사(TypeScript), 단위 테스트(Vitest), 실제 브라우저로 화면·접근성을 확인하는 E2E 테스트(Playwright). 제품 번들에는 들어가지 않는 개발 도구입니다.",
        "The build that packs sources into files the browser downloads (Vite 8), type checking (TypeScript), unit tests (Vitest) and end-to-end tests that check screens and accessibility in a real browser (Playwright). Development tools, not shipped in the product bundle.",
      ),
      license: same("MIT · Apache-2.0"),
      mode: t("빌드 · 개발 전용", "Build · dev only"),
      note: t(
        "Vite 8의 번들러는 Rolldown 1.2.16(전이 의존성). 3D·CRDT 같은 무거운 엔진이 첫 화면 번들로 돌아오면 번들 검사(check-studio-bundle.mjs)가 실패합니다. 접근성 검사 axe-core/playwright는 MPL-2.0(개발 전용).",
        "Vite 8 bundles with Rolldown 1.2.16 (a transitive dependency). If heavy engines such as 3D or CRDT creep back into the first-screen bundle, the bundle check (check-studio-bundle.mjs) fails. The accessibility checker axe-core/playwright is MPL-2.0 (dev only).",
      ),
    },
    evidence: ["package.json", "apps/web/vite.config.ts", "apps/web/config/vite-manual-chunks.ts", "scripts/check-studio-bundle.mjs"],
  },
  {
    id: "nestjs-drizzle",
    name: "NestJS · Drizzle ORM",
    status: "live",
    link: { title: "NestJS", url: "https://nestjs.com" },
    asOf: AS_OF,
    cells: {
      role: t(
        "로그인, 카탈로그, 협업, 실시간을 맡는 Core API 서버의 틀(NestJS 11, Express 4)과, 서버가 PostgreSQL 데이터베이스와 대화하는 도구(Drizzle ORM, pg 드라이버).",
        "The frame of the Core API server that handles sign-in, catalog, collaboration and realtime (NestJS 11, Express 4), and the tools the server uses to talk to a PostgreSQL database (Drizzle ORM, the pg driver).",
      ),
      license: same("MIT · Apache-2.0"),
      mode: t("서버(Node)", "Server (Node)"),
      note: t(
        "Render 무료 web service에 수동 release로만 배포합니다(자동 배포 off). Express는 4.22.2이고, 전역 8.x 강제는 Express 4 API를 깨뜨린다는 overrides 주석에 따라 path-to-regexp는 버전 계열별로 따로 고정합니다. DB 마이그레이션은 별도 체크섬 워크플로로만 실행합니다.",
        "Deployed to a free Render web service by manual release only (auto-deploy off). Express is 4.22.2, and an overrides comment says forcing path-to-regexp 8.x globally would break Express 4's API, so it is pinned separately per version line. DB migrations run only through a separate checksum-led workflow.",
      ),
    },
    evidence: ["apps/api/package.json", "apps/api/src/main.ts", "apps/api/src/app.module.ts", "apps/api/drizzle.config.ts", "render.yaml", ".github/workflows/production-database-migrations.yml"],
  },
  {
    id: "socket-io",
    name: "Socket.IO",
    status: "configured",
    link: { title: "Socket.IO", url: "https://socket.io/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "스튜디오 실시간 협업의 서버 전송 통로. 웹 클라이언트는 네이티브 WebSocket(/studio-live)으로 전환했고, socket.io-client는 API 통합 테스트에만 남아 있습니다. 서버가 여러 대일 때 쓰는 PostgreSQL 어댑터도 있습니다.",
        "The server transport for Studio realtime collaboration. The web client now uses native WebSocket (/studio-live), while socket.io-client remains only in API integration tests. A PostgreSQL adapter also exists for multi-server setups.",
      ),
      license: same("MIT"),
      mode: t("websocket · 서버/브라우저", "WebSocket · server and browser"),
      note: t(
        "코드 주석에 따르면 운영에서는 장기 연결 origin을 명시해야만 소켓을 만듭니다. Render 무료 단일 인스턴스 설정은 클러스터 어댑터를 memory로 둡니다. Cloudflare 실시간 경로는 그 위에 목적별로 얹힙니다.",
        "A code comment says production creates the socket only when a long-running origin is set explicitly. The Render free single-instance config sets the cluster adapter to memory. The Cloudflare realtime path layers on top by purpose.",
      ),
    },
    evidence: [
      "apps/api/src/modules/creator/studio-live.gateway.ts",
      "apps/api/src/realtime/studio-postgres-io.adapter.ts",
      "apps/web/src/domains/creator/live/studio-live-socket-connection-factory.ts",
      "render.yaml",
    ],
  },
  {
    id: "yjs-automerge",
    name: "Yjs",
    status: "live",
    link: { title: "Yjs", url: "https://docs.yjs.dev/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "여러 사람이 같은 컷을 동시에 고쳐도 충돌 없이 합쳐 주는 공동 편집 기술(CRDT). 실시간 정본과 오프라인 작업 브랜치 제안 저널을 모두 Yjs 하나로 처리합니다(@automerge/automerge 제거).",
        "Collaborative-editing technology (CRDT) that merges simultaneous edits without conflicts. Yjs handles both the canonical realtime document and the offline work-branch proposal journal (@automerge/automerge removed).",
      ),
      license: same("MIT"),
      mode: t("서버·브라우저 · 지연 로드", "Server and browser · lazy"),
      note: t(
        "2026-12-30 오프라인 브랜치 엔진도 별도 Yjs 스냅샷 형식으로 통합하고 @automerge/automerge 의존성을 제거했습니다. CRDT 런타임이 Studio 첫 화면 번들로 돌아오면 번들 검사가 실패합니다. 큰 래스터 이미지는 CRDT에 맞지 않아 따로 저장하는 것이 전제입니다.",
        "On 2026-12-30 the offline branch engine was isolated into a new Yjs snapshot format and @automerge/automerge was removed. The bundle check fails if the CRDT runtime returns to the Studio first-screen bundle. Large raster images do not suit CRDT and need separate storage.",
      ),
    },
    evidence: [
      "apps/api/src/modules/creator/studio-crdt.service.ts",
      "apps/web/src/domains/creator/live/studio-crdt-document-host.ts",
      "apps/web/src/domains/creator/offline/branch-merge/studio-offline-branch-yjs.ts",
      "docs/adr/0025-skia-retained-document-migration.md",
    ],
  },
  {
    id: "sqlite-wasm",
    name: "SQLite WASM",
    status: "live",
    link: { title: "SQLite WASM", url: "https://sqlite.org/wasm/doc/trunk/index.md" },
    asOf: AS_OF,
    cells: {
      role: t(
        "브라우저 안에 들어 있는 작은 데이터베이스(SQLite). 브러시·필터 라이브러리, 저널·스냅샷, 번역 메모리를 서버 없이 기기 안에 저장하고 검색합니다.",
        "A small database that lives inside the browser (SQLite). Brush and filter libraries, journals, snapshots and translation memory are stored and searched on the device without a server.",
      ),
      license: same("Apache-2.0"),
      mode: same("WASM · Worker · OPFS"),
      note: t(
        "패키지는 Apache-2.0, SQLite 본체는 퍼블릭 도메인으로 기록돼 있습니다. 전용 Worker 한 곳에서 OPFS의 SAH-pool 방식만 켜고 opfs·opfs-wl 설치는 끕니다. 'OPFS는 백업이 아니다'라고 조사 문서가 적었습니다.",
        "The package is Apache-2.0 and the SQLite core is recorded as public domain. A single dedicated Worker enables only the OPFS SAH-pool mode and switches off the opfs and opfs-wl installers. The survey states that OPFS is not a backup.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/workspace/local-database.ts",
      "apps/web/src/domains/creator/workspace/local-database.worker.ts",
      "apps/web/src/domains/creator/workspace/local-database-worker-sqlite-loader.ts",
      "docs/candidates/translation-memory-sqlite/license-deployment.md",
    ],
  },
  {
    id: "multiformats",
    name: "multiformats",
    status: "retired",
    link: { title: "js-multiformats", url: "https://github.com/multiformats/js-multiformats" },
    asOf: AS_OF,
    cells: {
      role: t(
        "이전에는 파일의 '내용 지문'(CID) 계산·검증에 multiformats를 썼으나, 제로 의존성 Web Crypto SHA-256 · Base32/Base58btc 구현(ipfs-content-address.ts)으로 교체하고 의존성을 제거했습니다.",
        "Previously used multiformats for content fingerprint (CID) computation and verification; replaced with a zero-dependency Web Crypto SHA-256 and Base32/Base58btc implementation (ipfs-content-address.ts) and removed the dependency.",
      ),
      license: same("Apache-2.0 OR MIT"),
      mode: t("제거됨 · 웹 표준 대체", "Removed · web-standard replacement"),
      note: t(
        "Helia(@helia/verified-fetch)는 보안 권고로 제외했고 지금은 Web Crypto SHA-256 + Base32/Base58btc + 해시 대조입니다. raw 단일 블록 주소라 UnixFS와 호환되지 않으며, 게이트웨이 3곳은 운영 CSP connect-src에 없어 막힐 가능성이 큽니다(실브라우저 미검증).",
        "Helia (@helia/verified-fetch) is not used: its transitive security advisories were unresolved. Today it is Web Crypto SHA-256 plus Base32/Base58btc, a gateway fetch, and a hash check. The CID is a raw single-block address and is not compatible with UnixFS addresses. The three gateways are absent from the production CSP connect-src list, so a production browser will probably block them (not verified in a real browser).",
      ),
    },
    evidence: [
      "apps/web/src/domains/integrations/ipfs-content-address.ts",
      "apps/web/src/domains/integrations/IpfsContentAddressPanel.tsx",
      "package.json",
    ],
  },
];

/** 2D 편집·렌더 */
const TWO_D_ROWS: readonly EngineeringMapRow[] = [
  {
    id: "konva",
    name: "Konva · react-konva",
    status: "live",
    link: { title: "Konva", url: "https://konvajs.org/docs/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "편집 캔버스의 '무대'입니다. 레이어, 말풍선, 텍스트를 고르고 옮기고 변형하는 화면과 포인터 입력을 맡습니다. 입력과 선택 크롬을 소유하고, 문서 표시는 승인된 요소에 한해 CanvasKit 섬과 나눕니다.",
        "The stage of the editing canvas. It handles the view where layers, speech bubbles and text are picked, moved and transformed, plus pointer input (owner of input and selection chrome; document display is shared with the CanvasKit island for approved elements).",
      ),
      license: same("MIT"),
      mode: t("런타임 · 정적(전용 청크)", "Runtime · static (own chunk)"),
      note: t(
        "Fabric.js는 Konva와 장면 모델이 겹쳐 도입하지 않았습니다(README). 캔버스 글자는 폰트가 바뀐 것을 스스로 알아채지 못해, 폰트가 로드되면 다시 그리는 훅이 필요합니다(index.html 주석).",
        "Fabric.js was not adopted because its scene model overlaps with Konva (README). Canvas text cannot notice a font swap on its own, so a redraw hook runs after fonts load (index.html comment).",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/canvas/StudioCanvasViewport.tsx",
      "docs/engines/renderer-roles.md",
      "README.md",
      "apps/web/index.html",
    ],
  },
  {
    id: "canvaskit",
    name: "CanvasKit (Skia)",
    status: "live",
    link: { title: "CanvasKit", url: "https://skia.org/docs/user/modules/canvaskit/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "Google의 Skia 그래픽 엔진을 웹용으로 컴파일한 것. 정밀한 벡터 경로 연산, 글자, 출판급 렌더에 쓰고, 문서의 벡터 영역(WebGL2 표면)을 그립니다.",
        "Google's Skia graphics engine compiled for the web. It does precise vector path operations, text and publishing-grade rendering, and draws the document's vector island (a WebGL2 surface).",
      ),
      license: same("BSD-3-Clause"),
      mode: t("WASM · 지연 로드 · Worker", "WASM · lazy · Worker"),
      note: t(
        "wasm 약 7.3MB. 0.42.0로 고정하고 ADR 개정 없이 올리지 않습니다(ADR-0004). 조사 문서의 4K 전체 체인 측정(p50 34.3ms)은 60fps 기준에 못 미쳤습니다. 측정 환경은 그 문서 참고.",
        "The wasm is about 7.3 MB. Pinned at 0.42.0 and not upgraded without an ADR revision (ADR-0004). The survey's 4K full-chain measurement (p50 34.3 ms) missed the 60 fps gate; see that document for the setup.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/render/studio-canvaskit-quality-engine.ts",
      "packages/studio-engine-skia/src/document-renderer.ts",
      "docs/adr/0004-2d-baseline-canvaskit-plus-vello-cpu.md",
      "docs/candidates/engine-portfolio/capability-survey.md",
    ],
  },
  {
    id: "pixijs",
    name: "PixiJS",
    status: "retired",
    link: { title: "PixiJS", url: "https://pixijs.com/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "이전에는 Konva 위에 투명 캔버스를 겹쳐 선택 오버레이를 그렸으나, 제로 의존성 네이티브 Canvas 2D 오버레이(studio-native-scene-overlay-provider.ts)로 교체하고 pixi.js 의존성을 제거했습니다.",
        "Previously drew selection overlays on a transparent canvas over Konva; replaced with the zero-dependency native Canvas 2D overlay (studio-native-scene-overlay-provider.ts) and removed pixi.js.",
      ),
      license: same("MIT"),
      mode: t("제거됨 · 네이티브 대체", "Removed · native replacement"),
      note: t(
        "문서·브러시 픽셀의 권위는 없고 '선택 오버레이 섬'은 이제 native-canvas2d-overlay가 단독 소유합니다(렌더러 역할 원장, ADR-0003).",
        "No authority over document or brush pixels; native-canvas2d-overlay now solely owns the selection-overlay island (renderer role ledger, ADR-0003).",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/render/studio-native-scene-overlay-provider.ts",
      "apps/web/src/domains/creator/workspace/StudioPixiSceneOverlayHost.tsx",
      "docs/engines/renderer-roles.md",
      "docs/adr/0003-one-primary-surface-owner.md",
    ],
  },
  {
    id: "perfect-freehand-lazy-brush",
    name: "perfect-freehand · lazy-brush",
    status: "live",
    link: { title: "perfect-freehand", url: "https://github.com/steveruizok/perfect-freehand" },
    asOf: AS_OF,
    cells: {
      role: t(
        "펜 압력과 속도로 굵기가 달라지는 잉크 선의 윤곽을 계산하고(perfect-freehand), 손떨림을 줄여 선이 끈에 끌려오듯 따라오게 합니다(lazy-brush).",
        "Computes the outline of an ink line whose width follows pen pressure and speed (perfect-freehand), and smooths hand tremor so the line trails the pen as if pulled on a string (lazy-brush).",
      ),
      license: same("MIT"),
      mode: t("런타임 · 정적", "Runtime · static"),
      note: t(
        "ADR-0009: 출하 잉킹 레인은 Perfect Freehand + Kurbo 프록시이고 Google Ink는 후보입니다. 일반 펜의 기본은 연속 잉크(webgpu-causal-ink)이고 perfect-freehand는 G펜·퍼펙트 계열 펜입니다. 연필·수채 같은 자연매체나 복합 브러시를 대신하지는 못합니다(조사 문서 E10). lazy-brush는 마우스, 펜, 터치별로 켜고 끕니다.",
        "ADR-0009: the shipping inking lane is Perfect Freehand plus a Kurbo proxy, with Google Ink as a candidate. The ordinary pen defaults to the continuous-ink (webgpu-causal-ink) path, and perfect-freehand serves the G-pen and perfect-ink families. It cannot replace natural media such as pencil or watercolor, or compound brushes (survey E10). lazy-brush can be toggled per mouse, pen or touch.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/workspace/perfect-freehand.ts",
      "apps/web/src/domains/creator/workspace/lazy-brush-stabilizer.ts",
      "docs/adr/0009-google-ink-poc-gate-and-fallback.md",
      "docs/candidates/engine-portfolio/capability-survey.md",
    ],
  },
  {
    id: "hokusai",
    name: "Hokusai",
    status: "experimental",
    link: { title: "Hokusai (reearth)", url: "https://github.com/reearth/hokusai" },
    asOf: AS_OF,
    cells: {
      role: t(
        "연필, 목탄, 수채, 유화처럼 번지고 겹치는 '자연매체' 브러시를 계산하는 Rust 엔진(reearth/hokusai 0.3.0). 얇은 Rust 래퍼를 직접 만들어 WASM으로 빌드하고 Worker에서 돌립니다.",
        "A Rust engine (reearth/hokusai 0.3.0) that computes natural-media brushes that blend and layer, such as pencil, charcoal, watercolor and oil. We wrote a thin Rust wrapper, build it to WASM and run it in a Worker.",
      ),
      license: same("MIT OR Apache-2.0"),
      mode: same("Rust → WASM · Worker"),
      note: t(
        "libmypaint와 풀사이즈로 비교한 실측(2026-08-09)에서 수채는 품질 gate를 통과하지 못했고 처리량은 libmypaint의 0.318배(수채)·0.097배(잉크)였습니다. 우열을 말하지 않습니다. 상류 wasm 래퍼는 흰 바탕 합성 때문에 쓰지 않았습니다.",
        "In a full-size comparison with libmypaint (2026-08-09) the watercolor profile failed the quality gate and throughput was 0.318x (wash) and 0.097x (ink) of libmypaint's, so we claim no winner. The upstream wasm wrapper is not used because it composites over white.",
      ),
    },
    evidence: [
      "packages/studio-hokusai-wasm/Cargo.toml",
      "packages/studio-hokusai-wasm/README.md",
      "apps/web/src/domains/creator/render/studio-hokusai-natural-media.worker.ts",
      "docs/candidates/engine-portfolio/capability-survey.md",
      "docs/adr/0011-v12-frontier-quarantine-ledger.md",
    ],
  },
  {
    id: "libmypaint",
    name: "libmypaint",
    status: "reference-only",
    link: { title: "libmypaint", url: "https://github.com/mypaint/libmypaint" },
    asOf: AS_OF,
    cells: {
      role: t(
        "오래 쓰여 온 오픈소스 브러시 엔진(MyPaint). 펜의 기본 그리기 엔진은 아닙니다. Hokusai 결과를 견주는 '기준선'(parity·golden)이자, 인스펙터의 '선택 획 네이티브 변환'에서 고르는 기본 엔진(결과가 문서에 들어간다)입니다.",
        "A long-established open-source brush engine (MyPaint). It is not the pen's default drawing engine; it is the baseline (parity and golden images) for judging Hokusai output and the default engine of the Inspector's native stroke conversion, whose result goes into the document.",
      ),
      license: same("ISC"),
      mode: t("WASM · 비교 기준선·선택 획 변환", "WASM · comparison baseline and stroke conversion"),
      note: t(
        "v1.6.1을 직접 컴파일한 약 83KB wasm입니다. 렌더러 역할 원장은 '비교 전용'으로 분류하고 호출부 0건이라 적지만, 선택 획 변환 Worker가 loadLibMypaint를 기본 선택값으로 불러 그 비고와 어긋납니다.",
        "A wasm of about 83 KB compiled directly from v1.6.1. The renderer role ledger classes it as comparison-only and notes zero call sites, but the stroke-conversion Worker calls loadLibMypaint for its default choice, which contradicts that note.",
      ),
    },
    evidence: [
      "packages/studio-brush-platform/src/libmypaint/index.ts",
      "apps/web/src/domains/creator/brush/studio-native-brush-probe.worker.ts",
      "apps/web/src/domains/creator/brush/StudioNativeBrushEngineProbe.tsx",
      "docs/engines/renderer-roles.md",
      "docs/adr/0011-v12-frontier-quarantine-ledger.md",
    ],
  },
  {
    id: "vello-thorvg",
    name: "Vello · ThorVG",
    status: "configured",
    link: { title: "Vello", url: "https://github.com/linebender/vello" },
    asOf: AS_OF,
    cells: {
      role: t(
        "Rust로 만든 GPU 벡터 그래픽 엔진 Vello와 SVG·Lottie 전문 엔진 ThorVG. SVG는 그리기 전에 한쪽을 골라 맡기고, 실패해도 다른 엔진으로 자동 전환하지 않습니다.",
        "Vello, a GPU vector-graphics engine written in Rust, and ThorVG, a specialist for SVG and Lottie. An SVG is assigned to one of them before drawing, and a failure never triggers an automatic switch to the other engine.",
      ),
      license: same("Apache-2.0 OR MIT · MIT"),
      mode: t("Rust·C++ → WASM · 지연 로드", "Rust and C++ to WASM · lazy"),
      note: t(
        "Vello는 알파 단계라 '명시 선택형' provider이고 /studio의 문서 표시는 Skia WebGL2가 맡습니다. SVG 미리보기의 Vello 쪽 픽셀은 CPU판(vello_cpu)이 그립니다. GPU판과 Velato(Lottie)·ThorVG의 Lottie는 제품 호출부 0건입니다. ThorVG wasm은 npm 바이트를 그대로 복사해 INTEGRITY.sha256로 고정했습니다.",
        "Vello is alpha-stage, so it is an explicit-choice provider, and Skia WebGL2 owns document display in /studio. In the SVG preview the Vello side draws real pixels through the CPU build (vello_cpu). The GPU build, Velato (Lottie) and ThorVG's Lottie have zero product call sites. The ThorVG wasm is a byte copy of the npm package, pinned by INTEGRITY.sha256.",
      ),
    },
    evidence: [
      "docs/engines/renderer-roles.md",
      "docs/engines/vello-baseline.md",
      "crates/studio-engine-vello",
      "packages/studio-engine-thorvg/wasm/INTEGRITY.sha256",
      "apps/web/src/domains/creator/workspace/svg-product-provider-plan.ts",
    ],
  },
  {
    id: "p5-brush",
    name: "p5.brush",
    status: "configured",
    link: { title: "p5.brush", url: "https://github.com/acamposuribe/p5.brush" },
    asOf: AS_OF,
    cells: {
      role: t(
        "수채 번짐·flow-field(흐름선)·해칭 같은 절차적 아티스틱 브러시. 전용 Worker 안의 숨은 캔버스에서 그린 뒤 결과만 가져옵니다.",
        "Procedural artistic brushes such as watercolor fills, flow fields and hatching. It draws on a hidden canvas inside a dedicated Worker and hands back only the result.",
      ),
      license: same("MIT"),
      mode: t("Worker · OffscreenCanvas", "Worker · OffscreenCanvas"),
      note: t(
        "p5 본체(LGPL-2.1)는 번들하지 않고 p5.brush/standalone만 씁니다. pnpm 패치 1개로, 같은 시드인데 소프트웨어 WebGL에서 픽셀이 달라지던 비결정성을 없앴습니다. 모듈 전역 상태 때문에 모든 호출을 한 줄로 세웁니다.",
        "The p5 core (LGPL-2.1) is not bundled; only p5.brush/standalone is used. One pnpm patch removed nondeterminism that made pixels differ in software WebGL with the same seed. Module-level global state forces every call into a single queue.",
      ),
    },
    evidence: [
      "patches/p5.brush@2.2.1.patch",
      "apps/web/src/domains/creator/brush/studio-p5-brush-standalone-runtime-adapter.ts",
      "scripts/verify-studio-p5-brush-real-runtime.test.ts",
      "docs/engines/renderer-roles.md",
    ],
  },
  {
    id: "mixbox",
    name: "ToonStudio Latent Pigment",
    status: "live",
    asOf: "2026-11-05",
    cells: {
      role: t(
        "자체 잠재 안료 혼색 엔진. 안료 4종 농도와 RGB 잔차를 보간하며, 이전 Mixbox 브러시의 안료 실행도 이 엔진으로 연결합니다.",
        "An independently implemented latent pigment mixer. It interpolates four pigment concentrations and RGB residuals and also serves the pigment path of former Mixbox brushes.",
      ),
      license: same("Project license"),
      mode: t("런타임 · 자체 TypeScript", "Runtime · project-authored TypeScript"),
      note: t(
        "외부 Mixbox 패키지, 코드, LUT를 사용하지 않습니다. 이전 브러시의 식별자, 입력, 형상 설정은 보존하며 새 혼색 결과는 원본 Mixbox와 다를 수 있습니다. 저장된 획과 새로 그리는 획을 구분해야 합니다.",
        "Does not use the external Mixbox package, code or LUT. Former brush identifiers, input and geometry settings are preserved; newly mixed colors may differ from Mixbox. Previously stored strokes and newly drawn strokes must be distinguished.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/brush/stroke-sandbox/pigment/latent-pigment-mixer.ts",
      "apps/web/src/domains/creator/brush/stroke-sandbox/brush-studio-pigment-provider.ts",
      "apps/web/src/domains/creator/brush/stroke-sandbox/brush-studio-license-profile.ts",
      "docs/features/latent-pigment-mixing.md",
    ],
  },
  {
    id: "google-ink",
    name: "Google Ink",
    status: "experimental",
    link: { title: "Google Ink", url: "https://github.com/google/ink" },
    asOf: AS_OF,
    cells: {
      role: t(
        "구글의 잉크 브러시 라이브러리. 입력 점을 다듬는 모델러와 획을 삼각형 메시로 만드는 생성기를 WASM으로 직접 빌드했습니다. 생성기는 확정 획이 아니라 획 끝 '예측 꼬리'를 보여 주는 보조 미리보기에만 연결했고, 모델러는 로더, 시험, 벤치와 관측용 접점까지입니다.",
        "Google's ink-brush library. We build its input modeler, which smooths input points, and its mesh generator, which turns strokes into triangle meshes, to WASM ourselves. The generator is wired only into an auxiliary preview of the stroke's predicted tail, not into committed strokes; the modeler stops at a loader, tests, benchmarks and an observation-only seam.",
      ),
      license: same("Apache-2.0"),
      mode: t("C++ → WASM · 자체 빌드", "C++ to WASM · self-built"),
      note: t(
        "레지스트리 판정은 'PoC 후 주력 후보'이고 ADR-0009도 PoC 게이트 뒤 후보로 둡니다. 제품 승격은 실기기 블라인드 품질 게이트가 남았습니다. Bazel 전용이라 76개 소스를 em++로 직접 빌드하며 재빌드에는 저장소 밖 ~/toolchains/ink 클론이 필요합니다.",
        "The registry verdict is 'main candidate after PoC', and ADR-0009 also keeps it a candidate behind a PoC gate. Product promotion still waits for a real-device blind quality gate. Upstream is Bazel-only, so 76 translation units are built directly with em++, and a rebuild needs a clone at ~/toolchains/ink outside the repository.",
      ),
    },
    evidence: [
      "packages/studio-brush-platform/src/ink-mesh/README.md",
      "packages/studio-brush-platform/src/ink-modeler/README.md",
      "docs/adr/0009-google-ink-poc-gate-and-fallback.md",
      "packages/studio-engine-registry/src/manifest/providers.json",
      "apps/web/src/domains/creator/brush/studio-ink-mesh-live-preview.ts",
      "apps/web/src/domains/creator/live/studio-live-ink-stabilizer-plan.ts",
    ],
  },
  {
    id: "vector-geometry",
    name: "Paper.js · Rough.js · polygon-clipping",
    status: "live",
    link: { title: "Paper.js", url: "https://paperjs.org/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "벡터 도형을 계산하는 수학 도구 모음: 경로 정리·평탄화(Paper.js), 말풍선 등 다각형 합치기(polygon-clipping). 도형 합치기·빼기 자체는 CanvasKit PathOps(Worker)가 맡는다, 손으로 그린 듯한 도형(Rough.js). 곡선 맞춤용 bezier-js, fit-curve, simplify-js는 코드와 테스트뿐 제품 화면에 연결하지 않았습니다.",
        "A kit of vector math: tidying and flattening paths (Paper.js), polygon merging for speech bubbles and the like (polygon-clipping); merging and subtracting shapes themselves is done by CanvasKit PathOps (in a Worker) and hand-drawn-looking shapes (Rough.js). bezier-js, fit-curve and simplify-js, meant for curve fitting and simplification, exist in code and tests only and are not wired to a product screen.",
      ),
      license: same("MIT"),
      mode: t("런타임 · 지연 로드", "Runtime · lazy"),
      note: t(
        "Paper.js는 PaperScope 하나에 가두고 작업마다 Project를 만들어 끝나면 지워, 라이브러리 객체가 경계 밖으로 나가지 않습니다. Rough.js는 도형의 '스케치 표현'을 단독으로 맡습니다(원장). 곡선 맞춤 3종은 drawing/vector-ink-geometry.ts에 있고 값으로 import하는 곳은 테스트뿐입니다.",
        "Paper.js is confined to one PaperScope, and each job creates and then removes a Project, so library objects never cross the boundary. Rough.js solely owns the sketch presentation of shapes (ledger). The three curve-fitting packages sit in drawing/vector-ink-geometry.ts, and only tests import it as values.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/render/studio-engine-vector-geometry-provider.ts",
      "apps/web/src/domains/creator/studio-path-boolean.ts",
      "apps/web/src/domains/creator/drawing/vector-ink-geometry.ts",
      "apps/web/src/domains/creator/workspace/rough-shape.ts",
    ],
  },
  {
    id: "phaser",
    name: "Phaser",
    status: "live",
    link: { title: "Phaser", url: "https://phaser.io/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "가상 스튜디오 2D 공간의 이동, 카메라, 충돌을 맡는 2D 게임 엔진. 캐릭터 아트 런타임 모듈도 라이브러리로 씁니다.",
        "The 2D game engine that drives movement, camera and collisions in the virtual studio's 2D space. The character art runtime modules also use it as a library.",
      ),
      license: same("MIT"),
      mode: t("런타임 · 동적 import", "Runtime · dynamic import"),
      note: t(
        "리뷰, 권한, 승인의 권위는 Phaser가 아니라 ADR-0022의 별도 시스템이 가집니다(문서의 'Phaser는 표시만'은 리뷰 어댑터 한정). 렌더러 역할 원장의 범위 밖입니다.",
        "Authority over review, permissions and approvals belongs to a separate system (ADR-0022), not to Phaser (the docs' 'Phaser only displays' is limited to the review adapter). It sits outside the renderer role ledger.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/virtual-space/studio-virtual-space-scene-art-runtime.ts",
      "docs/studio/virtual-studio-world-authoring.md",
      "docs/studio/virtual-studio-benchmark-20260920.md",
    ],
  },
];

/** 3D */
const THREE_D_ROWS: readonly EngineeringMapRow[] = [
  {
    id: "three-js",
    name: "three.js · three-vrm · React Three Fiber",
    status: "live",
    link: { title: "three.js", url: "https://threejs.org/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "브라우저에서 3D 장면(배경, 마네킹, 포즈)을 그리는 라이브러리(three.js), VRM 캐릭터 파일을 읽어 표정·뼈대를 움직이는 부품(three-vrm), 이를 React 방식으로 쓰게 해 주는 R3F와 drei.",
        "A library that draws 3D scenes in the browser (backgrounds, mannequins, poses), the part that reads VRM character files and drives expressions and bones (three-vrm), and R3F with drei, which let React drive it.",
      ),
      license: same("MIT"),
      mode: t("지연 로드 · WebGL2", "Lazy · WebGL2"),
      note: t(
        "3D 런타임이 Studio 첫 화면 번들로 돌아오면 번들 검사가 실패합니다. 캐릭터 경로는 MToon 색 차이(최대 125/255) 때문에 WebGL2로 고정했습니다(ADR-0026). R3F는 pnpm 패치를 받았습니다. 번들 VRM 모델은 각자 이용조건이 LICENSES.md에 있습니다.",
        "The bundle check fails if the 3D runtime returns to the Studio first-screen bundle. The character path is pinned to WebGL2 because MToon colors differ by up to 125/255 between WebGPU and WebGL2 (ADR-0026). R3F carries a pnpm patch. Each bundled VRM model lists its own terms in LICENSES.md.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-shared-vrm-runtime.ts",
      "apps/web/src/domains/creator/vrm/StudioVrmPoserViewport.tsx",
      "apps/web/public/vrm/LICENSES.md",
      "docs/adr/0026-labs-experimental-apps-engine-selection-and-promotion.md",
      "patches/@react-three__fiber@9.6.1.patch",
      "scripts/check-studio-bundle.mjs",
    ],
  },
  {
    id: "babylon-js",
    name: "Babylon.js",
    status: "live",
    link: { title: "Babylon.js", url: "https://www.babylonjs.com/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "또 하나의 3D 엔진. 제품에서는 배경 3D의 법선(표면 방향) 맵과 산출물을 뽑는 '스페셜리스트'로만 쓰고, 실험 앱 character-lab에서는 주 엔진입니다.",
        "A second 3D engine. In the product it is used only as a specialist that extracts normal maps (surface direction) and output artifacts for the 3D background; in the experimental character-lab app it is the main engine.",
      ),
      license: same("Apache-2.0"),
      mode: t("지연 로드 · 단일 청크", "Lazy · single chunk"),
      note: t(
        "번들 검사가 앱 진입점·Studio 경로·배경 3D 편집기에 Babylon이 정적으로 들어오는 것을 막습니다. 실험 앱은 운영 배포 대상이 아니며 ADR-0026은 Proposed 상태입니다. 비교 대상 PlayCanvas가 운영 산출물에 섞여도 번들 검사가 실패합니다.",
        "The bundle check blocks Babylon from entering the app entry, Studio routes or the 3D background editor statically. The experimental app is not a production deploy target and ADR-0026 is Proposed. The bundle check also fails if the evaluated engine PlayCanvas leaks into production output.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-babylon-specialist-entry.ts",
      "scripts/check-studio-bundle.mjs",
      "apps/web/config/vite-manual-chunks.ts",
      "docs/adr/0026-labs-experimental-apps-engine-selection-and-promotion.md",
      "docs/reports/character-lab-engine-alternatives-2026-10-01.md",
    ],
  },
  {
    id: "gltf-transform-stack",
    name: "glTF Transform · meshoptimizer · ktx2-encoder",
    status: "live",
    link: { title: "glTF Transform", url: "https://gltf-transform.dev/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "3D 모델 파일(GLB)을 가볍게 만드는 도구들: 구조 편집·압축(glTF Transform), 멀리 있는 물체를 단순하게 보이는 단계별 모델(LOD)과 압축(meshoptimizer), 텍스처 압축(KTX2). BG3D 프로 스위트의 에셋 도구 패널에서 Worker로 돌립니다.",
        "Tools that slim down 3D model files (GLB): structure editing and compression (glTF Transform), distance-based simplified versions (LOD) and compression (meshoptimizer), and texture compression (KTX2). They run in a Worker from the asset tools panel of the BG3D Pro suite.",
      ),
      license: same("MIT"),
      mode: t("Worker · 작업마다 1개", "Worker · one per job"),
      note: t(
        "pnpm 패치 2개: glTF Transform은 Function()을 쓰는 이미지 커널을 호출할 때 불러오게 미루고, ktx2-encoder는 new Function 2곳을 걷어냈습니다(운영 CSP에 unsafe-eval이 없습니다). 실측은 합성 샘플 기준이라 임의 자산으로 일반화하지 않습니다.",
        "Two pnpm patches: glTF Transform defers an image kernel that uses Function() until it is called, and ktx2-encoder drops two new Function sites (production CSP has no unsafe-eval). Measurements use synthetic samples and must not be generalized to arbitrary assets.",
      ),
    },
    evidence: [
      "patches/@gltf-transform__functions@4.4.2.patch",
      "patches/ktx2-encoder@0.6.0.patch",
      "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/specialist-assets.ts",
      "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/specialist.worker.ts",
      "docs/reports/studio-scene3d-specialist-toolchain-2026-09-19.md",
    ],
  },
  {
    id: "manifold-csg",
    name: "Manifold · three-bvh-csg",
    status: "live",
    link: { title: "Manifold", url: "https://github.com/elalish/manifold" },
    asOf: AS_OF,
    cells: {
      role: t(
        "3D 도형을 합치고 빼고 겹친 부분만 남기는 불리언 연산. 빠른 미리보기는 three-bvh-csg, 구멍 없이 단단한 결과가 필요하면 Manifold(WASM)를 씁니다.",
        "Boolean operations that merge, subtract or intersect 3D shapes. three-bvh-csg gives a fast preview; Manifold (WASM) is used when a watertight, solid result is needed.",
      ),
      license: same("Apache-2.0 · MIT"),
      mode: t("WASM · Worker", "WASM · Worker"),
      note: t(
        "Worker는 에셋 도구에서만 쓰고 하이브리드 DCC 불리언은 화면 스레드에서 돕니다. manifold-3d는 pnpm 패치로 new Function 2곳을 정적 코드로 바꿔(패치 전 2건, 후 0건) unsafe-eval 없이 돕니다. 운영 CSP가 허용하는 것은 wasm-unsafe-eval뿐이기 때문입니다.",
        "Workers are used only by the asset tools; the Hybrid DCC boolean runs on the main thread. A pnpm patch replaces two new Function sites in manifold-3d with static code (2 before, 0 after), so it runs without unsafe-eval. The production CSP allows only wasm-unsafe-eval.",
      ),
    },
    evidence: [
      "patches/manifold-3d@3.5.1.patch",
      "apps/web/src/domains/creator/workspace/manifold-mesh-provider.ts",
      "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/specialist-csg.ts",
      "apps/web/public/_headers",
    ],
  },
  {
    id: "rapier-recast-ik",
    name: "Rapier · recast-navigation · closed-chain-ik",
    status: "live",
    link: { title: "Rapier", url: "https://rapier.rs/" },
    asOf: AS_OF,
    cells: {
      role: t(
        "3D 속 움직임 계산: 충돌·중력 같은 물리(Rapier), 걸어 다닐 수 있는 길 만들기(recast-navigation), 리깅된 GLB의 관절 체인을 목표점에 맞추는 IK 풀이(closed-chain-ik, 에셋 도구용이며 VRM 손발 IK는 아님).",
        "Motion math in 3D: physics such as collisions and gravity (Rapier), generating walkable paths (recast-navigation) and IK solving that fits a rigged GLB's joint chain to a target (closed-chain-ik; an asset-tool feature, not VRM hand and foot IK).",
      ),
      license: same("Apache-2.0 · MIT"),
      mode: t("WASM · Worker", "WASM · Worker"),
      note: t(
        "Rapier는 결정성과 WASM 내장을 갖춘 deterministic-compat 변형입니다. ADR-0026은 캐릭터 물리의 1급 엔진을 자체 PBD/XPBD 솔버로 두고 Rapier는 소품·접지 보조로 한정합니다(ADR 상태 Proposed).",
        "Rapier is the deterministic-compat variant with embedded WASM. ADR-0026 makes our own PBD/XPBD solver the first-class character physics and limits Rapier to props and ground contact (the ADR is Proposed).",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-physics.worker.ts",
      "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/specialist-navigation.ts",
      "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/specialist-ik.ts",
      "docs/adr/0026-labs-experimental-apps-engine-selection-and-promotion.md",
    ],
  },
  {
    id: "cad-model-importers",
    name: "rhino3dm · web-ifc · openskp · Spark",
    status: "live",
    link: { title: "rhino3dm", url: "https://github.com/mcneel/rhino3dm" },
    asOf: AS_OF,
    cells: {
      role: t(
        "다른 프로그램의 3D 파일을 열어 쓰기: Rhino(3DM·NURBS), 건축 모델(IFC), SketchUp(.skp를 GLB로 변환), 그리고 가우시안 스플랫(사진을 3D 점구름처럼 보여 주는 방식) 참고 뷰어(Spark).",
        "Opening 3D files from other programs: Rhino (3DM, NURBS), architectural models (IFC), SketchUp (.skp converted to GLB), and a reference viewer for Gaussian splats, a way of showing photos as a 3D point cloud (Spark).",
      ),
      license: same("MIT · MPL-2.0"),
      mode: t("WASM · 지연 로드", "WASM · lazy"),
      note: t(
        "web-ifc는 MPL-2.0이라 파일 단위로 공개 의무가 붙습니다. 수정하지 않고 쓰며, 수정 여부를 기록하고 소스 제공 의무를 배포 전에 확인한다고 설계 문서가 적었습니다. Spark는 참고 뷰어로만 연결돼 있습니다.",
        "web-ifc is MPL-2.0, whose disclosure duty applies per file. It is used unmodified, and the design doc says to record whether MPL files were modified and to check source-availability duties before release. Spark is wired only as a reference viewer.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/studio-rhino3dm-nurbs.ts",
      "apps/web/src/domains/creator/studio-web-ifc-city.ts",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-skp-converter.ts",
      "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/splat-reference-runtime.ts",
      "docs/studio-hybrid-dcc-engine-architecture-2026-08-02.md",
    ],
  },
  {
    id: "opencascade-js",
    name: "opencascade.js",
    status: "live",
    link: { title: "opencascade.js", url: "https://github.com/donalffons/opencascade.js" },
    asOf: AS_OF,
    cells: {
      role: t(
        "산업용 CAD 엔진(OpenCascade)을 WASM으로 옮긴 것. 정밀한 불리언·질량 계산이 필요할 때만 쓰는 선택형 provider로, 하이브리드 DCC 작업공간이 지연 로드합니다.",
        "The industrial CAD engine OpenCascade compiled to WASM. An optional provider for precise booleans and mass properties, lazy-loaded by the hybrid DCC workspace.",
      ),
      license: same("LGPL-2.1-only"),
      mode: t("WASM · 지연 로드 · 비수정", "WASM · lazy · unmodified"),
      note: t(
        "LGPL이라 비수정 npm 아티팩트를 독립 모듈로 두고 교체·재빌드 절차를 문서에 적었습니다. wasm이 약 65.9MB라 정적 자산 한도(25MiB)를 넘어 R2에서 압축 서빙합니다. 문서에 '법무 최종 확인 대기'가 적혀 있습니다.",
        "Because it is LGPL, the unmodified npm artifact stays an independent module and the docs record how to replace or rebuild it. The wasm is about 65.9 MB, over the 25 MiB static-asset limit, so it is served compressed from R2. The doc says legal review is pending final counsel confirmation.",
      ),
    },
    evidence: [
      "docs/third-party/opencascade-lgpl.md",
      "apps/web/src/domains/creator/scene-3d/occt-wasm-facade.ts",
      "deploy/cloudflare-static/README.md",
    ],
  },
  {
    id: "bvh-xatlas-unconnected",
    name: "three-mesh-bvh · xatlasjs",
    status: "experimental",
    link: { title: "three-mesh-bvh", url: "https://github.com/gkjohnson/three-mesh-bvh" },
    asOf: AS_OF,
    cells: {
      role: t(
        "3D 광선 맞추기 가속(three-mesh-bvh)과 UV 자동 펼치기(xatlas — 3D 표면을 2D 그림판 위로 펴는 일). three-mesh-bvh provider는 캐릭터 작업대의 3D 펜 선(대칭 그리기·지우개 판정)에 연결했고, xatlas provider는 아직 테스트까지만 있습니다.",
        "Ray-casting acceleration for 3D (three-mesh-bvh) and automatic UV unwrapping (xatlas, which flattens a 3D surface onto a 2D sheet). The three-mesh-bvh provider is wired into the character workbench's 3D pen lines (symmetric drawing and eraser hit tests); the xatlas provider still has tests only.",
      ),
      license: same("MIT"),
      mode: t("Worker · 지연 로드 · xatlas provider 미연결", "Worker · lazy load · xatlas provider not wired in"),
      note: t(
        "xatlasjs는 provider와 테스트만 있고 제품에 연결하지 않았습니다. three-mesh-bvh는 우리가 만든 가속 provider를 3D 펜 선이 필요할 때만 불러오고(character-surface-ink-bvh.ts), 불리언 연산 라이브러리 three-bvh-csg도 내부에서 쓰므로 CSG Worker 번들에도 들어 있습니다.",
        "xatlasjs has a provider and tests only and is not wired into the product. For three-mesh-bvh, the 3D pen lines load our acceleration provider only when needed (character-surface-ink-bvh.ts), and the boolean library three-bvh-csg also uses the package internally, so it ships in the CSG Worker bundle as well.",
      ),
    },
    evidence: [
      "apps/web/src/domains/creator/studio-three-mesh-bvh-provider.ts",
      "apps/web/src/domains/creator/character-platform/surface-ink/character-surface-ink-bvh.ts",
      "apps/web/src/domains/creator/xatlas-uv/studio-xatlas-uv-provider.ts",
      "apps/web/src/domains/creator/xatlas-uv/studio-xatlas-uv-provider.worker.ts",
      "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/specialist-csg.ts",
    ],
  },
];

export const OPEN_SOURCE_ROWS: readonly EngineeringMapRow[] = [
  ...APP_AND_STORAGE_ROWS,
  ...TWO_D_ROWS,
  ...THREE_D_ROWS,
  ...OPEN_SOURCE_ROWS_MORE,
];
