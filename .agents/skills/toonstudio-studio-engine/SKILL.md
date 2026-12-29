---
name: toonstudio-studio-engine
description: ToonStudio 2D/3D 스튜디오 에디터 런타임 권위와 번들·파일 크기 가드를 지키는 스킬. Konva 입력 권위, SQLite WASM+OPFS 내구성, Vello/Skia/ThorVG 역할 경계, 800줄 파일 제한, check:studio-eager-graph, check:studio-bundle, 사용자 의도 기반 지연 로드 경계를 관리한다.
---

# ToonStudio 스튜디오 런타임·번들 예산 가드 (`toonstudio-studio-engine`)

이 스킬은 `apps/web/src/domains/creator/*`, `packages/studio-*`, `crates/studio-engine-*`, 스튜디오 라우트 및 에디터 런타임 코드를 수정·추가·분해할 때 사용한다.

- 권위 원장(단일 출처): `packages/studio-engine-registry/src/renderer-roles.ts`
- 자동 생성 문서: `docs/engines/renderer-roles.md` (직접 편집 금지, `pnpm generate:studio-renderer-roles`로 생성)
- 경계·패턴 문서: `docs/architecture/studio-current-boundaries.md`, `docs/engineering/code-structure-and-bundle-patterns.md`

## 1. 렌더러·입력·저장 권위 경계 (단독 소유 불변식)

모든 권위는 정확히 하나의 `primary` 소유자를 가진다. `provider`, `reference`, `lab` 엔진은 단독 권위를 가질 수 없으며, 실패 뒤 다른 엔진을 몰래 재실행하는 자동 폴백을 금지한다.

| 권위 | 현재 `primary` 소유자 | 핵심 경계 |
| --- | --- | --- |
| `document-display` · `pointer-input` · `selection-transform-chrome` | **Konva** (`StudioCanvasViewport.tsx`) | 문서 표시, 포인터 hit-test, 선택·변형 크롬 |
| `raster-brush-commit` | **Canvas2D `StudioDrawNode`** | 획 시작 시 레인 1개 고정(fail-visible), 중간 레인 전환 금지 |
| `document-vector-island` | **Skia/CanvasKit WebGL2** (`skia-document-webgl2`) | 승인된 선화·마커·벡터 문서 retained surface (전면 교체 아님) |
| `path-ops-quality` | **Skia/CanvasKit** (`canvaskit` Worker) | PathOps·stroke expansion 품질 연산(문서·라이브 프레임 권위 아님, SVG path 왕복) |
| `natural-media` | **Hokusai WASM** (Dedicated Worker) | 연필·목탄·유화·수채 `.myb` 정본 |
| `stroke-geometry` | **perfect-freehand** | 결정적 필압 외곽선 기하 |
| `selection-overlay-island` | **Native Canvas 2D** (`native-canvas2d-overlay`) | `pointer-events: none` 투명 오버레이 전용(2D 컨텍스트 부재 시 fail-closed, `pixi.js` 제거됨) |
| `scene-3d` / `scene-3d-specialist` | **Three.js+three-vrm** / **Babylon.js** | 3D 기본 장면 / 명시 선택 전문 capture pass(Three 실패 자동 폴백 금지) |

### 명시 선택 `provider` 및 `lab` 경계
- **Vello (`vello-classic-gpu`, `vello-cpu`, `vello-hybrid-sparse`)**: 명시 선택 `provider`다. GPU 실패 뒤 Classic이나 CPU로 자동 전환하지 않는다. WebGPU 시뮬레이션·보조 런타임은 `studio-gpu-fabric.ts`의 공유 리스(`acquireStudioSharedWebGpuLease`)를 임대한다.
- **ThorVG (`thorvg-webcanvas`)**: Vello strict SVG subset 밖의 안전한 filter·mask·text 자산을 렌더 전에 명시 선택하는 `provider`다. WebGPU/WebGL/software 중 하나를 사전 고정하며, WASM 자산은 `pnpm run prepare:thorvg-wasm`으로 준비한다.
- **`lab` 엔진(`velato-lottie`, `wesl`)**: `apps/web/src/`, `apps/`의 비테스트 소스에서 import·심볼 호출이 **0건**이어야 한다(`pnpm run verify:studio-renderer-roles`가 차단).

### 문서·명령·로컬 내구성 권위
- 저장 권위는 렌더러 객체가 아니라 직렬화 가능한 **문서와 명령(Command)**이다.
- **transient preview**: pointer-move 중 문서·history·autosave·CRDT에 직접 쓰지 않는다.
- **durable commit**: pointer-up 또는 명시 실행 경계에서 정확히 1회 커밋한다.
- **로컬 내구성 권위**: `UI/runtime → Studio local DB client → Dedicated Worker → SQLite WASM → OPFS SAH-pool`.
  - 서비스 워커 캐시는 앱 자산 보관용이며 사용자 문서 저장 권위가 아니다.
  - `localStorage`·`IndexedDB`는 명시적 호환 가져오기, 탭 범위 설정, 정리 또는 검증된 폴백에만 남긴다.
  - `/studio`는 COOP `same-origin`, COEP `credentialless` 격리 헤더를 유지한다(`config/http-response-headers.json`).

## 2. 800줄 파일 제한 및 거대 파일 분해 규칙

`scripts/check-source-file-size.mjs` + `scripts/source-file-size-baseline.json`이 저장소 전체 소스를 0.5초 안에 검사한다.

1. **신규·기준선 밖 모든 소스 파일은 800줄 이하**여야 한다(훅 모듈은 `studio-cuttoon-editor/runtime/` 기준 **300줄 상한** 준수).
2. **기준선에 기록된 기존 초과 파일은 단 1줄도 늘릴 수 없다.** 신규 로직은 새 슬라이스 파일로 분리하고 기존 거대 파일에는 호출만 남긴다.
3. **새 `// @ts-nocheck` 지시문 추가를 금지한다.**
4. 파일은 역할 하나로 나눈다: 순수 로직(`.ts`), 상태 훅(`use*.ts`), 표시 컴포넌트(`.tsx`), 타입/상수(`*-types.ts`), 지연 경계(`*-loader.ts`).
5. **거대 파일 분해 4단계(동작 보존)**: `추출 → 재노출(export { ... } from) → 호출처 이전 → 재노출 제거` 후 `--tighten`으로 기준선을 하향 잠근다. 이동과 동작 변경을 한 커밋에 섞지 않는다.

## 3. 정적 진입 그래프와 지연 로드 경계

`check:studio-eager-graph`는 빌드 없이 3~5초 만에 앱 셸(`apps/web/index.html`)과 Studio 어댑터(`studio-legacy-editor-adapter.tsx`)의 정적 import 폐포를 계산한다. 여유분이 매우 작으므로 새 코드를 추가할 때 반드시 아래 패턴을 따른다.

- **금지 도메인 정적 도달 차단**: Studio 초기 정적 그래프에 `vrm`, `bg3d`, `character-platform`, `hybrid-dcc`, `scene3d`, `scene-3d`, `virtual-space`, `lift3d`, `market` 등 무거운 도메인을 정적 import로 끌어오지 않는다.
- **배럴(`index.ts`) 신설 금지**: 배럴 재노출은 지연 청크를 정적 간선으로 묶어 지연 로딩을 무효화(`lazyInvalidated`)한다.
- **사용자 의도 시점 지연 로드 3패턴**:
  1. 라우트 단위: `apps/web/src/shared/lib/lazy-retry.ts`의 `lazyRetry(() => import(...), "ChunkId")`
  2. 패널·도구 단위: `apps/web/src/domains/creator/workspace/intent-lazy-loader.ts`의 `createStudioIntentLazyLoader`로 `load`/`preload` 쌍 제공 (`hover`·`focus`·`pointer` 의도 신호에서만 `preload`)
  3. 비-React 런타임: `*-loader.ts`에서 캐시된 `Promise` + 실패 시 캐시 초기화(타입만 `import type`, 구현 정적 import 금지)
- **드로잉 핫패스 보호**: 브러시·포인터·캔버스 합성 핫패스는 번들 바이트를 이유로 무리하게 분할·지연하지 않는다.
- **전문 엔진 1-hop 격리(`check:studio-bundle`)**: `StudioBackground3D`, `studio-bg3d-babylon-specialist-entry.ts`, `studio-bg3d-three-webgpu-entry.ts`, `studio-bg3d-shot-batch-runtime.ts`, SVG/PSD/CRDT/WebRTC/Worker 경계는 승인된 1-hop 동적 경계 밖에서 공유·정적 import할 수 없다.

## 4. 실무 즉시 실행 검증 명령

```sh
# 1) 렌더러 역할 원장 정합성 및 lab 호출 0건 검증
pnpm run verify:studio-renderer-roles

# 2) 800줄 파일 크기 및 @ts-nocheck 래칫 검사 (줄었을 때 --tighten)
pnpm run check:source-file-size

# 3) 빌드 없는 Studio 정적 진입 그래프 래칫 검사 (상세: --verbose)
pnpm run check:studio-eager-graph

# 4) 아키텍처·레이아웃·경계 통합 검증
pnpm run validate:architecture

# 5) 빌드 후 프로덕션 번들·지연 경계·워커 격리 검증
pnpm run build && pnpm run check:studio-bundle

# 6) 주요 런타임·내구성 계약 검증 (변경 범위에 맞게 선택 실행)
pnpm run verify:studio-lifecycle
pnpm run verify:studio-autosave-opfs
pnpm run verify:studio-engine
pnpm run verify:studio-thorvg-browser
```

## 5. 체크리스트

- [ ] 렌더러 역할을 바꿨다면 `renderer-roles.ts` 수정 후 `pnpm run generate:studio-renderer-roles`를 실행했는가
- [ ] 신규 파일이 800줄 이하이며 기존 초과 파일의 줄 수가 늘지 않았는가
- [ ] 새 무거운 패널·워커·3D·내보내기 경로가 `*-loader.ts` 또는 `lazyRetry` 뒤에 격리되어 `check:studio-eager-graph`가 통과하는가
- [ ] 마운트 직후 `await import()`나 무조건 렌더되는 `React.lazy`로 가짜 지연 로드를 만들지 않았는가
- [ ] `check:studio-bundle`에서 `emittedTestSourceEntries`, `eager3dRuntime`, `eagerCrdtRuntime`, `eagerDocumentEngines` 위반이 0건인가

## 6. 절대 금지 가드레일

- 실패한 GPU/WebGPU/3D/WASM 경로 뒤에서 다른 엔진으로 은밀히 자동 폴백하지 않는다.
- `scripts/studio-eager-graph-baseline.json`이나 `scripts/source-file-size-baseline.json`을 정당한 사유 없이 완화하지 않는다.
- `new URL(..., import.meta.url)` 패턴으로 `*.test.ts` 파일이 프로덕션 manifest에 방출되게 두지 않는다.
- `/studio` 외에 별도 병렬 제품 앱이나 구버전 에디터 URL을 새로 만들지 않는다.
