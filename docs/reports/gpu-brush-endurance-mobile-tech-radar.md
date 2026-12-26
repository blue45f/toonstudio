# GPU 브러시·장시간 드로잉 안정성·모바일 성능 최신 기술 조사 보고서

- **문서 상태**: `current` (최초 기준 조사 + P1 즉시 적용 기록)
- **조사 기간**: `2026-12-20 00:00 KST ~ 2026-12-27 02:13 KST` (UTC `2026-12-19T15:00Z ~ 2026-12-26T17:13Z`)
- **직전 성공 조사 시각 (`lastSuccessfulSurveyAt`)**: `2026-12-27T02:13:09+09:00` (다음 회차부터 이 시각 이후 신규·실질 갱신 1차 자료만 수집)
- **중복 제거 기준선**: 내부 기존 문서(`docs/tech/toonstudio-nextgen-engineering-whitepaper.md` [`2026-11-23`], `docs/reports/toonstudio-brush-feel-baseline-20261218.md` [`2026-12-18`], `docs/reports/drawing-app-public-doc-coverage-2026-12-24.md` [`2026-12-24`])에 이미 반영된 내용과 조사 기간 이전 릴리스(`vello@0.12.1` 12-07, `wgpu@v31.0.1` 12-05, `pixi.js@v8.24.0` 12-18, `thorvg@1.1.4` 11-19, `konva@10.14.0` 12-09)는 제외하고, 조사 기간 내 신규 논문·프리프린트·엔진 PR·브라우저 패치만 선별했다.
- **현재 툰스튜디오 기준 스택(코드 실측, `2026-12-27`)**:
  - 웹 의존성(루트 `package.json`): `konva@10.14.0`, `react-konva@19.3.2`, `pixi.js@8.24.0`, `canvaskit-wasm@0.42.0`, `@resvg/resvg-wasm@2.6.2`, `three@0.187.0`, `@pixiv/three-vrm@3.6.1`, `@react-three/fiber@9.6.1`, `@babylonjs/core@9.40.0`, `@sqlite.org/sqlite-wasm@3.53.0-build1`, `yjs@13.6.33`, `@automerge/automerge@3.6.0`, `perfect-freehand@1.2.3`, `p5.brush@2.2.1`, `spectral.js@3.0.0`, `culori@4.0.2`.
  - 워크스페이스 패키지·Rust 크레이트: `@thorvg/webcanvas@1.1.4`, `vello_cpu@0.5.0`, `vello@0.12`, `vello_hybrid@0.2.0`(`wgpu@30.0.1` + `TOON-PATCH 0001`), `hokusai-{brush,core,tile-mem}@0.3.0`.
  - 실기기 미측정 항목(실제 iPad/iPhone Safari Jetsam 임계치, Android Adreno/Mali 장시간 발열 스로틀링, Three.js `r188`과 `@pixiv/three-vrm@3.6.1`의 런타임 호환성)은 모두 **`검증 필요`**로 명시한다.

---

## 1. 최우선 발견(P1) 요약 및 툰스튜디오 즉시 적용 내역

이번 주 1차 자료에서 툰스튜디오의 4대 핵심 과제(**브러시 질감·필기감 저하**, **장시간·복잡 장면 급격한 저하와 멈춤**, **모바일 끊김**, **저장·복구 안정성**)에 직결되는 **P1 발견은 6건**이다.

1. **드래그 중 불필요한 전체 읽기·재그리기 제거** — Excalidraw `#12593`/`#13148`과 PercepTune(`arXiv:2612.40376v1`)의 타일 국소화 원리를 점검한 결과, 툰스튜디오 유화 증분 캐시(`studio-oil-ribbon-incremental-paint.ts`)의 `restoreLoadedTiles()`가 매 프레임 256×256 타일 전체를 이중 스캔하며 누적 전체 AABB로 `native.getImageData`를 호출하고 있었고, 획 종료 후 캐시 명시 해제도 빠져 있었다.
2. **iOS 터치/애플 펜슬 입력 정밀도 결함 방어** — WebKit `#86325`(고정 손바닥/다중 터치 시 `timeStamp` 정지)를 점검한 결과, `studio-stroke-stabilizer.ts`에는 이미 비단조 타임스탬프 폴백이 있으나, 애플 펜슬의 연속 구면 각도(`altitudeAngle`/`azimuthAngle`)는 `studio-brush-dynamics-evaluate.ts`와 `studio-cuttoon-coalesced-decimator.ts`에서 소비하지 않고 정수 도(degree) `tiltX`/`tiltY`만 읽고 있었다.
3. **모바일 브라우저 크래시·메모리 압박 선제 차단** — WebKit GPU/WASM 패치 묶음(`#85456`, `#85342`, `#85510`, `#84539`)과 활성 상태·이력 분리 연구(`arXiv:2612.34836v1`)에 맞춰 ① 획 후보정 워커를 매 획 생성·종료하는 대신 유휴 TTL(30초) 1슬롯 풀로 재사용해 워커 재생성·WASM 메모리 경합을 줄였고, ② `visibilitychange(hidden)`/`pagehide` 비상 저장 직후 재생성 가능한 렌더 캐시와 유휴 워커를 회수하도록 배선했으며, ③ 모바일/저메모리(`<= 4GB` 또는 `pointer: coarse`) 라이브 잉크 오버레이 DPR을 `2.0`으로 상한 고정해 3× 기기 백킹 메모리를 약 55.6% 줄였다(이론 면적비 `4/9`, 실기기 Jetsam 개선폭은 **검증 필요**).
4. **Konva `10.14.0` 모바일 Safari 앵커 크래시 방어** — 툰스튜디오가 현재 고정한 `konva@10.14.0`의 `Transformer._handleMouseDown`에서 `stage._getPointerById`가 `undefined`를 반환할 때 `_transforming = true`와 `window` 리스너 5개를 남긴 채 `TypeError`로 영구 고착되는 실제 운영 크래시(`#2109`, npm 미배포)가 확인되어 `StudioNaturalTransformer.tsx`에 방어 래퍼를 즉시 적용했다.

| 적용 ID | 해결 대상 문제 | 반영 파일 | 상태 |
| --- | --- | --- | --- |
| **P1-1** | 유화 라이브 획 성장 시 전체 AABB readback 누적 및 종료 후 버퍼 잔류 | `studio-oil-ribbon-incremental-paint.ts`, `studio-oil-live-paint.ts`, `StudioDrawNode.tsx` | 코드·단위 테스트 반영 완료 |
| **P1-2** | iPad/Apple Pencil 기울기·방위각 정수 양자화 및 120Hz/240Hz 데시메이션 유실 | `studio-brush-dynamics-types.ts`, `studio-brush-dynamics-evaluate.ts`, `studio-cuttoon-coalesced-decimator.ts` | 코드·단위 테스트 반영 완료 |
| **P1-3** | 장시간 획 후보정 Worker 생성·종료 churn, 백그라운드 Jetsam, 모바일 3× 오버레이 RAM 과점 | `studio-stroke-postprocess-worker-client.ts`, `studio-host-live-ink-helpers.ts`, `studio-background-render-cache-trim.ts`, `useDeferredStrokeCommitSlice.ts`, `use-studio-viewport-live-ink-overlays.ts` | 코드·단위 테스트 반영 완료 |
| **P1-4** | `konva@10.14.0` 모바일 Safari Transformer 앵커 클릭 시 `TypeError` 및 영구 고착 | `StudioNaturalTransformer.tsx`, `StudioNaturalTransformer.test.tsx` | 코드·단위 테스트 반영 완료 |

---

## 2. 신규 1차 자료 비교 표 (`2026-12-20 ~ 2026-12-27 KST`)

| 순위 | 구분 | 자료 제목 | 발표·갱신일 / 버전 | 핵심 변경점 | 툰스튜디오 적용 지점 | 난이도 | 원문 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **P1** | 운영 사례(PR 벤치마크) | Excalidraw 드로잉 중 정적 캔버스 무효화 차단 (`#12593`, `#13148`) | `2026-12-22` (PR) | 라이브 선 드로잉 중 정적 캔버스 `drawImage` 100% 제거, rAF −94% | `studio-oil-ribbon-incremental-paint.ts`, `StudioDrawNode.tsx` | 낮음 | [#12593](https://github.com/excalidraw/excalidraw/pull/12593) · [#13148](https://github.com/excalidraw/excalidraw/pull/13148) |
| **P1** | 브라우저 1차 패치 | WebKit iOS 다중 터치 `timeStamp` 정지 수정 (`#86325`) | `2026-12-24` (WebKit main) | 손바닥 등 고정 터치 존재 시 `touchmove`/`pointermove` `timeStamp` 정지 버그 수정 | `studio-stroke-stabilizer.ts`(기존 방어 확인), `studio-brush-dynamics-evaluate.ts`, `studio-cuttoon-coalesced-decimator.ts` | 낮음 | [#86325](https://github.com/WebKit/WebKit/pull/86325) |
| **P1** | 운영 크래시 패치 | Konva `Transformer._handleMouseDown` 누락 포인터 고착 수정 (`#2109`, `#2106`, `#2115`) | `2026-12-25` (`10.14.0` 후속, 미배포) | Mobile Safari/Chrome 159 `POLOTNO-WEBSITE-AH` Sentry 크래시·영구 고착 수정 | `StudioNaturalTransformer.tsx` (P1-4 선제 가드 반영) | 낮음 | [#2109](https://github.com/konvajs/konva/pull/2109) · [#2106](https://github.com/konvajs/konva/pull/2106) · [#2115](https://github.com/konvajs/konva/pull/2115) |
| **P1** | 브라우저 1차 패치 | WebKit GPU·WASM·포인터 안전 패치 묶음 (`#85456`, `#85342`, `#85510`, `#84539`) | `2026-12-20 ~ 22` (WebKit main) | `OffscreenCanvas` RGBA16 크래시, 공유 `Wasm::Memory` grow 경합, WebGPU `executeBundles` ICB OOB, `pointercancel` 고착 수정 | Worker 풀링·백그라운드 캐시 회수·모바일 DPR 캡(P1-3), 향후 WebGPU RenderBundle 검증 | 낮음~중간 | [#85456](https://github.com/WebKit/WebKit/pull/85456) · [#85342](https://github.com/WebKit/WebKit/pull/85342) · [#85510](https://github.com/WebKit/WebKit/pull/85510) · [#84539](https://github.com/WebKit/WebKit/pull/84539) |
| **P1** | 프리프린트 논문 | PercepTune: 인지 품질(`ColorVideoVDP`) 기반 그래픽 커널 최적화 (`arXiv:2612.40376v1`) | `2026-12-24` (`v1`) | 무손실(`0.000 ΔJOD`) 불투명도 기반 타일 컬링(−64%) 및 공유메모리 조기종료(−23%) | `studio-oil-ribbon-incremental-paint.ts`(P1-1), 향후 `studio-webgpu-dab-tile-binning-compute.ts` | 중간 | [arXiv:2612.40376](https://arxiv.org/abs/2612.40376) |
| **P1** | 프리프린트 논문 | 활성 상태와 이력 분리 메모리 패턴 (`arXiv:2612.34836v1`) | `2026-12-21` (`v1`) | Bounded Rolling History 실행시간 −89.3%, 원시 스냅샷 아카이브가 압축 델타 대비 5.2×~8.0× 저지연 | `studio-background-render-cache-trim.ts`(P1-3), OPFS 원시 바이너리 스필 정책 유지 | 낮음 | [arXiv:2612.34836](https://arxiv.org/abs/2612.34836) |
| **P2** | 공식 엔진 PR + 벤치마크 | ThorVG GL 가변 투명도 이미지 배칭(`#5166`) 및 대형 경로 RLE 버퍼 수정(`#5146`) | `2026-12-21` (PR, `1.1.4` 이후) | 정점 1바이트 opacity 속성으로 UBO 분할 제거(단일 텍스처 4.19×~4.22× 가속) | `packages/studio-engine-thorvg` 차기 릴리스 업그레이드 검토 | 낮음~중간 | [#5166](https://github.com/thorvg/thorvg/pull/5166) · [#5146](https://github.com/thorvg/thorvg/pull/5146) |
| **P2** | 공식 릴리스 | Three.js `r188` WebGPU 파이프라인 캐싱·GPU 리소스 트래킹·`Float16Array` | `2026-12-21` (`r188`) | 최초 사용 후 WebGPU 파이프라인 재조회 생략(`#35944`), GPU 생성 콜스택 추적(`#35733`), `Float16Array`(`#35507`) | `apps/web` 3D 배경·VRM 뷰포트(`three@0.187.0` → `r188` 호환성 **검증 필요**) | 중간 | [Three.js r188](https://github.com/mrdoob/three.js/releases/tag/r188) |
| **P2** | 프리프린트 논문 + WebGL2 시연 | Implicit Painting: 2D 음함수 벡터장 기반 예술 렌더링 (`arXiv:2612.39632v1`) | `2026-12-23` (`v1`) | 음함수 곡선 법선/접선 ODE + WebGL2 CIC/역방향 색 전송으로 화풍 질감 생성 | 비파괴 필터/배경 회화 스타일화 셰이더 실험 후보 | 높음 | [arXiv:2612.39632](https://arxiv.org/abs/2612.39632) |
| **P3** | 표준·엔진 안전 패치 동향 | Vello `#2174`, Graphite `#5249`/`#5246`/`#5259`, Paper.js `v1.0.0-rc.9`, W3C WebGPU `#11147`/`#6312`/`#11154`, Skia `4b3a7ef4cd`, Krita `3422900fd8`/`c4dabeea8a` | `2026-12-21 ~ 26` | 커스텀 페인트 인코딩 분리, WASM 패닉 복구, 포맷리스 스토리지 텍스처/ASTC HDR, JPEG 디코드 메모리 상한, 메타데이터 누수 수정 | 향후 Vello 업그레이드, PSD/JPEG 디코드 경계, WebGPU 텍스처 압축 관찰 | 중간~높음 | [Vello #2174](https://github.com/linebender/vello/pull/2174) · [Graphite #5249](https://github.com/GraphiteEditor/Graphite/pull/5249) · [gpuweb #11147](https://github.com/gpuweb/gpuweb/pull/11147) · [Skia 4b3a7ef4](https://github.com/google/skia/commit/4b3a7ef4cd7896d41b566b218aab8577dabaae6f) · [Krita 3422900f](https://github.com/KDE/krita/commit/3422900fd86514a053d5437c9e4e4d19027994b6) |

---

## 3. 자료별 상세 검토 카드

### 3.1 [P1] Excalidraw 라이브 드로잉 정적 캔버스 무효화 차단 (`#12593`, `#13148`)
- **구분 / 발표·갱신일**: 운영 사례(PR + 벤치마크) / `2026-12-22`
- **원문 링크**: https://github.com/excalidraw/excalidraw/pull/12593 · https://github.com/excalidraw/excalidraw/pull/13148
- **핵심 변경점**: 선형 요소 드로잉 중 불필요한 상태 무효화(`informMutation: false`)를 막고, 일시 호버 상태(`suggestedBinding`)를 정적 캔버스 메모이제이션 키에서 분리해 포인터 이동 중 정적 레이어 전체 재합성을 없앴다.
- **원문 측정 환경과 한계**: Headless Chromium + Playwright(`1440×900`, DPR 2), 가시 요소 6,000개 장면, 150회 포인터 이동 × 5회 중앙값 기준 메인 스레드 이동 비용 `44.4ms → 13.1ms`(−70%), rAF 콜백 누적 `4,644ms → 273ms`(−94%), 정적 캔버스 `drawImage` 호출 `900,000 → 0`(−100%). **한계**: 2프레임 대기 합성 하네스(`~7.5s` 바닥 지연)이며, 습식 래스터 혼색이 아닌 캐시된 벡터 요소 장면 기준이다.
- **장단점**: 장점 — 구조 교체 없이 즉시 프레임 안정성 대폭 개선. 단점 — 정적/동적 상태 경계를 잘못 나누면 잔상(stale frame) 회귀 위험.
- **툰스튜디오 적용 지점과 가능성**: 출처 주장은 벡터 정적 캔버스 재합성 제거이며, 툰스튜디오 적용 추정으로 유화 증분 캐시(`studio-oil-ribbon-incremental-paint.ts`)에서 매 프레임 전체 누적 AABB로 `native.getImageData`를 부르는 `restoreLoadedTiles()`가 같은 종류의 병목이었다. **P1-1로 즉시 반영**해 타일별 `dirtyMin/Max`와 `loadedCount`를 추적하고, 직사각 밀집 타일은 `getImageData` 0회 복원, 희소 대각선 타일은 방문 타일 국소 영역만 복원하며 획 종료 시 캐시를 즉시 해제하도록 바꿨다.
- **통합·교체 난이도 및 제약**: 낮음(기존 `StudioDrawNode` 800줄 기준선 잠금으로 인해 순증 0줄 제약 준수 필요).
- **검토 우선순위와 이유**: **P1** — 장시간·장획 유화 드로잉의 프레임 급락을 직접 줄이며 단위 테스트로 바이트 동일성을 검증할 수 있다.
- **최소 검증 방법**: `studio-oil-ribbon-incremental-paint.test.ts`에서 밀집 타일 재그리기 readback 0건, 3타일 대각선 획의 union AABB 대비 readback 면적 `< 50%`, 원샷 대비 픽셀 바이트 동일성 검증.

### 3.2 [P1] WebKit iOS 다중 터치 `timeStamp` 정지 수정 (`#86325`, Bug 337359)
- **구분 / 발표·갱신일**: 브라우저 1차 패치 / `2026-12-24` (WebKit `main`, 시판 iOS Safari에는 미배포)
- **원문 링크**: https://github.com/WebKit/WebKit/pull/86325
- **핵심 변경점**: iOS `WKTouchEventsGestureRecognizer`가 `touches.anyObject`에서 타임스탬프를 읽던 탓에, 화면에 정지된 손바닥·보조 손가락이 하나라도 닿아 있으면 이동 중인 터치/포인터의 `timeStamp`가 멈추는 결함을 수정했다.
- **원문 측정 환경과 한계**: WebKit iOS 네이티브 제스처 인식기 코드 수정이며 별도 지연 벤치마크 수치는 없다. 시판 iOS 기기 대부분은 업데이트 전까지 이 버그가 잔존한다.
- **장단점**: 장점 — 실제 iPadOS 손바닥 팜 리젝션·핀치 경계에서 속도·필압 튐 원인을 명확히 규명. 단점 — 브라우저 패치 배포 전까지 앱 단 방어가 필수.
- **툰스튜디오 적용 지점과 가능성**: 코드 실측 결과 `studio-stroke-stabilizer.ts`는 이미 `timeStamp` 정지 시 `sampleIntervalMs`로 폴백한다. 반면 애플 펜슬의 연속 구면 각도(`altitudeAngle`/`azimuthAngle`, W3C Pointer Events Level 3)는 `studio-brush-dynamics-evaluate.ts`와 `studio-cuttoon-coalesced-decimator.ts`에서 누락되어 있어 **P1-2로 즉시 반영**했다.
- **통합·교체 난이도 및 제약**: 낮음(`studio-brush-dynamics-types.ts` 800줄 상한 준수 필요 → 기존 2줄을 1줄로 통합해 799줄 유지).
- **검토 우선순위와 이유**: **P1** — 모바일/iPad 필기감과 브러시 기울기 표현에 즉각 영향을 주며 기존 평면 `tiltX`/`tiltY`와 완전 하위 호환된다.
- **최소 검증 방법**: `studio-brush-dynamics-spherical-tilt.test.ts` 및 `studio-cuttoon-coalesced-decimator.test.ts`로 구면 각도 연속 변환, 브라우저 기본 수직값(`π/2`) 평면 폴백, 2π 경계 방위각 보존 검증(실제 iPadOS Apple Pencil 필기감은 **검증 필요**).

### 3.3 [P1] Konva `Transformer._handleMouseDown` 모바일 Safari 크래시·고착 수정 (`#2109`, `#2106`, `#2115`)
- **구분 / 발표·갱신일**: 운영 크래시 패치 / `2026-12-25` (`konva@10.14.0` 후속 PR, npm 미배포)
- **원문 링크**: https://github.com/konvajs/konva/pull/2109 · https://github.com/konvajs/konva/pull/2106 · https://github.com/konvajs/konva/pull/2115
- **핵심 변경점**: Mobile Safari(iOS 18.7) 및 Chrome 159 실운영 Sentry(`POLOTNO-WEBSITE-AH`)에서 보고된 `Transformer._handleMouseDown` 크래시를 수정했다. `konva@10.14.0`은 `this._transforming = true`와 `window` 리스너 5개를 먼저 등록한 뒤 `stage._getPointerById(this._pointerId).x`를 읽어, 포인터가 누락되면 예외가 터지고 이후 변형 핸들이 영구 고착된다.
- **원문 측정 환경과 한계**: 실제 운영 웹 에디터(Polotno) Sentry 크래시 리포트 기반 수정이며, 아직 npm 정식 릴리스가 나오지 않았다.
- **장단점**: 장점 — 선택·변형 불능 치명 버그를 선제 차단. 단점 — Konva 차기 릴리스 반영 후에는 중복 방어 코드가 되므로 업그레이드 시 정리 필요.
- **툰스튜디오 적용 지점과 가능성**: 툰스튜디오는 `konva@10.14.0`을 사용하며 `StudioNaturalTransformer.tsx`가 선택·그룹 변형 크롬 전체를 감싼다. **P1-4로 즉시 반영**해 `installKonvaTransformerPointerGuard`를 idempotent(`WeakSet`) 래퍼로 설치하고, `stage._getPointerById` 누락 시 `stage.setPointersPositions(e.evt)`로 1회 동기화한 뒤에도 없으면 원본 핸들러 진입 전 안전 종료한다(데스크톱 마우스 기본 ID `999` 및 빈 `changedTouches`까지 `konva@10.14.0` `Util._getFirstPointerId`와 정합).
- **통합·교체 난이도 및 제약**: 낮음(lockfile·의존성 무변경).
- **검토 우선순위와 이유**: **P1** — 현재 설치된 패키지의 확정 크래시이며 50줄 미만 방어로 운영 장애를 차단한다.
- **최소 검증 방법**: `StudioNaturalTransformer.test.tsx`로 누락 포인터 고착 방지, `setPointersPositions` 복구, 빈 `changedTouches` 조기 반환, 데스크톱 `999` ID 정상 통과 검증.

### 3.4 [P1] WebKit GPU·WASM·포인터 안전 패치 묶음 (`#85456`, `#85342`, `#85510`, `#84539`)
- **구분 / 발표·갱신일**: 브라우저 1차 패치 / `2026-12-20 ~ 2026-12-22` (WebKit `main`)
- **원문 링크**: https://github.com/WebKit/WebKit/pull/85456 · https://github.com/WebKit/WebKit/pull/85342 · https://github.com/WebKit/WebKit/pull/85510 · https://github.com/WebKit/WebKit/pull/84539
- **핵심 변경점**:
  - `#85456`(12-20): `OffscreenCanvas` 플레이스홀더에 `RGBA16` 버퍼 전달 시 `RELEASE_ASSERT` 크래시 수정.
  - `#85342`(12-21): 한 워커가 공유 `Wasm::Memory`(`SharedArrayBuffer`)를 `grow`할 때 다른 워커 VM 종료와 겹치면 JSC 크래시가 나는 경합 수정.
  - `#85510`(12-21): WebGPU `executeBundles` ICB 슬롯 추적 오류로 이전 렌더 번들 드로우가 인덱스 검증을 우회해 GPU OOB 읽기를 일으키는 결함 수정.
  - `#84539`(12-22): `pointercancel` 뒤 포인터 캡처 상태가 남아 후속 클릭이 씹히는 결함 수정.
- **원문 측정 환경과 한계**: WebKit 엔진 보안·안정성 회귀 패치(성능 벤치마크 없음). 시판 Safari/iOS WebKit에는 배포 시차가 존재한다.
- **장단점**: 장점 — 사파리/모바일 WebKit에서 피해야 할 런타임 함정(빈번한 워커 생성·종료 + 공유 WASM grow, `RGBA16` OffscreenCanvas, 미검증 WebGPU RenderBundle 재사용)을 명확히 드러낸다. 단점 — 앱에서 브라우저 내부 버그 자체를 없앨 수는 없으며 회피 설계가 필요하다.
- **툰스튜디오 적용 지점과 가능성**: 출처 사실에 근거한 앱 단 회피 조치로 **P1-3을 즉시 반영**했다.
  1. `StudioStrokePostprocessWorkerClient`에 선택적 유휴 워커 유지(`idleKeepAliveMs`, 기본값 `0` 유지로 기존 계약 보존, 라이브 잉크 경로 `studio-host-live-ink-helpers.ts`에서 `30_000ms` 활성화)와 `releaseIdleWorker()`를 추가해 매 획 워커 생성·종료 churn을 제거했다.
  2. `studio-background-render-cache-trim.ts`를 신설하고 `useDeferredStrokeCommitSlice.ts`의 `pagehide`/`visibilitychange(hidden)` 비상 저장 직후 동적 브러시 커밋 캐시·유화 증분 타일·유휴 후보정 워커를 즉시 해제해 백그라운드 Jetsam 위험을 낮췄다.
  3. `use-studio-viewport-live-ink-overlays.ts`에 `resolveStudioLiveInkOverlayDpr()`를 도입해 `pointer: coarse` 또는 `deviceMemory <= 4GB` 기기에서는 라이브 잉크 오버레이 DPR을 `2.0`으로 상한 고정했다(데스크톱 워크스테이션 `4.0` 유지).
- **통합·교체 난이도 및 제약**: 낮음(기존 `studio-stroke-postprocess-worker-client.test.ts` 기본 1회용 계약 보존 필수, `check:studio-eager-graph` 무증가).
- **검토 우선순위와 이유**: **P1** — 장시간 드로잉과 모바일 백그라운드 복귀 안정성에 직접 기여한다.
- **최소 검증 방법**: `studio-stroke-postprocess-worker-client.test.ts` 유휴 재사용/TTL/크래시 즉시 폐기 테스트 + `studio-background-render-cache-trim.test.ts` 캐시 해제 및 모바일 DPR 상한 테스트(실제 iOS Safari 장시간 백그라운드 복귀 메모리 측정은 **검증 필요**).

### 3.5 [P1] PercepTune: 인지 품질 기반 그래픽 코드 탐색 (`arXiv:2612.40376v1`)
- **구분 / 발표·갱신일**: 프리프린트 논문(로체스터대 · Meta Reality Labs) / `2026-12-24` (`v1`)
- **원문 링크**: https://arxiv.org/abs/2612.40376
- **핵심 변경점**: 픽셀 단위 PSNR 대신 인간 시각 인지 지표 `ColorVideoVDP`($\Delta\text{JOD}$)로 셰이더·커널 최적화를 검증하며, **불투명도 기반 유효 풋프린트 타일 컬링**(무손실 `0.000 ΔJOD`, 지연 **−64%**)과 **공유 메모리 배치 블렌딩 + 불투명 타일 조기 종료**(무손실 `0.000 ΔJOD`, 지연 **−23%**)의 효과를 정량 입증했다.
- **원문 측정 환경과 한계**: Meta Quest 3(`3DGS.cpp`), Quest Pro(`Godot 4.8 Mobile`), NVIDIA A10M(`Quake 2 RTX`), 인간 평가 $N=6$($p < 0.0001$). **한계**: 3D Gaussian Splatting 및 모바일 메시 셰이더 기준 수치이며, 2D 웹 브러시 셰이더에서 동일 배율이 나온다는 보장은 없다(적용 효과는 추정).
- **장단점**: 장점 — 저투명도 dab을 불필요한 타일에 배정하지 않는 풋프린트 축소와 포화 타일 조기 종료는 2D 타일 빈닝 컴퓨트 셰이더에도 구조가 그대로 대응된다. 단점 — 2D 웹 브러시 감마/프리멀티플라이드 알파 경계에서 `ΔJOD` 임계치 별도 보정 필요.
- **툰스튜디오 적용 지점과 가능성**: 즉시 효과는 유화 타일 국소화(P1-1)로 흡수했고, 후속 실험으로 `studio-webgpu-dab-tile-binning-compute.ts`의 타일 빈닝 반경에 불투명도 감쇠 컷오프(`alpha < 1/255` 꼬리 제거)와 WGSL 워크그룹 공유 메모리 누적 조기 종료를 적용할 수 있다(실측 성능은 **검증 필요**).
- **통합·교체 난이도 및 제약**: 중간(WGSL 셰이더 변경 + 시각 회귀 비교 필요).
- **검토 우선순위와 이유**: **P1** — 2D 브러시 타일 컴퓨트와 3D 모바일 렌더링 모두에 적용 가능한 무손실 기법이다.
- **최소 검증 방법**: 5,000 dab 반투명 수채/에어브러시 장면에서 컷오프 전후 픽셀 최대 오차(`<= 1/255`) 및 WebGPU 타임스탬프 쿼리 비교(**검증 필요**).

### 3.6 [P1] 활성 상태와 이력 출력 분리 메모리 패턴 (`arXiv:2612.34836v1`)
- **구분 / 발표·갱신일**: 프리프린트 논문 / `2026-12-21` (`v1`)
- **원문 링크**: https://arxiv.org/abs/2612.34836
- **핵심 변경점**: 장기 시뮬레이션에서 과거 이력을 활성 메모리에 함께 보관하지 않고 고정 크기 롤링 버퍼(Bounded Rolling History)로 제한하면 실행 시간이 **89.3% 단축(9.33×)** 되며, 외부 증분 아카이빙 시 압축 없는 원시 스냅샷(`1.679s`, 오버헤드 `+1.401s`)이 독립 압축(`8.696s`, 용량 −11.87%)이나 압축 XOR 델타(`13.448s`, 용량 −16.14%)보다 **5.2×~8.0× 낮은 지연**을 보였다.
- **원문 측정 환경과 한계**: 240스텝 × 10회 중앙값 기반 에이전트 경제 모델(ABM) 배열 워크로드. **한계**: 캔버스 타일·래스터 압축률은 ABM 수치 배열과 달라 스토리지 절감 비율을 그대로 대입할 수 없다.
- **장단점**: 장점 — "핫 패스(포인터업 자동저장·실행 취소 스필)는 무압축 원시 바이너리 우선, 백그라운드 유휴 시에만 압축/정리"라는 툰스튜디오 OPFS SQLite SAH-pool 설계 원칙을 실증적으로 뒷받침한다. 단점 — 원시 스냅샷 유지 시 OPFS 용량 상한 감시가 필요하다.
- **툰스튜디오 적용 지점과 가능성**: P1-3의 백그라운드 비핵심 렌더 캐시 회수(`studio-background-render-cache-trim.ts`)와 맞물려, 실행 취소 핫 경로에서 동기 압축을 도입하지 않고 원시 스필을 유지하는 정책 근거로 채택한다.
- **통합·교체 난이도 및 제약**: 낮음(기존 SQLite WASM + OPFS 아키텍처와 일치).
- **검토 우선순위와 이유**: **P1** — 장시간 드로잉 중 실행 취소·자동저장 멈춤을 막는 핵심 원칙이다.
- **최소 검증 방법**: 500획 연속 커밋 시 포인터업 → OPFS 비상 저장 p95 지연 및 힙 증가량 측정(**검증 필요**).

### 3.7 [P2] ThorVG GL 가변 투명도 배칭(`#5166`) 및 대형 경로 RLE 수정(`#5146`)
- **구분 / 발표·갱신일**: 공식 엔진 PR + 벤치마크 / `2026-12-21` (`@thorvg/webcanvas@1.1.4` 이후 미배포)
- **원문 링크**: https://github.com/thorvg/thorvg/pull/5166 · https://github.com/thorvg/thorvg/pull/5146
- **핵심 변경점**: `#5166`은 GL 이미지 셰이더에 정점당 1바이트 flat opacity 속성을 추가해 투명도가 다른 이미지마다 UBO/드로우콜이 쪼개지던 병목을 없앴다. `#5146`은 `6000×160` 같은 가로로 긴 도형에서 RLE 셀 풀이 넘쳐 선이 사라지던 문제를 수정했다.
- **원문 측정 환경과 한계**: Apple M2 Max, macOS OpenGL `2560×1440`, VSync off, 5,000 인스턴스 × 100프레임 × 5회(`-Doptimization=s`) 기준 단일 텍스처 가변 투명도 `4.394ms → 1.050ms`(4.19×), 회전 포함 `4.412ms → 1.046ms`(4.22×), 다중 텍스처 원본 순서 `1.07×`. **한계**: 작성자가 OpenGL ES와 WebGL 백엔드는 로컬 실행 검증을 하지 못했으므로 브라우저 WebGL 실측이 필수다.
- **장단점**: 장점 — 필터·마스크·SVG 자산 렌더 비용과 초광폭 세로/가로 컷 깨짐을 동시에 개선. 단점 — npm 릴리스 대기 필요.
- **툰스튜디오 적용 지점과 가능성**: `packages/studio-engine-thorvg` 차기 버전 갱신 시 웹툰 세로 스크롤 대형 SVG/말풍선 마스크 렌더 성능 개선 기대(실제 WebGL 개선폭 **검증 필요**).
- **통합·교체 난이도 및 제약**: 낮음~중간(`pnpm run prepare:thorvg-wasm` 및 `verify:studio-thorvg-browser` 통과 필요).
- **검토 우선순위와 이유**: **P2** — 릴리스 전 PR이며 WebGL 실측이 빠져 있어 릴리스 후 검증이 적절하다.
- **최소 검증 방법**: 차기 `@thorvg/webcanvas` 배포 후 `pnpm run verify:studio-thorvg-browser` + `6000×160` 초광폭 SVG 마스크 회귀 테스트.

### 3.8 [P2] Three.js `r188` WebGPU 파이프라인 캐싱·GPU 리소스 추적
- **구분 / 발표·갱신일**: 공식 릴리스 / `2026-12-21` (`r188`)
- **원문 링크**: https://github.com/mrdoob/three.js/releases/tag/r188
- **핵심 변경점**: 최초 사용 이후 WebGPU 파이프라인 재조회 생략(`#35944`), GPU 리소스·생성 콜스택 추적(`#35733`), `Float16BufferAttribute`의 네이티브 `Float16Array` 전환(`#35507`), 모바일 메시렛/임포스터 예제 추가(`#35830`).
- **원문 측정 환경과 한계**: 공식 릴리스 노트 기준(단일 표준 프레임 벤치마크 미기재). **제약(Breaking)**: `three.webgpu.nodes.js` 삭제(`three.nodes.js`로 통합), `LightProbe` 셰이더 지원 제거.
- **장단점**: 장점 — 3D 배경/VRM 뷰포트의 WebGPU CPU 오버헤드 감소와 GPU 메모리 누수 디버깅 강화. 단점 — `@pixiv/three-vrm@3.6.1`, `@react-three/fiber@9.6.1`과의 호환성 깨짐 위험.
- **툰스튜디오 적용 지점과 가능성**: `apps/web`의 `three@0.187.0`에서 1마이너 업그레이드 후보이나 VRM/R3F 셰이더 패치 호환성 **검증 필요**.
- **통합·교체 난이도 및 제약**: 중간(의존성·lockfile 갱신 + `studio-3d` E2E 전수 확인 필요).
- **검토 우선순위와 이유**: **P2** — 호환성 확인 없이 즉시 올리면 3D 배경·VRM 회귀 위험이 크다.
- **최소 검증 방법**: 격리 브랜치에서 `three@0.188.0` 시험 설치 후 `pnpm run check:studio-bundle` 및 Playwright `studio-3d`·`studio-character` 스펙 실행.

### 3.9 [P2] Implicit Painting: 2D 음함수 벡터장 예술 렌더링 (`arXiv:2612.39632v1`)
- **구분 / 발표·갱신일**: 프리프린트 논문 + WebGL2 실험 시연(Texas A&M) / `2026-12-23` (`v1`)
- **원문 링크**: https://arxiv.org/abs/2612.39632
- **핵심 변경점**: 음함수 곡선의 법선·접선 기반 ODE 벡터장을 정의하고 WebGL2 프래그먼트 셰이더에서 Curved Integral Convolution(CIC)과 역방향 색 전송(Backward Color Transport)으로 붓결·회화 질감을 합성한다.
- **원문 측정 환경과 한계**: WebGL2 인터랙티브 프로토타입 시연. **한계**: 수식 입력 UI만 제공하며 다각형·이미지 윤곽선 추출은 향후 과제로 남아 있고, 해상도별 FPS·모바일 전력 정량 수치가 없다.
- **장단점**: 장점 — 해상도 독립적인 연속 붓결 흐름 표현. 단점 — 수작업 스트로크 기반 웹툰 작화 파이프라인에 바로 끼우기 어렵다.
- **툰스튜디오 적용 지점과 가능성**: 브러시 엔진 대체가 아닌 배경 3D/사진 비파괴 회화 필터 셰이더 연구 후보.
- **통합·교체 난이도 및 제약**: 높음(윤곽선 SDF/음함수 변환기 별도 구현 필요).
- **검토 우선순위와 이유**: **P2** — 아이디어 가치는 있으나 정량 성능과 실무 입력 변환 경로가 미완성이다.
- **최소 검증 방법**: 기존 JFA SDF 버퍼 출력을 입력으로 한 단일 WebGL2/WGSL 프로토타입 필터 프레임 시간 측정(**검증 필요**).

### 3.10 [P3] 표준·엔진 안전 패치 동향 (`2026-12-21 ~ 2026-12-26`)
- **구분 / 발표·갱신일**: 공식 엔진 PR · 릴리스 · W3C 표준 초안 / `2026-12-21 ~ 2026-12-26`
- **원문 링크**:
  - Linebender Vello `#2174` (`2026-12-21`): https://github.com/linebender/vello/pull/2174
  - Graphite Editor `#5249` · `#5246` · `#5259` (`2026-12-26`): https://github.com/GraphiteEditor/Graphite/pull/5249 · https://github.com/GraphiteEditor/Graphite/pull/5246 · https://github.com/GraphiteEditor/Graphite/pull/5259
  - Paper.js `v1.0.0-rc.9` (`2026-12-25`): https://github.com/paperjs/paper.js/releases/tag/v1.0.0-rc.9
  - W3C WebGPU `#11147` · `#6312` · `#11154` (`2026-12-22 ~ 23`): https://github.com/gpuweb/gpuweb/pull/11147 · https://github.com/gpuweb/gpuweb/pull/6312 · https://github.com/gpuweb/gpuweb/pull/11154
  - Google Skia `4b3a7ef4cd` (`2026-12-23`): https://github.com/google/skia/commit/4b3a7ef4cd7896d41b566b218aab8577dabaae6f
  - KDE Krita `3422900fd8` · `c4dabeea8a` (`2026-12-23`): https://github.com/KDE/krita/commit/3422900fd86514a053d5437c9e4e4d19027994b6 · https://github.com/KDE/krita/commit/c4dabeea8a45bd39d28a826bc37941d0f6e530dc
- **핵심 변경점 및 시사점**: Vello `#2174`는 페인트 인코딩 확장을 분리해 향후 커스텀 브러시 셰이더 확장에 유리하다. W3C WebGPU의 포맷리스 스토리지 텍스처(`#11147`)와 비정렬 블록 압축(`#6312`), ASTC HDR(`#11154`)은 장기적으로 대형 캔버스 타일 VRAM 절감 표준이지만 브라우저 구현은 미성숙(`P3` 관찰). Skia의 Rust JPEG 디코드 메모리 상한 강제(`fMaxDecodeMemory`)와 Krita의 메타데이터 대량 누수·PSD 가이드 홀수 패딩 수정은 툰스튜디오 이미지/PSD 가져오기 경로 점검 체크리스트로 유용하다.
- **검토 우선순위와 이유**: **P3** — 브라우저 미지원 표준이거나 당장 교체가 불필요한 차기 참고 자료다.
- **최소 검증 방법**: 분기별 엔진 업그레이드 점검 시 브라우저 지원표와 PSD/JPEG 대형 파일 메모리 상한 테스트 대조.

---

## 4. 대체 라이브러리·렌더러 비교 평가 (툰스튜디오 현행 스택 대비)

툰스튜디오의 렌더러 권위 경계(`packages/studio-engine-registry/src/renderer-roles.ts`)는 **Konva(문서 표시·포인터·변형)** + **Canvas2D `StudioDrawNode` / Hokusai WASM(자연 매체)** + **CanvasKit WebGL2(벡터 섬·PathOps)** + **PixiJS(선택 오버레이)** + **Vello/ThorVG(명시 선택 provider)** 조합이며, 저장 권위는 `DrawEl` 문서·명령 + SQLite WASM(OPFS SAH-pool) + Yjs CRDT다. 아래 7종 후보를 4대 과제 기준으로 비교한다.

| 후보 라이브러리 | 최신 확인 버전 / 라이선스 / 유지보수 | 브러시 품질·입력 지연·장시간 안정성 | 모바일·GPU 지원 & 워커/WASM 연계 | 기존 저장(`DrawEl`/OPFS/Yjs)·실행취소·`.myb`/`.abr` 호환성 및 전환 비용 | 툰스튜디오 4대 과제 효과 & 판단 | 순위 / 원문 |
| --- | --- | --- | --- | --- | --- | --- |
| **Konva.js 유지 + 자사 가드(현행)** | `10.14.0` (PR `#2109` 12-25) / MIT / 활발 | 포인터 히트테스트·선택 크롬 안정. 래스터 브러시 품질 자체는 `StudioDrawNode`+Hokusai에 의존 | 전 모바일 브라우저·Safari 100% 지원. 메인 스레드 전용(워커는 별도 오버레이로 분리) | 기존 `DrawEl`·실행 취소·OPFS·Yjs 100% 호환(전환 비용 0) | P1-4 가드로 모바일 Safari 변형 고착 해소. **현행 권위 유지 권장** | **P1 유지** · [konva](https://github.com/konvajs/konva) |
| **PixiJS v8 (현재 선택 오버레이)** | `8.24.0` (12-18) / MIT / 매우 활발 | 스프라이트/GPU 배칭·필터 우수. 유화·수채 혼색 물리 모델은 자체 셰이더 작성 필요 | WebGPU + WebGL2 + 모바일 Safari 지원. Worker `OffscreenCanvas` 가능(iOS 제한 **검증 필요**) | 문서 표시 전체를 이관하면 `StudioCanvasViewport`·히트테스트·선택 크롬 대규모 재작성(비용 매우 높음) | 선택 오버레이·대량 스탬프 배치 가속에 유효하나 문서 권위 전면 교체 실익 낮음 | **P2 부분 활용** · [pixijs](https://github.com/pixijs/pixijs) |
| **Vello / `vello_hybrid` (현행 명시 provider)** | `vello@0.12.1` / `vello_hybrid@0.2.0` (`#2174` 12-21) / Apache-2.0 OR MIT / 활발 | GPU 컴퓨트 기반 초고속 벡터 경로·수만 스트로크 처리 강점. 습식 안료 혼색은 별도 패스 필요 | WebGPU + `vello_hybrid` WebGL2/소프트웨어. Rust WASM·Worker 친화적(`TOON-PATCH 0001` 공유 리스) | 기존 `DrawEl` 명령에서 투영 가능(중간 비용). `.myb`/`.abr` 래스터 질감은 Hokusai 병행 필수 | 복잡 벡터 장면 급격한 저하 해소에 최고 유력. **명시 provider 단계적 고도화 권장** | **P2 고도화** · [vello](https://github.com/linebender/vello) |
| **ThorVG WebCanvas (현행 명시 provider)** | `1.1.4` (PR `#5166`/`#5146` 12-21) / MIT / 활발 | SVG·마스크·필터 경량 고속. 래스터 필압·유화 혼색 엔진은 아님 | WebGL/WebGPU/SW WASM, 번들 소형. `#5166` WebGL 실측 **검증 필요** | Vello strict SVG subset 밖 자산 전용으로 이미 통합됨(전환 비용 낮음) | 대형 SVG/말풍선 마스크 끊김 완화. 브러시 메인 엔진 대체 불가 | **P2 업그레이드** · [thorvg](https://github.com/thorvg/thorvg) |
| **Skia / CanvasKit WASM (현행 벡터·PathOps)** | `0.42.0` (Skia `4b3a7ef4` 12-23) / BSD-3-Clause / 매우 활발 | PathOps·안티앨리어싱·텍스트·필터 정본 품질. 초기 WASM 크기(~7MB)와 WebGL 컨텍스트 메모리 부담 | WebGL2 안정(iOS Safari 다중 컨텍스트 한도 주의). Worker PathOps 격리 운용 중 | 이미 벡터 섬·PathOps에 연결됨. 전면 교체 시 모바일 메모리 압박 악화 우려 | 품질·정확도 최상이나 모바일 메모리 한도상 전면 확대 비권장(현행 격리 유지) | **P2 현행 유지** · [skia](https://github.com/google/skia) |
| **Graphite Editor 코어(Graphene/Rust)** | 활성 개발 (`#5249`/`#5246` 12-26) / Apache-2.0 / 활발 | 비파괴 노드 그래프 기반 벡터·래스터 통합, WASM 패닉 복구 설계 우수 | Rust WASM + WebGPU 전환 진행 중. 독립 라이브러리(NPM/크레이트) 배포 성숙도 낮음 | `DrawEl`·Yjs CRDT·`.myb` 호환 없음. 도입 시 에디터 아키텍처 전면 교체(비용 극대) | 전면 교체 불가. WASM 패닉 복구·핀치 관성 패턴만 참고 | **P3 패턴 참고** · [Graphite](https://github.com/GraphiteEditor/Graphite) |
| **Paper.js (`v1.0.0-rc.9`)** | `v1.0.0-rc.9` (12-25) / MIT / 유지보수 위주 | 깔끔한 벡터 베지어 API, SVG 파싱 보안 수정. GPU 가속·자연 매체 브러시 없음 | Canvas2D 단일 스레드 전용(WebGPU/WebGL 미지원), 모바일 대형 장면 불리 | `perfect-freehand` + CanvasKit PathOps가 이미 상위 호환(전환 실익 없음) | 브러시 질감·모바일 끊김·대형 장면 과제에 효과 없음. 도입 기각 | **P3 기각** · [paper.js](https://github.com/paperjs/paper.js) |

**대체 라이브러리 종합 결론**: 현시점에서 툰스튜디오의 문서 권위(Konva)·자연 매체(Hokusai WASM)·내구성(SQLite WASM + OPFS + Yjs)을 통째로 갈아엎어 이득이 나는 단일 외부 대체 라이브러리는 없다. **현행 하이브리드 권위 경계를 유지**하면서 (1) `StudioDrawNode`/유화 타일·워커 풀·모바일 DPR·Konva 가드 등 **P1 핫패스 결함을 직접 제거**(이번 회차 반영 완료)하고, (2) **P2**로 ThorVG 차기 릴리스 WebGL 배칭, `studio-webgpu-dab-tile-binning-compute.ts`의 불투명도 컷오프·공유 메모리 조기 종료, Three.js `r188` 호환성 실험을 순차 검증하는 경로가 전환 비용·안정성·성능 면에서 가장 합리적이다.

---

## 5. 다음 검증 로드맵 (실기기·P2 실험)

1. **실기기 모바일 검증 (`검증 필요`)**: iPadOS Safari(Apple Pencil)와 Android Chrome(Adreno/Mali)에서 ① `altitudeAngle`/`azimuthAngle` 연속 기울기 필기감, ② 30분 연속 드로잉 + 5회 앱 백그라운드 전환 후 Jetsam/컨텍스트 손실 복구, ③ DPR `2.0` 캡 전후 프레임 p99·메모리 정점 비교.
2. **WebGPU 브러시 타일 컴퓨트 소규모 실험 (P1 후속 / `검증 필요`)**: `studio-webgpu-dab-tile-binning-compute.ts`에 PercepTune 원리(불투명도 컷오프 타일 컬링 + 워크그룹 조기 종료)를 적용해 5,000 dab 기준 GPU 프레임 시간과 최대 픽셀 오차(`<= 1/255`) 실측.
3. **차기 의존성 검증 (P2 / `검증 필요`)**: `@thorvg/webcanvas` 차기 릴리스(`#5166`/`#5146` 포함)의 브라우저 WebGL 배칭 실측, `three@0.188.0`과 `@pixiv/three-vrm@3.6.1` 호환성 테스트.
