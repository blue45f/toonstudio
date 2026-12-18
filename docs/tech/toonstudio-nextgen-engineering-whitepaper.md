# ToonStudio 차세대 웹 엔지니어링 기술 백서

> **"설치 0초의 브라우저 탭 하나에 WebGPU 분광 물감, Rust WASM 자연매체, 결정론적 Remotion 영상 파이프라인, WebHID 왼손 다이얼, 차세대 크롬 플랫폼 API까지 어떻게 다 우겨 넣었을까?"**

- **문서 상태**: `current` (2026-11-23 저장소 실측 기준, 단 각 장·표마다 `current` / `migration` / `target` 경계를 엄격히 분리 표기)
- **작성 기준일**: `2026-11-23` (Wave 8~16 `main` 반영 및 Wave 15~16 병렬 통합 트랙 실측 기준)
- **대상 독자**: 프런트엔드·그래픽스·시스템 엔지니어, 테크니컬 프로덕트 매니저(PM), 웹툰 프로덕션 파이프라인 설계자
- **정직성 원칙**: 이 백서의 모든 코드 경로, 셰이더 상수, 거버넌스 수치는 실제 저장소 소스와 검증 스크립트에 근거한다. 아직 구현되지 않은 차세대 디바이스·API 계획은 `target`으로 분리하며, 완성된 기능처럼 포장하지 않는다.

---

## 목차

1. [왜 브라우저 올인원인가: 설치 0초 · OPFS SQLite · ₩0 단위경제](#1-왜-브라우저-올인원인가-설치-0초--opfs-sqlite--0-단위경제)
2. [WebGPU 타일 브러시 + Rust WASM + 물리 모델링 Web Audio Foley & 햅틱](#2-webgpu-타일-브러시--rust-wasm--물리-모델링-web-audio-foley--햅틱)
3. [Remotion(리모션) 구현 원리 및 실전 사용법](#3-remotion리모션-구현-원리-및-실전-사용법)
4. [AI 활용 개발 스킬 & 에이전트 하네스 엔지니어링](#4-ai-활용-개발-스킬--에이전트-하네스-엔지니어링)
5. [멀티 디바이스 & 주변기기 I/O 생태계](#5-멀티-디바이스--주변기기-io-생태계)
6. [차세대 크롬(Chrome) 웹 플랫폼 API 실전 가이드](#6-차세대-크롬chrome-웹-플랫폼-api-실전-가이드)
7. [범용 9-LLM CLI · MCP 브리지 & 장시간 10,000획 지구력 검증](#7-범용-9-llm-cli--mcp-브리지--장시간-10000획-지구력-검증-current)
8. [컴퓨터과학·그래픽스 논문 근거 & Wave 6·7 래칫 스냅샷](#8-컴퓨터과학그래픽스-논문-근거--wave-67-래칫-스냅샷-2026-11-23)
9. [Wave 8·9·10·11 차세대 기술 총괄 아키텍처 (발표용 마스터 요약)](#9-wave-891011-차세대-기술-총괄-아키텍처-발표용-마스터-요약)
10. [풀스택 유·무료 라이브러리 전수 비교 & 클린룸 내재화 전략](#10-풀스택-유무료-라이브러리-전수-비교--클린룸-내재화-전략)
    - 10.5 [루트 설정 파일 · 스크립트 · ENV 그룹핑 맵](#105-루트-설정-파일--스크립트--env-그룹핑-맵-current)
11. [Rust + WebAssembly 64-bit (`memory64`) 코어 엔진 & Vello GPU 아키텍처](#11-rust--webassembly-64-bit-memory64-코어-엔진--vello-gpu-아키텍처)
12. [12대 매체별 물리 브러시 질감 전략 & 광학 혼색·2.5D 임파스토·이종 매체 상호작용](#12-12대-매체별-물리-브러시-질감-전략--광학-혼색25d-임파스토이종-매체-상호작용)
13. [O(1) 256×256 타일 베이킹 · O(Δ) 라이브=커밋 패리티 · 실시간 Foley 필기음 & 필기감 VFX](#13-o1-256256-타일-베이킹--oδ-라이브커밋-패리티--실시간-foley-필기음--필기감-vfx)
14. [WebGPU 제로 카피 필터·ARAP 변형·다중 사용자 CRDT 동시 스케치 & 장시간 소크 검증 체계](#14-webgpu-제로-카피-필터arap-변형다중-사용자-crdt-동시-스케치--장시간-소크-검증-체계)
15. [연관 정본 문서](#15-연관-정본-문서)

---

## 1. 왜 브라우저 올인원인가: 설치 0초 · OPFS SQLite · ₩0 단위경제

### 1.1 웹툰 1화가 거쳐 가는 4~6개 앱의 왕복 비용

현업 웹툰 작가나 어시스턴트가 1화를 마감하는 평범한 일주일을 들여다보면, 그림을 그리는 시간 못지않게 **파일을 옮기고 형식을 바꾸는 시간**이 크다. 대본·콘티는 문서 앱에서, 선화와 채색은 Clip Studio Paint나 Procreate에서, 3D 배경은 SketchUp이나 Blender에서, 최종 보정은 Photoshop에서, 수정 피드백과 일정은 메신저·드라이브·협업 툴에서 처리한다. 기기를 바꾸면 라이선스 인증을 다시 풀어야 하고, PSD·GLB·폰트 파일이 버전마다 흩어져 마감 직전에 유료 폰트나 비상업 3D 소재가 섞여 들어가는 사고도 잦다.

ToonStudio(`https://www.toonstudio.cloud`)는 이 문제를 "클라우드 서버에 무거운 가상 데스크톱을 띄우는 방식"이 아니라 **정반대의 로컬-퍼스트(Local-First) 브라우저 OS**로 풀었다. 핵심 설계 전제는 세 가지다.

1. **설치 0초 · 3초 비차단 진입 (`current`)**: 앱 설치나 결제 카드 등록 없이 URL 하나로 작업실에 들어온다. 백엔드 콜드스타트나 네트워크 지연이 생겨도 `INITIAL_SESSION_READY_DEADLINE_MS <= 3_500` 불변식([품질 게이트 정책](../operations/quality-gates-policy.md)) 안에서 게스트·로컬 캐시 작업실이 즉시 열린다.
2. **로컬 OPFS + SQLite WASM 권위 저장 (`current`)**: 캔버스 원고, 3D 장면 스냅샷, 스타일러스 입력 바이너리 스풀, 번역 메모리, 컷 히스토리의 1차 권위(Authority)는 서버가 아니라 **브라우저 내부 Origin Private File System(OPFS) 위 SQLite WASM**에 둔다.
3. **₩0 AI · ₩0 렌더 · ₩0 베타 인프라 단위경제 (`current`)**: 브러시 안료 연산(WebGPU), 자연매체(Rust WASM), 효과음 합성(Web Audio), 3D 임포트(로컬 Wasm64 최대 1 GiB), 숏폼 영상 조립(브라우저 Canvas + 포터블 Remotion ZIP)을 사용자 기기에서 직접 돌린다. 서버 GPU 팜이나 원격 렌더 서버에 매달 고정비를 태우지 않으므로 베타 운영 인프라 고정비를 **월 ₩0**으로 묶을 수 있었다(도메인 연 갱신비 별도, [인프라 정본 지도](../operations/infrastructure-map.md)).

### 1.2 전체 시스템 아키텍처 (`current`)

```mermaid
flowchart TD
  Browser["브라우저 클라이언트 (COOP/COEP 격리 · SharedArrayBuffer)"]

  subgraph LocalOS["브라우저 로컬 제작 OS (₩0 로컬 연산 · 오프라인 우선)"]
    Render["멀티 렌더러 계층<br/>Konva · Canvas2D · Skia WebGL2<br/>WebGPU KM7 · Hokusai Rust WASM · Three.js/Babylon"]
    OPFS["로컬 저장 권위<br/>SQLite WASM + OPFS WAL · Binary Spool<br/>Self-Heal & Content Dedupe Vacuum"]
    SyncQ["멱등 오프라인 동기화 큐<br/>인과 정렬 · 패치 압축 · 삭제-후-수정 충돌 반환"]
    Media["미디어 · I/O · 차세대 Web API<br/>Remotion Player/Kit · WebAudio SFX/HRTF<br/>WebHID · WebXR · 27종 Chrome API 감지기"]
    Render --> OPFS
    OPFS --> SyncQ
  end

  subgraph Edge["Cloudflare 글로벌 엣지 (₩0 무료 티어)"]
    CFWeb["Worker toonspectrum-web<br/>정적 셸 · COOP/COEP 헤더 · 출처 서명"]
    CFR2["R2 toonspectrum-public-assets<br/>7,258객체 · 3.56 GB · $0.00"]
    CFDO["Durable Objects realtime.toonstudio.cloud<br/>Yjs CRDT 방 단위 단일 기록자"]
    CFD1["Worker toonspectrum-analytics + D1<br/>트래픽 분석 RPC 분리"]
  end

  subgraph Origin["서울 onpod 오리진 (₩0 무료 티어 · 2026-10-23 컷오버)"]
    API["Core API toonstudio-api<br/>NestJS · cpu_micro · 30분 절전/자동 기상"]
    PG["PostgreSQL 17 toonstudio-db<br/>39 GB dev 상한 고정 · 133개 마이그레이션 원장"]
    API --> PG
  end

  Browser --> LocalOS
  Browser --> CFWeb
  CFWeb --> CFR2
  CFWeb -->|"x-toonstudio-origin-secret"| API
  SyncQ -->|"재접속 배치 동기화"| CFWeb
  LocalOS <-->|"Yjs CRDT 델타"| CFDO
  API -->|"RPC 분석 기록"| CFD1
```

### 1.3 로컬-퍼스트 내구성: OPFS SQLite · 자가 복구 · 멱등 동기화 (`current`)

브라우저 저장소가 "언제 날아갈지 모르는 임시 캐시"로 취급받던 시대는 끝났다. 다만 실전에서는 탭 2개가 동시에 SQLite 잠금을 쥐거나, 비정상 종료 뒤 WAL(Write-Ahead Log)이 남거나, 네트워크가 끊긴 상태에서 컷을 고치고 삭제하는 경합이 반드시 일어난다. ToonStudio는 이 지점을 전용 모듈로 분해해 방어한다.

| 계층 | 역할 및 핵심 메커니즘 | 저장소 근거 파일 |
| --- | --- | --- |
| **OPFS 파일시스템 & SQLite 런타임** | OPFS 동기/비동기 핸들 관리, 작업실·자산·자동저장·브랜드 키트·VRM 포즈 SQLite 저장 | [`studio-opfs-filesystem.ts`](../../apps/web/src/domains/creator/studio-opfs-filesystem.ts), [`studio-workspace-sqlite-runtime.ts`](../../apps/web/src/domains/creator/project/workspace-sqlite-runtime.ts), [`studio-autosave-sqlite-store.ts`](../../apps/web/src/domains/creator/storage/autosave-sqlite-store.ts) |
| **스타일러스 바이너리 스풀** | 고속 펜 입력 스트림을 JSON 직렬화 대신 OPFS 바이너리로 스풀링해 GC 스파이크 억제 | [`studio-freehand-input-binary-spool-opfs-store.ts`](../../apps/web/src/domains/creator/drawing/freehand-input-binary-spool-opfs-store.ts) |
| **WAL 스크러버 & 중복 제거 자가 복구** | 손상·미완성 WAL 점검, 콘텐츠 해시 기반 중복 제거 Vacuum, 할당량 정리 UI 패널 | [`sqlite-opfs-wal-scrubber.ts`](../../apps/web/src/domains/creator/runtime-resilience/sqlite-opfs-wal-scrubber.ts), [`studio-opfs-content-dedupe-vacuum.ts`](../../apps/web/src/domains/creator/storage/studio-opfs-content-dedupe-vacuum.ts), [`StudioOpfsSelfHealPanel.tsx`](../../apps/web/src/domains/creator/storage/StudioOpfsSelfHealPanel.tsx) |
| **멱등 오프라인 동기화 병합기** | `causalSequence → revision → createdAtMs → opId` 결정론 정렬, `idempotencyKey` 중복 제거, 동일 컷 연속 패치 압축, `modify-after-delete` 충돌 자동 덮어쓰기 금지 및 명시 반환 | [`studio-offline-sync-queue-merger.ts`](../../apps/web/src/domains/creator/live/studio-offline-sync-queue-merger.ts) |
| **실시간 협업(Yjs CRDT + DO)** | 방 단위 단일 기록자 의미 보장, 스코프 제한 쓰기, 레이어 권한 분리 | [`studio-crdt-authoring.ts`](../../packages/contracts/src/studio-crdt-authoring.ts), [`deploy/cloudflare-realtime/README.md`](../../deploy/cloudflare-realtime/README.md) |

> **실전 포인트**: 서울 onpod 무료 `toonstudio-api`는 30분간 요청이 없으면 절전 모드로 들어간다. 일반 SaaS라면 이때 저장 버튼이 멈추겠지만, ToonStudio는 1차 저장이 로컬 OPFS SQLite에 0ms 대기로 커밋되고, 백그라운드 동기화 큐가 기상된 Core API와 멱등 키로 안전하게 합쳐진다.

---

## 2. WebGPU 타일 브러시 + Rust WASM + 물리 모델링 Web Audio Foley & 햅틱

### 2.1 "조용한 폴백 금지" — 역할 분리형 멀티 렌더러 권위 구조 (`current`)

웹 그래픽스 앱이 망가지는 가장 흔한 원인은 "GPU가 실패하면 조용히 Canvas2D로 넘어가자"는 자동 폴백이다. 겉으로는 돌아가는 것처럼 보이지만 색감·혼색·선폭이 미묘하게 틀어지고, 어느 엔진에서 버그가 났는지 추적조차 불가능해진다. ToonStudio는 [ADR-0018](../adr/0018-no-automatic-engine-fallback-vello-primary.md)과 기계 생성 원장인 [Studio 렌더러/엔진 역할 원장](../engines/renderer-roles.md)으로 **권위(Authority)당 단일 `primary` 소유자** 불변식을 코드 테스트로 강제한다.

- **`konva` (`primary`)**: 문서 표시(`document-display`), 포인터 입력(`pointer-input`), 선택/변형 크롬(`selection-transform-chrome`)
- **`canvas2d-draw-node` (`primary`)**: 래스터 브러시 종단 커밋(`raster-brush-commit`, fail-visible). 포인터 다운 입구에서 `living-ink → hokusai → stamp → gpu → live-ink → wet-ink → retained-media → dynamic → konva` 레인을 1회 고정하며, 획 도중 다른 레인으로 갈아타지 않는다.
- **`hokusai-wasm` (`primary`)**: 연필·목탄·유화·수채 자연매체 권위(`natural-media`, Dedicated Worker 실행)
- **`skia-document-webgl2` (`primary`)**: 일반 선화·마커·지원 벡터 문서의 WebGL2 retained 표시(`document-vector-island`, `SkPicture` 재사용)
- **`webgpu-brush-runtime` (`provider` → 목표 `primary`)**: 전용 WebGPU 타일·분광 브러시 런타임. 현재는 명시 선택형 `provider`이며, `raster-brush-commit` 기본 승격이 `target`이다.
- **`three` + `@pixiv/three-vrm` (`primary`) & `babylon` (`primary`, 전문 패스 분리)**: 3D 배경·VRM 마네킹은 Three.js, 노멀·스테이블 ID·아티팩트 캡처 전문 패스는 Babylon.js가 각자 소유한다.

```mermaid
flowchart LR
  Input["포인터 입력 (120~240Hz)<br/>getCoalescedEvents + getPredictedEvents"]
  Predict["서브픽셀 예측기<br/>Centripetal Catmull-Rom 1프레임 선행<br/>authority: predicted-preview 분리"]
  Gate["포인터 다운 레인 고정 게이트 (ADR-0018)<br/>획 시작 시 1회 선택 · 자동 폴백 금지"]

  subgraph Lanes["전문 드로잉 실행 레인"]
    GPU["WebGPU 타일·KM7 Compute<br/>vec4 SIMD · 8x8 workgroup<br/>128 MiB LRU 타일 캐시"]
    WASM["Hokusai Rust WASM Worker<br/>hokusai 0.3.0 · 64px 더티 타일<br/>바이트-결정론 직선 알파 RGBA8"]
    C2D["Canvas2D / Skia WebGL2<br/>fail-visible 커밋 & retained 벡터"]
  end

  Sensory["멀티모달 감각 피드백<br/>WebAudio SFX/앰비언스 · HRTF 공간음향<br/>8ms 햅틱 펄스 (navigator.vibrate)"]

  Input --> Predict --> Gate
  Gate --> GPU
  Gate --> WASM
  Gate --> C2D
  Gate -.->|"확정 이벤트 트리거"| Sensory
```

### 2.2 100% 클린룸 7밴드 분광 Kubelka-Munk WebGPU 엔진 (`current`)

디지털 페인팅에서 파란색(`#0047AB`)과 노란색(`#FFD700`)을 일반 sRGB 알파 블렌딩으로 섞으면 탁한 회색이 나온다. 실제 물감은 빛을 더하는 가산 혼합이 아니라 특정 파장을 흡수하고 나머지를 산란시키는 **감산 혼합(Kubelka-Munk 이론)**을 따르기 때문이다.

많은 웹 프로젝트가 이 문제를 풀기 위해 `mixbox` 패키지를 쓰지만, `mixbox@2.0.0`은 비상업 전용(`CC BY-NC 4.0`)이라 상용 서비스에 그대로 넣으면 법적 지뢰가 된다. ToonStudio는 `2026-11-05` 의존성 그래프에서 `mixbox`를 **0바이트 완전 제거**하고, 제3자 LUT나 측정표 없이 1차 원리로 **클린룸 7밴드 분광 Kubelka-Munk 엔진**을 CPU와 WebGPU WGSL 단일 진실 원본으로 새로 작성했다([`studio-webgpu-km7-spectral-core.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts), [`studio-webgpu-km7-compute-wgsl.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-km7-compute-wgsl.ts)).

- **7개 지각 파장 밴드**: `[420, 465, 505, 545, 585, 625, 670] nm`
- **파티션 항등식 & 의사역행렬 복원**: 모든 밴드에서 `BR[i] + BG[i] + BB[i] = 1.0`을 만족하는 3원색 기저와 가중 무어-펜로즈 의사역행렬 `M · B = I₃`를 구성해 선형 sRGB 왕복 오차를 제거했다.
- **수치 안정 역공식**: `K/S = (1 - R)² / (2R)`의 역변환을 `f32`에서 암부 상쇄 오차가 나지 않도록 유리화한 `R = 1 / (1 + q + sqrt(q² + 2q))`로 계산하며, 반사율 하한 `KM7_REFLECTANCE_FLOOR = 0.002`로 순흑+순백 혼색이 중립 회색을 유지하게 했다.
- **루프 없는 WGSL 2-레지스터 SIMD + CSR 타일 비닝**: 7개 밴드를 `vec4<f32>` 두 개(`lo: 0..3`, `hi: 4..6 + w: luminance`)로 패킹하고, `@workgroup_size(8, 8, 1)` 스레드 그룹이 `var<workgroup>` 공유 메모리로 최대 64개 댑(dab)을 `workgroupBarrier()` 배치 로드해 처리한다.

```wgsl
// 실제 저장소 생성 WGSL 발췌 (studio-webgpu-km7-compute-wgsl.ts)
// 7개 가시광선 밴드를 vec4<f32> 2개 레지스터에 패킹해 분기/루프 없이 SIMD 연산
struct Km7Spec {
  lo: vec4<f32>, // 420nm, 465nm, 505nm, 545nm
  hi: vec4<f32>, // 585nm, 625nm, 670nm, luminance
}
```

이 엔진 위에서 **상업 안전(`permissive-only`) 브러시 5종**(`km7-oil-impasto-bristle`, `km7-gouache-opaque-flat`, `km7-watercolor-wet-edge-bloom`, `km7-acrylic-soft-blend`, `km7-dry-pastel-chalk`)과 **안료 필터 4종**(감산 그라데이션 맵 · 색온도 시프트 · 전통 글레이징 · 색조화 하모나이저, 96바이트 단일 유니폼 계약)이 무료·상용 기본 프로필에서 제약 없이 동작한다.

### 2.3 차세대 GPU 파이프라인 & 서브픽셀 스타일러스 예측 (`current`)

브러시 한 획이 화면에 꽂히는 체감 지연을 줄이기 위해 `apps/web/src/domains/creator/render/gpu-acceleration/` 아래에 전용 가속 모듈을 쌓았다.

- **타일 캐시 & 제로카피 패킹**: [`studio-webgpu-tile-runtime.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-tile-runtime.ts)가 기본 `128 MiB / 256개` 타일 LRU 예산을 강제하고, [`studio-webgpu-tile-viewport-culling.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-tile-viewport-culling.ts)로 가시 타일만 상주시킨다. [`studio-webgpu-zero-copy-pack.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-zero-copy-pack.ts)와 [`gpu-buffer-pool-and-warmup.ts`](../../apps/web/src/domains/creator/render/gpu-acceleration/gpu-buffer-pool-and-warmup.ts)가 매 프레임 GPU 버퍼 할당과 첫 획 셰이더 컴파일 버벅임(stutter)을 없앤다.
- **서브픽셀 스타일러스 1프레임 선행 예측**: [`gpu-stylus-subpixel-predictor.ts`](../../apps/web/src/domains/creator/render/gpu-acceleration/gpu-stylus-subpixel-predictor.ts)는 `PointerEvent.getCoalescedEvents()`로 120~240Hz 펜 샘플을 손실 없이 모으고, `getPredictedEvents()`(가중치 `0.65`)와 Centripetal Catmull-Rom(`α=0.5`, 기본 선행 `16.67ms`, 최대 `24ms` / `48px` 클램프)을 융합해 1프레임 앞선 미리보기 꼬리를 그린다. 예측 포인트는 항상 `authority: "predicted-preview"`로 격리해 최종 확정 획을 절대 오염시키지 않는다.
- **Lanczos3 컴퓨트 변형 & 모아레 억제 스크린톤**: [`studio-webgpu-transform-resample-wgsl.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-transform-resample-wgsl.ts)와 [`gpu-stylus-predict-and-screentone.ts`](../../apps/web/src/domains/creator/render/gpu-acceleration/gpu-stylus-predict-and-screentone.ts)가 확대·회전 시 흐려짐과 망점 모아레를 억제하고, [`gpu-hdr-dither-and-frame-budget.ts`](../../apps/web/src/domains/creator/render/gpu-acceleration/gpu-hdr-dither-and-frame-budget.ts)가 10-bit HDR 디더링으로 그라데이션 밴딩을 막는다.

### 2.4 Rust WASM 결정론 파이프라인 & Wasm64 메모리 거버너 (`current`)

자연매체 드로잉과 대형 3D 모델 임포트는 JavaScript GC와 32비트 메모리 경계의 한계를 정면으로 맞닥뜨린다.

- **Hokusai Rust WASM (`packages/studio-hokusai-wasm`)**: 업스트림 `hokusai-wasm`은 흰 배경 위에 타일을 합성해 레이어 투명이 깨지는 문제가 있었다. ToonStudio는 `hokusai-core`/`hokusai-brush`/`hokusai-tile-mem` `0.3.0`을 직접 감싸 **투명 직선 알파(straight-alpha) sRGB RGBA8**을 반환하고, 64px 단위 보수적 `dirtyBounds()`만 잘라 올려 전송량을 최소화했다. Rust `1.97.1` + `wasm-pack 0.15.0` 오프라인 재현 빌드 결과는 `pkg/INTEGRITY.sha256`으로 바이트 단위 봉인된다([`packages/studio-hokusai-wasm/README.md`](../../packages/studio-hokusai-wasm/README.md)).

```ts
// Hokusai Rust WASM 투명 더티-타일 생명주기 (packages/studio-hokusai-wasm/README.md 실전 패턴)
import init, { HokusaiBrush, HokusaiCanvas } from "./pkg/studio_hokusai_wasm.js";

await init();
const brush = HokusaiBrush.naturalMedia();
const canvas = new HokusaiCanvas(2048, 2048, 0xdecafbad);

canvas.beginStroke(brush, 0xdecafbad); // 동일 시드·샘플 스트림 → 바이트 단위 결정론 출력
canvas.addSample(brush, 120, 200, 0.35, -0.2, 0.7, performance.now());
canvas.addSample(brush, 180, 230, 0.75, 0.1, 0.6, performance.now());
canvas.finishStroke(brush);

const [x, y, width, height] = canvas.dirtyBounds(); // 64px 보수적 더티 영역만 업로드
const rgba = canvas.dirtyFrame();
canvas.clearDirty();
// 종료 시 canvas.dispose(); canvas.free(); brush.free();
```

- **Wasm64 동적 3D 메모리 거버너**: [`studio-wasm64-memory-governor.ts`](../../apps/web/src/domains/creator/studio-wasm64-memory-governor.ts)와 [`studio-3d-upload-limit-policy.ts`](../../apps/web/src/domains/creator/import-safety/studio-3d-upload-limit-policy.ts)는 기기 메모리·Wasm64·OPFS 지원 여부를 탐지해 4단계 상한을 동적으로 결정한다. 서버 보안 업로드 한도(12 MiB)와 완전히 분리해, 브라우저 로컬에서는 **GLB/VRM 최대 1 GiB**, **SketchUp `.skp` 최대 256 MiB(OpenSKP 워커)**, **OPFS 누적 16 GiB**까지 안전하게 다룬다.

### 2.5 물리 모델링 Web Audio Foley & 햅틱 엔진 (`current` vs `target`)

외부 MP3 수백 개를 내려받는 대신, ToonStudio는 브라우저 내장 **Web Audio API**를 절차적 음향 합성기로 활용한다.

| 계층 | 상태 | 구현 원리 및 특징 | 저장소 근거 파일 |
| --- | --- | --- | --- |
| **₩0 절차적 WebAudio SFX 스템 합성** | `current` | 한국어 의성어(`쿵/퍽/두근/샤라랑/우르릉/스윽/사락`)나 컷 감정 톤을 7종 프리셋(`whoosh-pan`, `impact-thud`, `heartbeat-pulse`, `sparkle-chime`, `paper-turn`, `thunder-rumble`, `rain-ambient`)으로 자동 매핑. 결정론적 LCG 노이즈 + BiquadFilter + ADSR 엔벨로프로 매 실행 동일 파형 생성 | [`shorts-webaudio-sfx-scheduler.ts`](../../apps/web/src/domains/creator/creator-promo-kit/shorts-webaudio-sfx-scheduler.ts) |
| **무음원 절차적 앰비언스 & 연필 마찰음** | `current` | `wind`, `room`, `ocean`, `hearth`, `focus-stream`, `atelier-breeze`, `soft-rain`, **`pencil-scratch`(연필 사각임)** 8종을 오디오 파일 0바이트로 합성. `mulberry32` 화이트 노이즈를 1폴 저역 필터 원형 버퍼로 3회 순환시켜 루프 이음새 클릭음을 완전히 제거 | [`studio-virtual-space-ambient-synth.ts`](../../apps/web/src/domains/creator/virtual-space/studio-virtual-space-ambient-synth.ts) |
| **3D HRTF 공간 음향 패너** | `current` | 리스너 카메라 요(Yaw) 각도에 맞춰 동료 아바타 음성을 `PannerNode(HRTF)`로 3D 투영하고, 미지원 환경에서는 `StereoPannerNode`로 자연 저하 | [`studio-virtual-space-spatial-panner.ts`](../../apps/web/src/domains/creator/virtual-space/audio/studio-virtual-space-spatial-panner.ts) |
| **저지연 48kHz AudioWorklet 프로세서** | `current` | `latencyHint: "interactive"` 48kHz `AudioWorkletNode` + SFX/BGM 덕킹 믹스 설정과 오프라인 폴백 핸들 | [`chrome-nextgen-media-tools.ts`](../../apps/web/src/domains/creator/browser-creation-tools/browser-media-tools.ts) |
| **모바일·관절 8ms 마이크로 햅틱** | `current` | 2/3/4손가락 캔버스 탭(Undo/UI 토글), 퀵 액션 휠 선택, VRM 관절 핸들 조작 시 `navigator.vibrate(8)` 촉각 피드백 | [`studio-mobile-history-touch-gesture-host.ts`](../../apps/web/src/domains/creator/hardware/mobile-history-touch-gesture-host.ts), [`StudioQuickActionsMenu.tsx`](../../apps/web/src/domains/creator/StudioQuickActionsMenu.tsx), [`StudioVrmJointHandles.tsx`](../../apps/web/src/domains/creator/vrm/StudioVrmJointHandles.tsx) |
| **실시간 브러시 필압·속도 연동 연속 Foley & 다단 햅틱** | `target` | 스트로크 속도·필압·종이 거칠기(tooth)·습도에 실시간으로 필터 차단주파수와 진폭을 묶는 연속 물리 모델링 펜촉 Foley, WebHID/촉각 스타일러스 다단 진동 프로파일 | 로드맵 (`target`) |

---

## 3. Remotion(리모션) 구현 원리 및 실전 사용법

웹 개발자들이 툰스튜디오 저장소를 열어보고 가장 놀라는 지점 중 하나가 **Remotion(리모션)** 활용 구조다. 웹툰은 정지된 세로 스크롤 이미지이지만, 연재 홍보용 숏폼(틱톡·유튜브 쇼츠·인스타 릴스)이나 인터랙티브 제품 투어를 만들려면 컷 패닝, 말풍선·키네틱 자막, 내레이션과 BGM 덕킹이 프레임 단위로 맞아떨어져야 한다.

### 3.1 핵심 원리: "영상은 시간 함수 `f(frame)`로 그리는 React 컴포넌트다"

일반 웹 애니메이션은 `requestAnimationFrame`과 CSS transition에 기대므로, 기기 CPU가 잠깐 느려지면 프레임이 건너뛰고 녹화본마다 타이밍이 달라진다. 반면 Remotion의 철학은 극도로 단순하고 강력하다.

- `useCurrentFrame()`이 돌려주는 정수 프레임 번호 `frame`(예: 30fps에서 `0..449`)과 `useVideoConfig()`의 `{ width, height, fps, durationInFrames }`만으로 화면 전체를 결정론적으로 계산한다.
- 벽시계(`Date.now()`, `performance.now()`)와 비시드 난수(`Math.random()`)를 쓰지 않는다. 실제로 ToonStudio의 3D 오버더숄더(OTS) 무빙툰 검증기([`studio-bg3d-duo-ots-remotion-offline.ts`](../../apps/web/src/domains/creator/bg3d/studio-bg3d-duo-ots-remotion-offline.ts))는 `unseededRandomCalls: 0`, `wallClockCalls: 0`, `extrapolateClamped: true` 불변식을 체크포인트 프레임(`[0, 111, 246, 359]`)에서 검증한다.
- 이미지·폰트 로딩 같은 비동기 작업은 `delayRender()`로 프레임을 잠그고, 준비가 끝나면 `continueRender(handle)`로 해제해 반쯤 그려진 프레임이 인코딩되는 사고를 원천 차단한다.

### 3.2 툰스튜디오의 4대 Remotion 활용 패턴 (`current`)

ToonStudio는 Remotion을 한 덩어리로 쓰지 않고, 목적과 배포 경계에 따라 네 가지로 엄격히 분리한다([`tools/media/brand-film/README.md`](../../tools/media/brand-film/README.md), [`remotion-retention-decision-2026-11-05.md`](../reports/remotion-retention-decision-2026-11-05.md)).

```mermaid
flowchart TD
  subgraph P1["1. 웹 런타임 실시간 합성 (@remotion/player)"]
    PTFilm["packages/product-tour-film<br/>ProductTourFilm.tsx (558초 · 10챕터 · 30fps)"]
    PTPlayer["ProductTourPlayer.tsx<br/>errorFallback → 호환 MP4 자동 전환"]
    Seminar["TechSeminarRemotionShowcase.tsx<br/>4단계 아키텍처 모션 도식"]
    PTFilm --> PTPlayer
  end

  subgraph P2["2. 창작자 홍보 쇼츠 & 포터블 Render Kit (/create/promo)"]
    Model["promo-model.ts (단일 타임라인 계약)<br/>10/15/30/60초 · 16종 모션 · 2초 엔딩 포함"]
    Canvas["promo-canvas.ts (결정론 프레임 렌더러)<br/>drawPromoFrame() 브라우저·CLI 100% 공유"]
    Cue["shorts-audio-cue-planner.ts<br/>읽기 속도 · 감정 템포 · WebAudio SFX 스템"]
    Rec["브라우저 MediaRecorder 즉시 녹화<br/>WebM/MP4 (720/1080 짧은 변)"]
    Kit["promo-remotion.ts → ZIP 생성<br/>Root.tsx · Promo.tsx · project.json · SRT/VTT"]
    Model --> Canvas
    Cue --> Model
    Canvas --> Rec
    Canvas --> Kit
    Kit -->|"로컬 Node 22+ npm run render"| MP4["프레임 정확 H.264/AAC MP4<br/>--codec=h264 --crf=18 --pixel-format=yuv420p"]
  end

  subgraph P3["3. 사전 렌더 브랜드 필름 (tools/media/brand-film)"]
    BF["오프라인 오서링 (remotion@4.0.514)<br/>4종 해상도 MP4 · 포스터 · KO/EN VTT · SHA-256"]
  end
```

| 활용 영역 | 실행 위치 & 버전 (`current`) | 핵심 구조 및 강점 | 저장소 근거 파일 |
| --- | --- | --- | --- |
| **① 제품 투어 실시간 재생기 (`/product-tour`)** | 브라우저 런타임<br>`remotion` / `@remotion/player` (`4.0.536`~`4.0.543` lockfile 단일 인스턴스) | 558초(9분 18초) 10챕터를 React `<Player>`로 실시간 합성. `capture`(실제 화면)와 `concept`(개념 도해) 배지 구분. 오류·45초 타임아웃 시 호환 MP4로 자동 폴백 | [`ProductTourFilm.tsx`](../../packages/product-tour-film/src/ProductTourFilm.tsx), [`ProductTourPlayer.tsx`](../../apps/web/src/domains/marketing/ProductTourPlayer.tsx) |
| **② 기술 세미나 모션 도식** | 브라우저 런타임 (`@remotion/player`) | 발표 현장용 4단계 아키텍처 모션 플레이어. `prefers-reduced-motion: reduce` 감지 시 정적 4단계 보드로 즉시 전환 | [`TechSeminarRemotionShowcase.tsx`](../../apps/web/src/domains/legal/technology/seminar-showcase/TechSeminarRemotionShowcase.tsx) |
| **③ 웹툰 홍보 쇼츠 & Render Kit ZIP (`/create/promo`)** | 브라우저 미리보기/녹화 + 사용자 로컬 Remotion CLI (`4.0.487` 고정) | **편집기와 Remotion CLI가 `promo-model.ts`·`promo-canvas.ts` 원본을 그대로 공유**. 16종 카메라 모션, 4종 전환, 비·눈·불씨·속도선 입자, 투명 전경 2레이어 패럴랙스, 내레이션 구간 BGM 자동 덕킹, SRT/VTT/가라오케 VTT/`shot-list.json` 동봉 | [`promo-remotion.ts`](../../apps/web/src/domains/creator/promo/promo-remotion.ts), [`promo-model.ts`](../../apps/web/src/domains/creator/promo/promo-model.ts), [`promo-canvas.ts`](../../apps/web/src/domains/creator/promo/promo-canvas.ts) |
| **④ 브랜드 필름 오프라인 오서링** | CI/로컬 CLI (`tools/media/brand-film`, `4.0.514`) | 24초 브랜드 영상 4종 해상도(`1280×720`, `720×1280`, `1080×1080`, `1920×768`) + SHA-256 매니페스트 생성. 웹앱이 이 패키지를 직접 import하지 않음 | [`tools/media/brand-film/README.md`](../../tools/media/brand-film/README.md) |

### 3.3 `promo-remotion.ts` 해부: 브라우저 미리보기와 CLI 렌더링이 1픽셀도 안 틀어지는 이유

일반 웹 비디오 편집기는 브라우저 미리보기 코드와 서버 FFmpeg/Remotion 렌더링 코드를 따로 짜서, 막상 최종 영상을 뽑으면 자막 줄바꿈이나 카메라 이징이 어긋나는 경우가 많다. ToonStudio의 [`promo-remotion.ts`](../../apps/web/src/domains/creator/promo/promo-remotion.ts)는 이 문제를 **소스 코드 동봉 패턴**으로 해결했다.

1. ZIP을 생성할 때 편집기가 방금 실행한 `src/promo-model.ts`, `src/promo-canvas.ts`, `src/promo-voice-studio-model.ts` 소스를 그대로 ZIP 안에 복사한다.
2. 사용자가 올린 컷 이미지(`panel-*.webp/png/jpg`), 투명 전경 레이어(`foreground-*`), `bgm.*`, `narration.*`를 `public/`에 바이너리로 풀고 `staticFile()`로 연결한다.
3. 생성된 `src/Promo.tsx`는 `useCurrentFrame()`으로 받은 프레임 `frame`을 `drawPromoFrame(ctx, project, images, frame, width, height)`에 그대로 넘기고, 오디오는 `<Html5Audio>`의 `volume={f => promoMusicGain(project, f)}` 콜백으로 내레이션 구간 BGM 덕킹과 1초 페이드인/아웃을 프레임 단위로 계산한다.

```tsx
// promo-remotion.ts가 생성하는 src/Promo.tsx 핵심 구조 (실제 코드 요약)
export const Promo = ({ project }: { project: PromoProject }) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<PromoImages | null>(null);
  const [handle] = useState(() => delayRender("Load webtoon panels"));

  useEffect(() => {
    const controller = new AbortController();
    loadPromoImages(project, controller.signal)
      .then((loaded) => { if (!controller.signal.aborted) setImages(loaded); })
      .catch((error) => { if (!controller.signal.aborted) cancelRender(error); });
    return () => controller.abort();
  }, [project]);

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !images) return;
    drawPromoFrame(ctx, project, images, frame, width, height); // 편집기와 100% 동일 렌더러
    continueRender(handle);
  }, [project, images, frame, width, height, handle]);

  return (
    <AbsoluteFill>
      <canvas ref={canvas} width={width} height={height} />
      {project.audio ? (
        <Html5Audio
          src={project.audio.src}
          loop
          loopVolumeCurveBehavior="extend"
          volume={(f) => promoMusicGain(project, f)}
        />
      ) : null}
    </AbsoluteFill>
  );
};
```

### 3.4 실전 사용 절차: 웹툰 컷에서 H.264 쇼츠 MP4까지 (Step-by-Step)

1. **컷 묶음 추출 (Studio → 홍보 편집기)**: Studio 내보내기 메뉴의 「홍보 쇼츠로 보내기 → 홍보 쇼츠용 컷 묶음 저장」으로 원고 컷과 말풍선 자막 후보를 JSON 묶음(최대 60컷 · 90 MB)으로 뽑는다. (또는 `/create/promo`에서 PNG/JPEG/WebP 컷을 직접 올리거나 세로 원고를 2/3/4/6/12등분한다.)
2. **타임라인·모션·자막·오디오 연출**:
   - 길이(`10 / 15 / 30 / 60초`, 10초 쇼츠는 최대 6컷·본편 8초 + 2초 엔딩)와 화면비(`9:16`, `16:9`, `1:1`) 선택
   - 6종 로컬 템플릿(애니 오프닝·시네마틱·로맨스·미스터리·런칭 쇼츠·스토리 리캡) 적용 후 16종 카메라 모션(`push-in`, `impact`, `orbit`, `arc-left`, `diagonal-reveal` 등), 4종 전환(`fade`, `dissolve`, `wipe`, `cut`), 4종 절차적 입자(`rain`, `snow`, `embers`, `speedlines`), 3종 자막 스타일(`classic`, `boxed`, `typewriter`) 미세 조정
   - BGM 업로드 또는 로컬 합성 패드 선택, 내레이션 시작 시각·음량 설정(자동 덕킹 적용), 다국어 배포 시 로케일별 SRT/WebVTT 일괄 ZIP 출력([Comic video director](../features/comic-video-director.md))
   - 오디오 드라마/9:16 릴스 자막 큐 시트가 필요하면 [`shorts-audio-cue-planner.ts`](../../apps/web/src/domains/creator/creator-promo-kit/shorts-audio-cue-planner.ts)가 대사 글자 수와 7종 감정 템포(`sad: 1.22x`, `action: 0.84x` 등)로 자동 타이밍과 WebAudio SFX 스템을 배치한다.
3. **출력 방식 선택**:
   - **즉시 브라우저 녹화**: 탭을 열어 둔 채 MediaRecorder로 720/1080 짧은 변 WebM/MP4를 바로 내려받는다(네트워크 오프라인에서도 페이지 로드 후 동작).
   - **프레임 드롭 없는 마스터 H.264 렌더링 (Remotion Render Kit ZIP)**: ZIP을 내려받아 로컬(Node.js 22+, 한국어 시스템 폰트 예: `Noto Sans CJK` 설치 환경)에서 실행한다.

```bash
# 실행 위치: 내려받은 Remotion Render Kit ZIP 압축 해제 디렉터리
# 전제 조건: Node.js 22+, 초기 의존성/Chrome Headless Shell 다운로드용 네트워크, 한국어 폰트 설치
# 부작용: out/promo.mp4 파일 생성 (외부 AI 호출·유료 과금·원격 업로드 없음)

npm install
npm run studio   # 브라우저에서 Remotion Studio 타임라인 실시간 미리보기
npm run render   # H.264 / CRF 18 / yuv420p / 30fps 프레임 정확 MP4 출력 (out/promo.mp4)
```

### 3.5 운영 장애를 막는 Remotion G5 배포 게이트 & 라이선스 경계 (`current` / `target`)

실제 운영에서 겪었던 가장 까다로운 장애는 **피어 의존성 분기(Peer Divergence)**였다. `remotion@4.0.536`이 React `19.2.7`과 `19.3.1` 조합으로 lockfile에 두 개 스냅샷으로 깔리면 `<Player>` 내부 Context가 갈라져 재생 즉시 오류가 터지고 MP4 폴백으로 빠져 버렸다(PR #2373). ToonStudio는 이를 **G5 3중 배포 게이트**([제품 투어 Remotion 배포 게이트](../operations/product-tour-remotion-release-gate.md))로 영구 봉쇄했다.

```bash
# 실행 위치: 저장소 루트 (읽기 전용 검증, 부작용 없음)
node scripts/check-product-tour-remotion-chunks.mjs          # G5-3: vite dedupe + pnpm-lock.yaml 단일 인스턴스 검증
node scripts/verify-product-tour-live.mjs --dry-run          # G5-1/G5-2: 운영 /product-tour 8대 실재생 판정 계획 확인
```

- **라이선스 경계 (`current` vs `target`)**: Remotion 4.x는 **개인·비영리 및 전체 직원 3명 이하 영리 조직**의 상용 영상·이미지 제작을 무료로 허용한다([Remotion 유지 결정 보고서](../reports/remotion-retention-decision-2026-11-05.md)). 팀 규모가 **4인 이상**으로 넘어가는 시점에는 Remotion Company License 계약 또는 제품 투어 런타임 교체(`target`)가 필수 트리거다.

---

## 4. AI 활용 개발 스킬 & 에이전트 하네스 엔지니어링

대규모 모노레포(7개 앱 · 14개 패키지 · 14,672개 측정 소스)를 소수 인원과 AI 에이전트가 함께 밀고 나갈 때 가장 먼저 터지는 문제는 "AI가 코드를 못 짜서"가 아니다. **컨텍스트 표류, 파일 비대화, 조용한 번들 폭증, 서로 다른 에이전트 간의 충돌, 테스트 회피**가 속도를 잡아먹는다. ToonStudio는 이를 **에이전트 하네스 엔지니어링(Agent Harness Engineering)**으로 시스템화했다.

### 4.1 `AGENTS.md` 단일 계약과 사실 판정 우선순위 (`current`)

Claude, Codex, Copilot, Cursor, Gemini, OpenCode마다 각자 다른 규칙 파일을 복제해 두면 한 달 만에 규칙이 서로 모순된다. 저장소 루트의 [`AGENTS.md`](../../AGENTS.md)를 **유일한 정본 계약**으로 두고, 도구별 어댑터(`GEMINI.md` 등)는 규칙을 복제하지 않고 루트 `AGENTS.md`와 가장 가까운 하위 `AGENTS.md`(`docs/AGENTS.md` 등)를 참조한다.

충돌이 나면 **사실 판정 우선순위**가 자동으로 교통정리를 한다:
`source / tests` → `기계 원장 & ratchet` → `accepted ADR` → `ARCHITECTURE.md` → `기타 문서 & OpenWiki`.

### 4.2 병렬 스웜(Swarm) 워크트리 아키텍처 (`current`)

단일 에이전트가 순차적으로 6개 트랙을 처리하면 컨텍스트가 썩고 대기 시간이 길어진다. ToonStudio 개발 워크플로는 **Git Worktree 기반 병렬 스웜**을 쓴다.

- **작업트리 물리 격리**: 코디네이터가 트랙마다 전용 브랜치와 독립 Git Worktree를 할당하고, **파일 소유권 경계**를 브리프에 못 박아 두 에이전트가 같은 파일을 편집하는 충돌을 원천 차단한다.
- **비동기 보드 & 검증 분리**: 작성자(Author)가 수정과 대상 테스트·린트를 마치고 공유 보드에 SHA·실측 지표를 보고하면, 코디네이터가 병합 직후 일괄 기준선 하향(`--tighten`)과 통합 게이트를 돌린다.
- **Wave 5·6 실측 성과 (`2026-11-23` HEAD 확인)**:
  - `StudioCuttoonEditorHost.tsx` 안전 분해: **`29,365줄`(2026-10-15) → `24,744줄`(2026-11-23, `−4,621줄`)**, 호스트 경계 테스트 209개 스위트 유지
  - Studio 진입 그래프 금지 도메인 정적 도달: **`55건`(2026-10-15) → `9건` → `1건`** (`bg3d` 0 · `character-platform` 0 · `vrm` 0 · `scene-3d` 1, 지연 무효화 **0개 / 0.0 KiB**)
  - `creator/` 루트 45파일 + 하위 30파일 시맨틱 OKLCH 토큰 정규화: 활성 `eslint --max-warnings=0` 경고 **0건**(`shadcn/no-raw-colors` 0건)

### 4.3 4단계 품질 게이트 & 자동 래칫(Ratchet) 5대장 (`current`)

기존 기술 부채를 한 번에 없애겠다고 개발을 멈출 수는 없지만, 부채가 **1줄이라도 다시 늘어나게 두면** 영원히 못 갚는다. 그래서 ToonStudio는 **단방향 하향 래칫(One-way Ratchet)**을 핵심 가드레일로 채택했다([코드 구조와 번들 경계 패턴](../engineering/code-structure-and-bundle-patterns.md), [품질 게이트 정책 v2.5](../operations/quality-gates-policy.md)).

```mermaid
flowchart LR
  Commit["로컬 작업 & 커밋<br/>Git Worktree 격리"]
  T1["Tier 1: Staged Gate (≤5초)<br/>harness:check · lockfile<br/>eslint --max-warnings=0 · secretlint"]
  T2["Tier 2: Push Gate (≤25초)<br/>validate:architecture · typecheck<br/>UI/UX v2.5 계약 · 변경 짝 테스트"]
  T3["Tier 3: Full CI (병렬 샤드)<br/>Vitest 전체 · PG/Redis 통합<br/>Playwright 시각·a11y · 번들·Remotion G5-3"]
  T4["Tier 4: Release & Live Gate<br/>deploy:verify · SHA 원장 중복 차단<br/>서울 onpod 스모크 · G5-1/G5-2"]

  Commit --> T1 --> T2 --> T3 --> T4
  T2 -.->|"줄어든 지표 발견 시"| Tighten["--tighten 단방향 기준선 하향 잠금"]
  Tighten -.-> T2
```

| 자동 래칫 게이트 | 검증 스크립트 | 2026-11-23 실측 기준 | 차단하는 회귀 |
| --- | --- | --- | --- |
| **엄격 린트 무경고** | `eslint --max-warnings=0` + `lintStrictMaxWarnings` | 수정·스테이징 파일 **0 경고** / `creator` 75파일 0 경고 | `any`, 원시 HEX 색상(`shadcn/no-raw-colors`), 미사용 변수 유입 |
| **소스 파일 크기 래칫** | `scripts/check-source-file-size.mjs` | 측정 대상 **14,672개**, 신규 **800줄 상한**, 초과 **704개(340,849줄)**, `// @ts-nocheck` **0개 고정** | 거대 파일 재비대화, React Compiler deopt 유발, `@ts-nocheck` 재유입 |
| **Studio 진입 그래프 래칫** | `scripts/check-studio-eager-graph.mjs` | 정적 도달 **1,592모듈 · 17.00 MiB** (기준선 1,564모듈 · 16.89 MiB, 허용 +1% = 17.06 MiB), 금지 도메인 **1건**, 지연 무효화 **0개** | `import()` 지연 경계를 깨는 정적 import 1줄 유입 |
| **미연결 고아 코드 게이트** | `scripts/check-unconnected-code.mjs --check` | 기준선 664건 대비 **신규 고아 모듈 0건** 강제 | 만들고 배선하지 않은 죽은 코드·중복 헬퍼 방치 |
| **문서 권위·링크 감사** | `scripts/validate-documentation.mjs` | **1,206개 관리 문서** 전수 검사 PASS | 깨진 상대 링크, 퇴역 표현, 현재 문서 한글 누락 |

```bash
# 실행 위치: 저장소 루트 (읽기 전용 로컬 검증 레시피, 부작용 없음)
pnpm run harness:check              # 에이전트 하네스·어댑터 무결성 확인
pnpm run validate:documentation     # 1,206개 관리 문서 링크·언어·권위 검사
pnpm run check:source-file-size     # 14,672개 소스 800줄 상한 & @ts-nocheck 0건 확인
pnpm run check:studio-eager-graph   # 정적 진입 그래프·금지 도메인·지연 무효화 확인
pnpm run check:unconnected-code:gate # 신규 미연결 고아 코드 0건 확인
```

### 4.4 클린룸 REA(Reverse-Engineer-Anything) 벤치마킹 방법론 (`current`)

경쟁 제품을 감으로 따라 만들면 겉모양만 비슷한 슬롭(slop)이 된다. ToonStudio는 **클린룸 REA 방법론**을 규칙으로 못 박았다([`AGENTS.md`](../../AGENTS.md) 6절, [브러시 생태계 REA 보고서](../benchmarks/universal-brush-drawing-rea-internalization-2026-10-26.md), [REA 참조 서비스 마스터 카탈로그](../architecture/rea-competitor-services-catalog.md)).

1. **무료 오픈소스 Ghidra 강제**: 네이티브 바이너리 역공학 시 유료 Hopper를 금지하고 `provider_id: "ghidra"`(`REA_ANALYSIS_PROVIDER=ghidra`)만 사용한다.
2. **증거 체인 분리**: 모든 분석 결과는 **Observations**(SHA-256 해시, AST 노드 수, 네트워크/DOM 관측)와 **Inferences**(수학적 행동 모델 추정), **Unknowns**(확인 못한 영역)를 분리해 기록한다.
3. **클린룸 수학적 내재화**: 타사 코드나 자산·독점 LUT를 1바이트도 복사하지 않고, 관측된 사용자 경험 계약(예: 슬라이더 수직 감쇠 `1 / min(10, 1 + floor(d/50)^2)`, 4점 사영 호모그래피 원근 변형, 7밴드 분광 반사율)만 독립된 TypeScript/WGSL과 단위 테스트로 새로 구현한다.

---

## 5. 멀티 디바이스 & 주변기기 I/O 생태계

웹툰 창작은 이제 책상 위 PC 한 대에서만 끝나지 않는다. 출근길 스마트폰에서 콘티를 다듬고, 카페 아이패드에서 선화를 긋고, 작업실 액정 타블렛과 왼손 다이얼로 채색하고, 팀원들과 큰 화면에서 연출을 검수한다. ToonStudio는 **입력 장치의 다양성**을 플랫폼 종속 네이티브 드라이버가 아닌 **표준 웹 I/O API + 로컬 루프백 브리지**로 흡수한다.

### 5.1 디바이스 · 주변기기 지원 현황 매트릭스 (`current` vs `target`)

| 디바이스 / 주변기기 | 상태 | 핵심 구현 또는 설계 아키텍처 | 저장소 근거 / 경계 |
| --- | --- | --- | --- |
| **데스크톱 PC · 맥북 트랙패드** | `current` | `>=1280px` 3단 반응형 레이아웃, 수평 휠/트랙패드 팬·줌([`studio-horizontal-wheel.ts`](../../apps/web/src/domains/creator/studio-horizontal-wheel.ts)), `⌘K` 한국어 초성(`ㄹㅍ`, `ㅇㅂㄷㅅㄷ`) 명령 팔레트 | [`multidevice-spectrum-ux.contract.test.ts`](../../apps/web/src/shared/components/workspace/multidevice-spectrum-ux.contract.test.ts), [`studio-bg3d-duo-ots-remotion-offline.ts`](../../apps/web/src/domains/creator/bg3d/studio-bg3d-duo-ots-remotion-offline.ts) |
| **아이패드 · 태블릿 · 터치스크린** | `current` | `768–1279px` / `<=767px` 반응형 셸, `>=44px` 터치 타깃, `env(safe-area-inset-bottom)`, 2/3/4손가락 탭(12px·320ms 판정 + 8ms 햅틱), 120–240Hz 스타일러스 `getCoalescedEvents` + `getPredictedEvents` + 기울기(tiltX/Y), Capacitor 모바일 셸(`apps/mobile`) | [`studio-mobile-history-touch-gesture-host.ts`](../../apps/web/src/domains/creator/hardware/mobile-history-touch-gesture-host.ts), [`gpu-stylus-subpixel-predictor.ts`](../../apps/web/src/domains/creator/render/gpu-acceleration/gpu-stylus-subpixel-predictor.ts) |
| **왼손 단축키 · 디지타이저 (WebHID)** | `current` | Chrome `navigator.hid` 직접 연결 + 바이너리 `InputReport` 파서: **TourBox Neo/Elite**(`0x0483`), **Wacom ExpressKey Remote**(`0x056a`, 72단계 터치 링), **Xencelabs Quick Keys**(`0x28bd`). 3종 키맵 프리셋(`inking`/`coloring`/`retouch`), 실시간 키 리바인딩, `simulateReport()` 진단기 | [`studio-webhid-left-hand-device.ts`](../../apps/web/src/domains/creator/drawing/studio-webhid-left-hand-device.ts) |
| **외장 매크로 패드 브리지 (Stream Deck · TourBox)** | `current` | 루프백 전용 `ws://127.0.0.1:47615` 페어링 토큰 fail-closed 브리지 + 실카탈로그 대조 검증을 통과한 TourBox·Stream Deck 3×5(15키) 프로필 JSON 내보내기 | [`studio-hardware-bridge.ts`](../../apps/web/src/domains/creator/studio-hardware-bridge.ts), [`studio-hardware-profiles.ts`](../../apps/web/src/domains/creator/hardware/hardware-profiles.ts) |
| **웹캠 포즈 · 손 추적** | `current` | 브라우저 웹캠 스트림 기반 VRM 아바타·3D 마네킹 포즈·손 추적 및 SQLite 캘리브레이션 저장 | [`use-studio-vrm-webcam-session.ts`](../../apps/web/src/domains/creator/vrm/use-studio-vrm-webcam-session.ts), [`studio-mannequin-webcam-tracking.ts`](../../apps/web/src/domains/creator/scene-3d/studio-mannequin-webcam-tracking.ts), [`studio-mannequin-hand-tracking.ts`](../../apps/web/src/domains/creator/scene-3d/studio-mannequin-hand-tracking.ts) |
| **WebXR VR 헤드셋 · AR 패스스루** | `current` (런타임) / `target` (실기기 양안 QA) | Three.js `WebXRManager` 기반 `immersive-vr`·`immersive-ar` 세션 컨트롤러, 90° 곡면 캐노피 공간 웹툰 리더(최대 5장 베이스 + 3깊이 레이어 메모리 상한, AR hit-test 레티클 배치), 3D 배경 공간 콘티 배치 계획(96컷 한도) | [`studio-webxr-session.ts`](../../apps/web/src/domains/creator/studio-webxr-session.ts), [`spatial-reader-runtime.ts`](../../apps/web/src/domains/creator/spatial-reader/spatial-reader-runtime.ts), [XR 리서치 문서](../studio-xr-research-and-spatial-storyboard-2026-09-06.md) |
| **WebMIDI 컨트롤러** | `migration` (감지 완료 · 표면 `target`) | `nextgen-web-capabilities.ts`에서 `navigator.requestMIDIAccess` 능력 감지 완료. MIDI 노브·페이더 CC 메시지를 브러시 크기·불투명도·레이어 믹서에 매핑하는 제작 표면 연결은 후속 과제 | [`nextgen-web-capabilities.ts`](../../apps/web/src/shared/lib/web-platform-capabilities.ts) |
| **폴더블 듀얼 스크린** | `target` | `Window.viewport.segments` 및 CSS `horizontal-viewport-segments` / `env(viewport-segment-*)`로 힌지(fold) 영역을 피해 좌측 캔버스·우측 인스펙터/레퍼런스를 분리 배치하는 레이아웃 | 로드맵 (`target`) |
| **스마트워치 크라운 컴패니언** | `target` | 초소형 화면 직접 드로잉 대신, 손목 크라운 회전을 브러시 크기·캔버스 회전 다이얼로 쓰고 탭으로 Undo/스포이트를 트리거하는 로컬 브리지(`ws://127.0.0.1:47615` 호환 프로토콜) 컴패니언 모드 | 로드맵 (`target`, 시각 에셋 `device-watch.webp` 준비 완료) |
| **스마트TV 10ft · 듀얼스크린 검수** | `target` | 리모컨 D-Pad 포커스 링 기반 10ft 원거리 원고 시사회·컷 검수 뷰어, 태블릿(캔버스) ↔ TV/보조 모니터(`Window Management` API) 실시간 풀스크린 미러링 | 로드맵 (`target`, `window-management` 감지 `current`, `device-tv.webp` 준비 완료) |
| **Gamepad API · USB 풋페달** | `target` | `navigator.getGamepads()` 아날로그 스틱 → 3D 카메라 오빗/패닝, USB 풋페달(HID/키보드 에뮬레이션) → 스페이스 캔버스 이동·스포이트 홀드·녹음 PTT 핸즈프리 바인딩 | 로드맵 (`target`) |
| **AR 글라스** | `target` | 경량 WebXR 패스스루 + 핸드 핀치 기반 허공 레퍼런스 핀 보드 및 실척 배경 구도 점검(실기기 광학·양안 가독성 검증 필요) | 로드맵 (`target`, `device-ar-glasses.webp` 준비 완료) |

### 5.2 Chrome WebHID 왼손 리모컨 직결 아키텍처 (`current`)

기존 웹 드로잉 앱에서 TourBox나 Wacom ExpressKey Remote를 쓰려면 제조사 전용 데스크톱 앱이 OS 전역 키보드 단축키를 흉내 내야 했다. 그러면 브라우저 단축키와 충돌하거나 한글 IME 상태에서 단축키가 씹히는 고질병이 생긴다.

ToonStudio의 [`studio-webhid-left-hand-device.ts`](../../apps/web/src/domains/creator/drawing/studio-webhid-left-hand-device.ts)는 **브라우저가 USB/블루투스 HID 바이너리 리포트를 직접 수신**해 IME 상태와 무관하게 스튜디오 액션을 실행한다.

```ts
// WebHID 왼손 리모컨 직결 및 바이너리 패킷 해석 흐름 (studio-webhid-left-hand-device.ts)
import { createWebHidLeftHandController } from "@/domains/creator/drawing/studio-webhid-left-hand-device";

const controller = createWebHidLeftHandController({
  keymapPreset: "inking", // "inking" | "coloring" | "retouch"
  onAction: (event) => {
    // event.action: "brush.size+" | "brush.size-" | "canvas.rotate" | "history.undo" | "history.redo" | "eyedropper"
    // Wacom ExpressKey 72-step 터치 링 랩어라운드(71 → 0) 보정 완료된 delta 전달
    dispatchStudioAction(event.action, event.delta);
  },
});

const result = await controller.connect("tourbox"); // 보안 컨텍스트(HTTPS/localhost) 자동 검증
```

WebHID를 지원하지 않는 브라우저(Firefox·Safari)에서는 [`studio-hardware-bridge.ts`](../../apps/web/src/domains/creator/studio-hardware-bridge.ts)의 루프백 WebSocket(`ws://127.0.0.1:47615`)과 실카탈로그 대조 JSON 프로필([`studio-hardware-profiles.ts`](../../apps/web/src/domains/creator/hardware/hardware-profiles.ts))로 우아하게 이어진다.

---

## 6. 차세대 크롬(Chrome) 웹 플랫폼 API 실전 가이드

최신 Chrome 플랫폼 API를 도입할 때 가장 위험한 태도는 "크롬에서만 동작하게 코드를 짜서 Safari·Firefox 사용자를 깨뜨리는 것"이다. ToonStudio는 **2계층 점진적 향상(Progressive Enhancement)** 원칙으로 이 위험을 통제한다.

1. **Zero-Throw 중앙 능력 감지기 (`current`)**: [`apps/web/src/shared/lib/nextgen-web-capabilities.ts`](../../apps/web/src/shared/lib/web-platform-capabilities.ts)가 **27종 차세대 웹 API**를 단 한 번의 예외도 던지지 않고 판별하며, 설정의 [실험 기능 패널(`NextgenLabSettingsSection.tsx`)](../../apps/web/src/domains/account/ExperimentalFeatureSettingsSection.tsx)이 사용자 기기의 실제 지원 상태를 투명하게 보여 준다.
2. **폴백 완결형 크리에이터 도구 레이어 (`current`)**: [`apps/web/src/domains/creator/nextgen-web-platform/chrome-nextgen-apis.ts`](../../apps/web/src/domains/creator/browser-creation-tools/browser-creation-capabilities.ts)와 [`chrome-nextgen-media-tools.ts`](../../apps/web/src/domains/creator/browser-creation-tools/browser-media-tools.ts)가 11종 핵심 API에 대해 미지원·권한 거부·모션 축소 시 대체 경로를 코드로 고정한다.

### 6.1 차세대 Chrome API 총괄 지원·폴백 매트릭스

| API | 현재 적용 상태 | 주요 브라우저 지원 범위 (2026 기준) | ToonStudio 실전 활용 | 점진적 향상 & 폴백 전략 |
| --- | --- | --- | --- | --- |
| **View Transitions API** (`document.startViewTransition`) | `current` | Chrome/Edge 111+, Safari 18+, Firefox 단계 확대 | 작품 상세 → 리더 전환, 스코프 UI 전환(`runScopedViewTransition`) | `prefers-reduced-motion: reduce` 또는 미지원 시 즉시 DOM 갱신(`usedViewTransition: false`) |
| **CSS Anchor Positioning + Popover API** (`anchor-name`, `popover`) | `current` (감지·스타일) / `migration` (전면 이관) | Chrome/Edge 125+(Anchor), 전 주요 브라우저(Popover) | 툴팁·브러시 메뉴를 JS 좌표 계산 없이 브라우저 top-layer에 부착 | `@supports (anchor-name: --x)` 분기 + 기존 포지셔닝·접근성 포커스 복원 유지 |
| **Scroll-Driven Animations** (`animation-timeline: view()` / `scroll()`) | `current` | Chrome/Edge 115+, Safari/Firefox 점진 지원 | 4대 핵심 CSS 시트(`mobile-first-shell.css`, `workspace-visual-v3.css` 등)의 스크롤 연동 모션·진행 바 | `@supports (animation-timeline: view())` 내부에만 선언 + `prefers-reduced-motion: reduce` 비활성화 |
| **Speculation Rules API** (`<script type="speculationrules">`) | `current` | Chromium 전용 (Chrome 121+ prerender) | COOP/COEP 경계를 넘는 공개 페이지 → `/studio` 문서 이동 즉시 체감화 | Firefox·Safari는 태그를 무해하게 무시. **`document.prerendering` 가드로 OPFS SQLite 잠금 경합 차단** |
| **Compute Pressure API** (`PressureObserver`) | `current` (관측·정책 정의) / `target` (자동 다운스케일 배선) | Chrome/Edge 125+ 데스크톱 한정 | CPU 압력 4단계(`nominal` 60fps/4워커 → `fair` 45fps → `serious` 30fps → `critical` 15fps/1워커) 감지 및 설정실 표시 | 미지원 환경에서 no-op 해제 함수 반환, 수동 성능 설정 유지 |
| **Viewport Segments API** (`horizontal-viewport-segments`) | `target` | Chromium 폴더블 기기(Surface Duo·Galaxy Z Fold 계열) | 힌지 영역을 피한 캔버스/인스펙터 분할 레이아웃 | 미지원·단일 화면에서는 기존 3단 반응형(`768px`/`1280px`) 그대로 유지 |
| **EyeDropper API** (`new EyeDropper().open()`) | `current` | Chrome/Edge 데스크톱 (Safari·Firefox 미지원) | 브라우저 창 바깥 레퍼런스 이미지·데스크톱 화면에서 즉시 색 추출(`sampleScreenColorWithEyeDropper`) | 미지원·권한 제한 시 엄선된 Starlight OKLCH 스와치 팔레트 + 캔버스 내장 스포이트로 즉시 전환 |
| **WebNN (`navigator.ml`) & Built-in Prompt API (`LanguageModel`)** | `current` (프로브·감지) / `target` (온디바이스 생성 통합) | WebNN: Chromium 실험/CR 단계 · Built-in AI: Chrome 148+ 오픈 웹 정식 | `probeWebNnRuntime()`으로 `npu → gpu → cpu` 순차 탐지, 키 없는 온디바이스 텍스트 보조 후보 | WebNN 미지원 시 `webgpu → wasm-simd` 자동 하향, Built-in AI 부재 시 기존 로컬/BYOK 경로 유지 |
| **`scheduler.yield()` · Local Font Access · Document PiP · HDR P3** | `current` | Chromium 데스크톱 중심 (`matchMedia(color-gamut: p3)` 광범위) | 메인 스레드 양보(`yieldToMainThread`), PC 설치 폰트 한국어 웹툰 5분류 자동 인덱싱(`queryWebtoonLocalFonts`), 떠다니는 레퍼런스 PiP 창(`openStudioReferencePipWindow`), `display-p3` + `float16` 캔버스 탐지 | `setTimeout(0)` 양보, 번들 웹툰 폰트 6종 프리셋, 화면 내 접이식 패널, 표준 `sRGB` 자동 폴백 |

### 6.2 하이라이트 실전 레시피: Speculation Rules + COOP/COEP + OPFS 잠금 충돌 막기

웹 개발 실무에서 Speculation Rules를 무턱대고 도입했다가 가장 자주 밟는 지뢰가 **부작용이 있는 부팅 로직**이다. 특히 ToonStudio는 공개 페이지(`/`)와 스튜디오(`/studio`)가 `COOP/COEP` 헤더 경계를 넘나들기 때문에 SPA 라우팅이 아니라 **문서 이동(Document Navigation)**이 일어난다. 이때 사용자가 "스튜디오 열기" 버튼에 마우스를 올린 순간(`eagerness: "moderate"`) 브라우저가 백그라운드에서 `/studio`를 미리 렌더링해 버리면, 숨어 있는 프리렌더 탭이 이미 열려 있던 다른 편집기 탭의 **OPFS SQLite 단독 쓰기 잠금을 뺏어 버리는 사고**가 날 수 있다.

[`apps/web/src/shared/lib/speculation-rules.ts`](../../apps/web/src/shared/lib/speculation-rules.ts)는 이 함정을 단 7줄의 가드로 완벽하게 막았다.

```ts
// apps/web/src/shared/lib/speculation-rules.ts 실제 패턴
export function runWhenDocumentActivated(task: () => void, doc: Document = document): void {
  if ((doc as Document & { readonly prerendering?: boolean }).prerendering !== true) {
    task();
    return;
  }
  // 사용자가 실제로 링크를 클릭해 프리렌더 문서가 활성화될 때까지
  // SQLite 잠금·페이지뷰 전송·라이브러리 동기화를 보류한다.
  doc.addEventListener("prerenderingchange", () => task(), { once: true });
}
```

### 6.3 실전 레시피: `scheduler.yield()`와 `Compute Pressure` 결합

대용량 웹툰 원고 필터나 내보내기 타일을 처리할 때 메인 스레드가 50ms 이상 묶이면 펜 입력과 취소 버튼이 얼어붙는다. ToonStudio는 [`chrome-nextgen-apis.ts`](../../apps/web/src/domains/creator/browser-creation-tools/browser-creation-capabilities.ts)에서 `scheduler.yield()`를 우선 호출하고, 미지원 브라우저에서는 `setTimeout(0)`으로 내려가며, `PressureObserver`가 `serious`·`critical`을 보고하면 프레임당 양보 주기(`yieldEveryNFrames: 4 → 2 → 1`)와 동시 워커 수(`4 → 1`)를 단계적으로 낮추는 정책 테이블(`COMPUTE_PRESSURE_POLICIES`)을 제공한다.

```ts
import {
  createComputePressureMonitor,
  yieldToMainThread,
} from "@/domains/creator/nextgen-web-platform/chrome-nextgen-apis";

const monitor = createComputePressureMonitor((policy) => {
  // nominal(60fps/4워커) → fair(45fps/3워커) → serious(30fps/2워커) → critical(15fps/1워커)
  applyWorkerConcurrency(policy.maxConcurrentWorkers, policy.previewScale);
});

for (let i = 0; i < tiles.length; i += 1) {
  processTile(tiles[i]);
  const { yieldEveryNFrames } = monitor.getPolicy();
  if ((i + 1) % yieldEveryNFrames === 0) {
    await yieldToMainThread({ signal: abortController.signal });
  }
}
monitor.disconnect();
```

---

## 7. 범용 9-LLM CLI · MCP 브리지 & 장시간 10,000획 지구력 검증 (`current`)

특정 AI 공급사에 종속되지 않고 창작자와 개발자가 원하는 모델을 자유롭게 연결할 수 있도록 [`scripts/toonstudio-llm-mcp-cli.mjs`](../../scripts/toonstudio-llm-mcp-cli.mjs)와 라이브 가이드(`/tech` → **범용 LLM · CLI · MCP · API** 탭)를 통합했다.

- **9대 LLM/IDE 클라이언트 원클릭 설정 생성**: `gemini-cli`, `claude-code`, `codex-cli`, `meta-llama`, `mistral-muse`, `cursor`, `windsurf`, `openrouter-bridge`, `ollama-local`(₩0 오프라인 폴백).
- **10종 MCP 도구 & 5종 `toon://` 리소스**: `studio_canvas_inspect`, `studio_canvas_apply_action`, `studio_pm_conveyor_status`, `studio_pm_handoff_cut`, `studio_settlement_preview`, `studio_asset_smart_search`, `studio_vrm_autofit_audit`, `studio_remotion_render_plan`, `studio_export_platform_qc`, `studio_stroke_endurance_bench`. 쓰기 동작은 기본 `TOONSTUDIO_MCP_DRY_RUN=1`로 보호된다.
- **10,000획 장시간 드로잉 지구력 실측 (`2026-11-23`, Node 24 로컬 실행)**:
  - 고정 `Float32Array` 링 버퍼(객체 할당 0) + `256px` Dirty-Tile LRU 상한(`128타일`) + Delta Undo 상한(`20단계`, 초과분 `9,980건` OPFS 스필) 조합으로 `3840×2160` 캔버스 기준 **총 `14.04 ms` · `p50 0.0009 ms` · `p95 0.005 ms` · `p99 0.0061 ms` · 힙 증가 `+0.74 MB`**(60fps 프레임 예산 `16.6 ms` 통과).

## 8. 컴퓨터과학·그래픽스 논문 근거 & Wave 6·7 래칫 스냅샷 (`2026-11-23`)

- **핵심 학술 근거 매핑 (`/tech` 논문 탭)**: Kubelka & Munk(1931, 7밴드 WGSL 분광 혼색) · Ink & Switch(2019, Local-First OPFS SQLite) · Nicolaescu et al.(2016, YATA/Yjs CRDT) · Yuksel et al.(2011, 구심 Catmull-Rom 스타일러스 예측) · Vaidyanathan et al.(SIGGRAPH 2023, NTC R&D) · W3C WebAssembly Memory64 & Compute Pressure API.
- **Wave 6·7 최종 잠금 래칫 (`2026-11-23`)**:
  - 저장소 전역 엄격 린트(`lint:strict`): **0 오류 · 0 경고** (`lintStrictMaxWarnings: 490 → 1`)
  - Studio 진입 그래프 금지 도메인: **`0 / 41`** (`지연 무효화 모듈 0개`)
  - `StudioCuttoonEditorHost.tsx` 분해: **`29,365줄 → 22,836줄`**, 거대 소스 초과분 **`−11,182줄`**, 미연결 고아 모듈 **`−20건`**(`664 → 644`)
  - 전 페이지 UI/UX 통일: **44종 투명 WebP 주얼 아틀리에 스프라이트**, 캡슐형 오프라인 배지(`StudioOfflinePanel.tsx`), 2px 잉크 도착 헤어라인(`RouteEnterMotion.tsx`), 푸터 `/compare/studio`·`/tech` 직행 진입점 통합.

---

## 9. Wave 8·9·10·11 차세대 기술 총괄 아키텍처 (발표용 마스터 요약)

Wave 1~7이 "브라우저 안에 설치 0초의 드로잉·3D·협업·게이트 기반"을 세웠다면, **Wave 8~11**은 웹툰 제작·디자인·발표·협업·교육·출고·하드웨어 가속까지 **단일 로컬-퍼스트 브라우저 OS**로 완성하는 기술 도약이다. 외부 발표나 기술 세미나에서 바로 한 장으로 설명할 수 있도록 `current`(현재 `main` 반영 완료), `migration`(Wave 11 병렬 통합 트랙), `target`(의도적 비도입·후속 경계)을 엄격히 분리해 정리한다.

```mermaid
flowchart TD
  subgraph W8["Wave 8: 감각 UX · 브랜드 · 가상 아틀리에 (current)"]
    UX["예측 가능 리치 툴팁 · 촉각 마이크로 모션<br/>모바일 자기장 스냅 물리 · 가상 스튜디오 6스테이션"]
  end

  subgraph W9["Wave 9: 올인원 프로 제작 스위트 (current · 전부 ₩0 로컬)"]
    BF["무료 502 선택 브러시(640 등록)<br/>+ 183 실제 RGBA/3D LUT 필터"]
    DocDesign["제로 의존성 바이너리 .pptx OOXML<br/>+ Canva·Figma·Excalidraw 디자인 에디터"]
    SpatialAI["5-평면 홀로그램 WebXR · 4K~8K UHD 햅틱 그리드<br/>아이디어→웹툰 6단계 · 감정 음성 코치/이어콘"]
    CraftSync["HLC+VectorClock 타일 CRDT 무손실 병합<br/>2D→3D 자동 라이팅 · 굿즈 칼선 SVG · 10초 필압 보정"]
  end

  subgraph W10["Wave 10: OS 네이티브 PWA · 한국 실무/교육 폐루프 (current)"]
    OS["PWA file_handlers · WCO 안전여백<br/>로컬 폰트 Rights BOM 감사"]
    KR["한국 웹툰 10단계 컷 바통 · 3.3% 원천징수 정산<br/>교실 5축 실기 루브릭 · 포트폴리오 폐루프"]
  end

  subgraph W11["Wave 11: GPU·Wasm SIMD·WebCodecs·붉은펜·DX (migration 병렬 트랙 + current)"]
    Compute["WebGPU Compute 자동 플랫팅/JFA(1~16px)<br/>Wasm SIMD128 + OffscreenCanvas 제로카피 풀"]
    Ship["하드웨어 WebCodecs MP4 + WAV 9:16 숏폼<br/>비출력 붉은펜 오버레이 · 브러시/필터 전수 픽셀 감사"]
    DX["package.json 336개 10대 그룹 CLI (current)<br/>루트 설정·ENV 맵 · 기술 백서 통합"]
  end

  W8 --> W9 --> W10 --> W11
```

### 9.1 Wave 8·9·10·11 핵심 기술 총괄 매트릭스 (`current` · `migration` · `target`)

| Wave | 기술 영역 | 상태 | 핵심 구현 원리 및 발표 포인트 | 저장소 근거 경로 |
| --- | --- | --- | --- | --- |
| **Wave 8** | **촉각 UX · 예측 툴팁 · 가상 스튜디오 6스테이션** | `current` | 주얼 아틀리에 브랜드 아이콘 팔레트 최적화(`−617 KB`), 호버 전 결과를 보여 주는 리치 액션 프리뷰 툴팁, CSS 촉각 쉬머 모션, 모바일 자기장 스냅·드래그 물리, 재질별 Web Audio 발걸음 음향 | [`predictable-action-previews.ts`](../../apps/web/src/shared/components/predictable-action-previews.ts), [`atelier-motion.css`](../../apps/web/src/app/styles/atelier-motion.css), [`touch-drag-physics.ts`](../../apps/web/src/shared/lib/tactile-touch-audio/touch-drag-physics.ts), [`virtual-atelier-stations-engine.ts`](../../apps/web/src/domains/creator/virtual-space/interactive-stations/virtual-atelier-stations-engine.ts) |
| **Wave 9** | **무료 502종 선택 브러시 + 183종 실제 RGBA/3D LUT 필터** | `current` | **전부 100% 무료(₩0)**: 브러시 502종 선택(Core+Pro 246 + MyPaint CC0 196 + 글로벌 시그니처 60 · 전체 등록 640종), 필터 183종(스튜디오 86 + Photoshop-Web 61 + 마스터 LUT/웹툰 36) + RGBA16F 비파괴 노드 11종 + KM7 안료 필터 4종 | [`global-master-brush-catalog.ts`](../../apps/web/src/domains/creator/brush/global-master-collection/global-master-brush-catalog.ts), [`master-filter-lut-catalog.ts`](../../apps/web/src/domains/creator/filter/master-lut-fx/master-filter-lut-catalog.ts), [`brush-filter-competitor-data.ts`](../../apps/web/src/domains/showcase/brush-filter-competitor-data.ts) |
| **Wave 9** | **제로 의존성 바이너리 `.pptx` OOXML 엔진** | `current` | 외부 유료/무거운 SDK 없이 순수 TypeScript ZIP(CRC-32) + ISO/IEC 29500 OOXML 바이너리 생성·가져오기. PowerPoint·Keynote·LibreOffice 호환 SmartArt·네이티브 차트·표·슬라이드 애니메이션 | [`ooxml-pptx-builder.ts`](../../apps/web/src/domains/creator/presentation-ooxml/pptx-ooxml/ooxml-pptx-builder.ts), [`ooxml-pptx-parser.ts`](../../apps/web/src/domains/creator/presentation-ooxml/pptx-ooxml/ooxml-pptx-parser.ts) |
| **Wave 9** | **미리캔버스·Canva·Figma·Excalidraw 올인원 웹 디자인 에디터** | `current` | 14종 실전 포맷 원클릭 앵커 리플로(매직 리사이즈), Figma Auto-Layout 제약 솔버 & 마스터-인스턴스 오버라이드 전파, Excalidraw 손그림 스케치 패스, 브랜드 키트·포토 프레임 | [`magic-resize-engine.ts`](../../apps/web/src/domains/creator/design-layout-editor/magic-resize-engine.ts), [`figma-autolayout-engine.ts`](../../apps/web/src/domains/creator/design-layout-editor/autolayout-engine.ts), [`excalidraw-sketch-path.ts`](../../apps/web/src/domains/creator/design-layout-editor/excalidraw-sketch-path.ts) |
| **Wave 9** | **HLC + VectorClock 256×256 타일 CRDT 무손실 병합** | `current` | Kulkarni et al.(2014) Hybrid Logical Clock + Vector Clock 기반 오프라인 다중 기기 편집 충돌 자동 해결. 교환·결합·멱등 결합 반격자(Join-Semilattice)로 단절 후 재접속 시 1타일 손실 없이 병합 | [`hlc-vector-clock.ts`](../../apps/web/src/domains/creator/offline/tile-clock-crdt/hlc-vector-clock.ts), [`tile-layer-crdt-merger.ts`](../../apps/web/src/domains/creator/offline/tile-clock-crdt/tile-layer-crdt-merger.ts) |
| **Wave 9** | **4K~8K UHD 엣지 렌더링 · 반응형 햅틱 그리드** | `current` | 125%·150%·175% 비정수 DPR에서도 1물리픽셀 헤어라인·타일 경계를 정수 정렬하고 VRAM 타일 예산을 관리하며, 25~800% 줌 적응형(`metric`·`webtoon-gutter`·`golden-ratio`) 햅틱 그리드 제공 | [`uhd-dpr-tile-budgeter.ts`](../../apps/web/src/domains/creator/render/uhd-edge-grid/uhd-dpr-tile-budgeter.ts), [`responsive-haptic-grid.ts`](../../apps/web/src/domains/creator/render/uhd-edge-grid/responsive-haptic-grid.ts) |
| **Wave 9** | **홀로그램 5-평면 오프액시스 WebXR 공간 웹툰** | `current` | 화면 기준면(`z=0`, Zero-Parallax) 전·후방 5개 깊이 평면에 비대칭 절두체(Off-Axis Projection) 시차를 적용해 마우스·자이로·WebXR 헤드셋에서 입체 웹툰 무대 연출 | [`hologram-spatial-projection.ts`](../../apps/web/src/domains/creator/hologram-webtoon/hologram-spatial-projection.ts) |
| **Wave 9** | **아이디어 → 웹툰 6단계 멀티에이전트 & 연속성 감사** | `current` | 서사 비트 → 캐릭터 시트 → 컷 콘티 → 연출 → 식자 → 연속성 감사까지 6단계 결정론 파이프라인과 장르 팩(판타지·무협·느와르·코미디·스릴러) 오케스트레이션 | [`episode-pipeline.ts`](../../apps/web/src/domains/creator/story-premise/episode-pipeline.ts), [`episode-continuity.ts`](../../apps/web/src/domains/creator/story-premise/episode-continuity.ts) |
| **Wave 9** | **감정·상황 적응형 음성 코치 & 어쿠스틱 이어콘** | `current` | 한/영 문장 운율·호흡 분할 플래너 + 5종 감정 톤 Web Audio 마림바·셀레스타 5음계 어쿠스틱 이어콘 프리큐(외부 MP3 0바이트) + 뉴럴 음성 어댑터 | [`expressive-prosody-engine.ts`](../../apps/web/src/domains/creator/voice-coach/expressive-prosody-engine.ts), [`acoustic-earcon-synth.ts`](../../apps/web/src/domains/creator/voice-coach/acoustic-earcon-synth.ts), [`neural-voice-adapters.ts`](../../apps/web/src/domains/creator/voice-coach/neural-voice-adapters.ts) |
| **Wave 9** | **2D→3D 자동 라이팅 · 굿즈 칼선 SVG · 10초 필압 보정** | `current` | 2D 컷 RGBA에서 주광·보조광·림라이트 색온도를 추출해 3D 씬 조명에 동기화, 알파 Distance-Field+RDP로 아크릴 키링/스티커 칼선 SVG·CMYK 프리플라이트 생성, 10초 시필로 3차 베지어 필압 커브·펜촉 마모 개인 보정 | [`cut-to-3d-lighting-matcher.ts`](../../apps/web/src/domains/creator/lighting-cutline-calibration/cut-to-3d-lighting-matcher.ts), [`goods-print-cutline-preflight.ts`](../../apps/web/src/domains/creator/lighting-cutline-calibration/goods-print-cutline-preflight.ts), [`stylus-pressure-calibrator.ts`](../../apps/web/src/domains/creator/lighting-cutline-calibration/stylus-pressure-calibrator.ts) |
| **Wave 10** | **OS 네이티브 PWA `file_handlers` · WCO · 로컬 폰트 Rights BOM** | `current` | OS 파일 탐색기 더블클릭 직결(`window.launchQueue`), Window Controls Overlay 안전여백, `window.queryLocalFonts()` ↔ 상업 라이선스 자동 감사·경고 브리지 | [`pwa-file-launch-queue.ts`](../../apps/web/src/shared/lib/pwa-file-launch-queue.ts), [`local-system-font-bridge.ts`](../../apps/web/src/domains/creator/lettering/local-system-font-bridge.ts), [`manifest.webmanifest`](../../apps/web/public/manifest.webmanifest) |
| **Wave 10** | **한국 웹툰 10단계 컷 바통 · 교실 5축 실기 루브릭** | `current` | 한국 실무 10단계 공정 바통 검증 + 외주 3.3% 원천징수(10원 미만 절사) 정산, 교실 과제→제출→붉은펜·음성 첨삭→5축 루브릭→학기 포트폴리오 폐루프 및 가상 스튜디오 개인 마감 직행 | [`korean-10stage-cut-handoff.ts`](../../apps/web/src/domains/creator/pipeline-governance/korean-10stage-cut-handoff.ts), [`classroom-critique-rubric.ts`](../../apps/web/src/domains/learn/classroom-critique-rubric.ts) |
| **Wave 11** | **WebGPU Compute 자동 플랫팅 · Jump-Flooding(JFA) · 1~16px 틈새 닫기** | `current` (CPU 0~12px 기반) / `migration` (WGSL Compute 트랙) | 기존 형태학 갭 클로징([`studio-lineart-gap-closing.ts`](../../apps/web/src/domains/creator/fill/studio-lineart-gap-closing.ts))을 WGSL `@compute @workgroup_size(16,16)` 3종 셰이더(`gap_close_dilate`·`jump_flood_step`·`flatting_region_fill`) + WebGPU Subgroups 프로브 + TypedArray 완전 동치 폴백으로 확장 | 기반: [`studio-lineart-gap-closing.ts`](../../apps/web/src/domains/creator/fill/studio-lineart-gap-closing.ts) · 통합 트랙: `apps/web/src/domains/creator/fill/webgpu-flatting/` |
| **Wave 11** | **Wasm SIMD128 바이너리 커널 + Web Worker/`OffscreenCanvas` 제로카피 풀** | `migration` (Wave 11 병렬 트랙) | 41바이트 표준 `v128` SIMD `WebAssembly.validate()` 프로브 + 인라인 Wasm 선형 메모리 픽셀 커널 + `Transferable ArrayBuffer` 제로카피 워커 풀(크래시 자동 재기동·`AbortSignal` 취소) | 통합 트랙: `apps/web/src/domains/creator/render/worker-wasm-offload/` |
| **Wave 11** | **브라우저 ₩0 하드웨어 WebCodecs MP4 + WAV 오디오 믹스 9:16 숏폼** | `current` (기반 멀티플렉서) / `migration` (9:16 완결 트랙) | 기존 WebCodecs ISO-BMFF 멀티플렉서([`studio-webcodecs-mp4.ts`](../../apps/web/src/domains/creator/timeline/webcodecs-mp4.ts), [`webcodecs-cuts-exporter.ts`](../../apps/web/src/domains/creator/browser-creation-tools/webcodecs-cuts-exporter.ts))를 실배선해 실제 재생 가능한 `.mp4` + 16-bit RIFF/WAVE `.wav` + `.vtt`/`.srt` 완결 출력 | 기반: [`studio-webcodecs-mp4.ts`](../../apps/web/src/domains/creator/timeline/webcodecs-mp4.ts) · 통합 트랙: `apps/web/src/domains/creator/export/shorts-webcodecs-mp4/` |
| **Wave 11** | **PD·강사 비출력(`99_NONPRINT_REDLINE_OVERLAY`) 붉은펜 오버레이 양방향 동기화** | `migration` (Wave 11 병렬 트랙) | 컷 좌표 핀 클릭 시 뷰포트 자동 점프, 붉은펜 수정 완료 상태와 검수 보드 즉시 동기화, PNG/PSD/웹툰 출고 시 비출력 레이어 **0픽셀 강제 필터링** 가드 | 통합 트랙: `apps/web/src/domains/creator/review/redline-overlay/` |
| **Wave 11** | **60종 브러시 × 36종 필터 전수 픽셀 변별력 감사 & DX 스크립트 카탈로그** | `migration` (픽셀 감사) / `current` (DX CLI·가이드) | 브러시 1,770쌍·필터 630쌍 픽셀 RMSE 전수 감사 및 컨택트시트 검증(`scripts/audit-brush-filter-visual-uniqueness.mjs`), `package.json` 336개 스크립트 10대 한글 그룹 CLI([`scripts/repo-scripts-catalog.mjs`](../../scripts/repo-scripts-catalog.mjs)) | [`scripts/repo-scripts-catalog.mjs`](../../scripts/repo-scripts-catalog.mjs), [`repo-scripts-and-configs-guide.md`](../engineering/repo-scripts-and-configs-guide.md) |
| **비도입 경계** | **원격 유료 GPU 렌더팜 · 서버 FFmpeg 팜 · 4인+ Remotion 전환 · 실기기 XR/폴더블 QA** | `target` (의도적 비도입/후속) | ₩0 로컬 우선 단위경제 수호를 위해 원격 GPU 렌더팜·서버 트랜스코딩 클러스터는 도입하지 않음. 팀 4인 이상 전환 시 Remotion 라이선스/런타임 전환 및 실기기 양안·힌지 QA를 후속 관문으로 유지 | [1인 기업 상용화 라이선스 감사](../legal/solo-founder-commercial-license-audit-20261122.md) |

---

## 10. 풀스택 유·무료 라이브러리 전수 비교 & 클린룸 내재화 전략

웹 기반 창작 도구가 네이티브 데스크톱 DCC와 정면 승부하려면 **(1) 검증된 퍼미시브(MIT/Apache-2.0/BSD/MPL-2.0) 오픈소스 엔진을 정확히 조합**하고, **(2) 독점 상용 SDK가 쥐고 있는 핵심 기능은 합법적 공개 논문(SIGGRAPH/EGSR/IEEE)과 오픈 국제 표준(ISO/W3C/Khronos)만으로 클린룸 내재화**하는 투트랙 전략이 필수다.

### 10.1 무료 퍼미시브(MIT / Apache-2.0 / BSD / MPL-2.0) 최강 풀스택 인벤토리

| 라이브러리 / 엔진 | 라이선스 | ToonStudio 적용 상태 (2026-11-23 실측) | 핵심 강점 및 풀스택 역할 |
| --- | --- | --- | --- |
| **Vello** (`crates/studio-engine-vello`) / **Tiny-Skia** · **Lyon** | Apache-2.0 / MIT (Tiny-Skia: BSD-3) | `current` (`Vello` 통합 · `packages/studio-engine-vello`) / `target` (`Tiny-Skia`·`Lyon` 경량 폴백) | GPU Compute 기반 초고속 2D 벡터/경로 안티앨리어싱 렌더러. `Lyon` 경로 테셀레이션 + `Tiny-Skia` 결정론 CPU 폴백과 조합해 GPU 없는 기기까지 2D 품질 통일 |
| **ThorVG** (`@toonstudio/studio-engine-thorvg`) | MIT | `current` (`packages/studio-engine-thorvg`) | 초경량 C++/WASM 벡터·SVG·Lottie 런타임. 복잡한 UI 모션·스탬프·벡터 이펙트를 저메모리로 결정론 렌더링 |
| **Meshoptimizer** · **Draco** · **KTX2** | MIT / Apache-2.0 | `current` (`meshoptimizer@1.3.0`, `ktx2-encoder@0.6.0`, `@gltf-transform/*@4.5.1`) | 3D 배경·VRM 에셋 정점 캐시 최적화, 지오메트리 압축, GPU 네이티브 텍스처(BasisU/KTX2) 초고속 스트리밍으로 브라우저 VRAM 점유 60~80% 절감 |
| **Rapier2D / Rapier3D** | Apache-2.0 | `current` (`@dimforge/rapier3d-deterministic-compat@0.21.0`) | Rust/WASM 결정론 물리 엔진. 3D 배경 소품 배치·충돌, 캐릭터 망토·소품 물리, 2D 파티클 상호작용을 프레임 재현성 100%로 실행 |
| **HarfBuzz** · **Parley** | MIT / Apache-2.0 | `current` (`harfbuzzjs@1.6.4`) / `target` (`Parley` Rust 통합) | `HarfBuzz`로 한글·일본어·아랍어 OpenType 자간/커닝/세로쓰기 셰이핑 수행. 향후 Linebender `Parley`를 Vello와 결합해 다단 말풍선 리치 텍스트 레이아웃 고도화 |
| **Yjs** · **Automerge** · **Loro** | MIT | `current` (`yjs@13.6.33`, `@automerge/automerge@3.5.0`) / `target` (`Loro` 평가 후보) | `Yjs`(Cloudflare DO 실시간 협업) + `Automerge`(오프라인 브랜치) + 자체 HLC/VectorClock 타일 CRDT 운용. `Loro`(Rust/WASM Fugue+Movable Tree CRDT)는 복잡한 중첩 레이어 트리 동시 이동 최적화 후보 |
| **TypeGPU** | MIT | `target` (WGSL 파이프라인 고도화 후보) | TypeScript에서 WGSL 버퍼 레이아웃·바인드 그룹·셰이더 타입을 컴파일 시점에 검증해 96바이트 유니폼 정렬 실수나 바인딩 불일치를 원천 차단 |
| **Resvg** (`@resvg/resvg-wasm`) | MPL-2.0 (무수정 안전) | `current` (`@resvg/resvg-wasm@2.6.2`) | 브라우저 간 SVG 렌더링 편차를 없애는 Rust/WASM 결정론 SVG→RGBA 래스터라이저(말풍선·굿즈 칼선·인쇄물 정확 출력) |
| **ONNX Runtime Web** (`WebGPU` / `WebNN` / `Wasm SIMD`) | MIT | `current` (`onnxruntime-web@1.31.1`, `@huggingface/transformers@4.3.2`) | 서버 GPU 과금 ₩0으로 브라우저 로컬에서 세그멘테이션·깊이 추정·업스케일·포즈 추론을 WebGPU/WebNN/SIMD128로 실행 |
| **핵심 보완 퍼미시브 스택** | MIT / BSD-3 / Apache-2.0 | `current` (`package.json` 설치 완료) | `canvaskit-wasm@0.42.0`(Skia retained 벡터/PDF/CMYK), `three@0.187.0` + `@babylonjs/core@9.36.0` + `manifold-3d@3.5.1`(3D/불리언), `@sqlite.org/sqlite-wasm@3.53.0`(OPFS 권위 DB), `ag-psd@31.0.1`·`pdf-lib`·`pdfjs-dist`·`fflate`·`es-hangul` |

> **라이선스 가드레일 (`current`)**: `pnpm run audit:licenses`가 매 빌드 시 비상업(`CC BY-NC`, 예: `mixbox`) 및 미승인 강카피레프트(`GPL`/`AGPL`) 유입을 자동 차단한다. `opencascade.js`(LGPL-2.1)는 비수정 지연 로드 동적 경계로 격리하고, `remotion`(직원 3인 이하 무료)은 4인 이상 전환 시 라이선스/런타임 전환 경계를 문서로 고정했다([상용화 라이선스 감사 리포트](../legal/solo-founder-commercial-license-audit-20261122.md)).

### 10.2 상용 유료 라이브러리 벤치마크 vs 합법적 클린룸 수학·오픈 표준 내재화 매핑표

> **클린룸 내재화 4대 절대 원칙**:
> 1. 타사 상용 SDK·앱의 소스 코드, 바이너리 역컴파일 코드, 독점 LUT·가중치·에셋을 **단 1바이트도 복사하지 않는다**.
> 2. DRM, 라이선스 키 검증, 암호화 파일 포맷의 보호 장치를 **절대 우회하지 않는다**.
> 3. 오직 **공개 학술 논문(SIGGRAPH · EGSR · IEEE)**과 **오픈 국제 표준(ISO · W3C · Khronos)**의 수학적 원리만으로 클린룸 TypeScript / WGSL / Rust WASM을 독자 설계한다.
> 4. 모든 내재화 엔진은 결정론 단위 테스트와 픽셀/기하 불변식으로 독립 검증한다.

| 상용 유료 벤치마크 | 업계 대표 기능 | 합법적 공개 논문 · 오픈 표준 근거 | ToonStudio 클린룸 수학 내재화 아키텍처 | 현재 상태 |
| --- | --- | --- | --- | --- |
| **Clip Studio Paint(CSP) 엔진** | 벡터 선화 교차 지우개, 틈새 닫기 플랫팅, 듀얼 브러시 | Yuksel et al.(2011, 구심 Catmull-Rom), R-Tree 공간 색인(Guttman 1984, `rbush`), Jump Flooding Algorithm(Rong & Tan 2006), 오픈 PSD/SVG 규격 | Skia WebGL2 retained 벡터 선화 + 구심 Catmull-Rom 1프레임 예측 + 형태학/WGSL JFA 틈새 닫기 플랫팅 + `ag-psd` 상호운용 | `current` (선화·예측·CPU 갭클로징) · `migration` (WGSL JFA) |
| **Rebelle 유체·안료 엔진** | 수채화 젖은 번짐, 감산 안료 혼색, 2.5D 임파스토 질감 | Kubelka & Munk(1931, 2-플럭스 분광 반사), Chu & Tai(SIGGRAPH 2005, MoXi 수묵 유체 격자 볼츠만), 2.5D 높이맵 법선 음영 | 독자 7밴드 분광 KM WGSL(`studio-webgpu-km7-*`, `mixbox` 0바이트) + Hokusai Rust WASM 자연매체 + 젖은 종이 엣지 블룸([`studio-wet-edge-bloom-v1.ts`](../../apps/web/src/domains/creator/brush/studio-wet-edge-bloom.ts)) | `current` (KM7·Hokusai·블룸) · `target` (실시간 LBM 유체) |
| **Live2D Cubism SDK** | 2D 일러스트 2.5D 메쉬 워프, 표정 파라미터 리깅 | Delaunay 삼각분할, ARAP(As-Rigid-As-Possible, Igarashi et al. SIGGRAPH 2005), Mean Value Coordinates(Floater 2003), 오픈 VRM 1.0 규격 | 현재 3D 아바타 표정·립싱크는 오픈 VRM 1.0(`@pixiv/three-vrm`)으로 완전 구현; 2D 파츠 메쉬 워프는 ARAP+MVC 기반 독립 2D 리깅 그래프로 설계 | `current` (VRM 1.0 표정/추적) · `target` (2D ARAP 메쉬 워프) |
| **Spine 2D** | 2D 본(Bone) 스켈레탈 애니메이션, IK, 메쉬 스키닝 | FABRIK(Aristidou & Lasenby 2011, `closed-chain-ik`), Linear Blend Skinning(LBS) · Dual Quaternion Skinning(Kavan et al. 2007), glTF 2.0 스킨 규격 | 3D 본·IK·포즈 시퀀서는 Three.js + `closed-chain-ik`으로 운용; 2D 컷 리깅 애니메이션은 LBS/FABRIK 기반 JSON 결정론 키프레임 트랙으로 확장 가능 | `current` (3D IK/포즈) · `target` (2D 본 스키닝 타임라인) |
| **ZBrush ZRemesher** | 고폴리곤 조각의 자동 쿼드(Quad) 리토폴로지 | Instant Meshes(Jakob et al., SIGGRAPH Asia 2015, Field-Aligned Quad Remeshing), QuadriFlow(Huang et al. 2018), MikkTSpace 접선 표준 | `meshoptimizer` + `three-mesh-bvh` + `manifold-3d` + `xatlasjs` 기반 웹 메시 정리·UV 패킹 운영; 방향장(RoSy/PoSy) 기반 자동 쿼드 리메셔는 Rust WASM 확장 후보 | `current` (메시 최적화·UV·불리언) · `target` (WASM 쿼드 리메셔) |
| **Adobe Substance 3D** | 비파괴 노드 기반 절차적 PBR 텍스처 합성 | Disney Principled BRDF(Burley 2012), Khronos glTF 2.0 PBR · MaterialX 오픈 규격, Perlin/Simplex/Worley 절차적 노이즈 + Sobel 법선 추출 | WebGPU/GLSL 절차적 노이즈·스크린톤·KTX2 텍스처 파이프라인 및 2D→3D 라이팅 매처 운영; 범용 노드 DAG 재질 그래프 편집기는 후속 확장 | `current` (셰이더·KTX2·라이팅) · `target` (MaterialX DAG 편집기) |
| **Apryse(PDFTron) PDF SDK** | 상업 인쇄용 CMYK PDF/X 생성, ICC 프로파일, 폰트 임베딩 | ISO 32000 PDF 표준, ICC v4 컬러 프로파일 명세, OpenType/HarfBuzz 규격 | `canvaskit-wasm` + `pdf-lib` + `pdfjs-dist` 기반 자체 CMYK 색변환·ICC 프로파일·PDF 벡터 적합성 라이터([`studio-canvaskit-cmyk-core.ts`](../../apps/web/src/domains/creator/render/studio-canvaskit-cmyk-core.ts), [`studio-canvaskit-pdf-vector.ts`](../../apps/web/src/domains/creator/render/studio-canvaskit-pdf-vector.ts)) | `current` |
| **IMG.LY CE.SDK** | 템플릿 기반 웹 디자인 에디터, 자동 리사이즈, 브랜드 키트 | W3C CSS Flexbox 제약 레이아웃 수학, SVG 2.0 / ISO 29500 OOXML 표준 | 외부 SDK 0바이트로 자체 매직 리사이즈 14종, Auto-Layout 제약 솔버, 마스터-인스턴스, 브랜드 키트, 제로 의존성 `.pptx` OOXML 엔진 구현 | `current` |
| **Wacom Ink SDK (WILL)** | 고속 필압·기울기 보정, 왼손 리모컨, 잉크 스트로크 직렬화 | W3C Pointer Events Level 3(`getCoalescedEvents`/`getPredictedEvents`), USB HID 표준(WebHID), W3C InkML 개념 모델 | Chrome WebHID 3대 왼손 다이얼 바이너리 파서([`studio-webhid-left-hand-device.ts`](../../apps/web/src/domains/creator/drawing/studio-webhid-left-hand-device.ts)) + 10초 3차 베지어 필압 보정기([`stylus-pressure-calibrator.ts`](../../apps/web/src/domains/creator/lighting-cutline-calibration/stylus-pressure-calibrator.ts)) + OPFS 바이너리 스풀 | `current` |

### 10.5 루트 설정 파일 · 스크립트 · ENV 그룹핑 맵 (`current`)

대규모 모노레포(7개 앱 · 14개 패키지 · `package.json` **336개 스크립트** · `scripts/` **1,641개 파일**)를 신규 개발자나 발표 청중이 한눈에 파악할 수 있도록, 기존 CI·계약 테스트 호환성을 1건도 깨지 않고 **카탈로그 CLI + 그룹핑 지도**로 정리했다(상세 정본: [`docs/engineering/repo-scripts-and-configs-guide.md`](../engineering/repo-scripts-and-configs-guide.md)).

```bash
# 실행 위치: 저장소 루트 (읽기 전용, 부작용 없음)
pnpm run scripts:help                     # 핵심 10줄 퀵스타트(배포 1줄 명령 포함) + 10대 한글 그룹 요약
pnpm run scripts:help -- --group deploy   # 3. 배포·클라우드(1줄 명령) 50개 전체 조회
pnpm run scripts:help -- --search webgpu  # 스크립트명·명령·한글 설명 통합 검색
pnpm run scripts:help -- --json           # 자동화·도구 연동용 구조화 JSON 출력
```

| 분류 영역 | 핵심 파일 / 규모 (2026-11-23 실측) | 그룹 요약 및 운영 원칙 |
| --- | --- | --- |
| **`package.json` 336개 스크립트** | [`package.json`](../../package.json) · [`scripts/repo-scripts-catalog.mjs`](../../scripts/repo-scripts-catalog.mjs) | **10대 한글 그룹**(`1. 개발·실행` 18 · `2. 빌드·번들·프리캐시` 24 · `3. 배포·클라우드` 50 · `4. 타입·린트·아키텍처` 34 · `5. 핵심 테스트` 24 · `6. 스튜디오·브러시·3D` 119 · `7. 문서·i18n·카탈로그` 15 · `8. 보안·라이선스·감사` 24 · `9. DB·API·로컬스택` 16 · `10. 하네스·기타` 12). 기존 스크립트 이름 삭제·개명 금지 |
| **TypeScript (`tsconfig*.json`)** | 루트 8종 + `apps/*`·`packages/*` | 루트 `tsconfig.json`(기본) · `tsconfig.packages.json`(Project References) · 5종 도메인 집중 프로파일(`toonstudio-core`/`ui`/`bg3d-runtime`/`learning`/`market-scope`) · `tsconfig.type-coverage.json`(95% 게이트) |
| **Vite · CSS · 워크스페이스** | `apps/web/vite.config.ts` 외 앱별 3종 · `vite.feedback-review.config.ts` · `postcss.config.mjs` · `turbo.json` | 루트 `vite.config.ts` 금지(앱 소유 강제), 수동 청크 분할(`apps/web/config/vite-manual-chunks.ts`), Tailwind v4 PostCSS |
| **Vitest · Playwright** | 루트 Vitest 6종 · `playwright.config.ts` + `config/playwright/` 29종 | 단위(`vitest.config.ts`) vs 직렬 성능 예산(`vitest.perf.config.ts`) 분리로 타이밍 간섭 차단, 특화 E2E 29종은 `config/playwright/` 집중 관리 |
| **ESLint · 품질 · 훅** | `eslint.config.mjs` · `eslint.legacy-exceptions.json` · `knip.json` · `lighthouserc.json` · `.secretlintrc.json` · `commitlint.config.cjs` | Flat ESLint 10 + React 19 Compiler + `@shadcn/lint` OKLCH 검사, Knip 데드코드·순환 참조, Husky pre-commit/commit-msg/pre-push 자동 게이트 |
| **ENV 환경변수 지도** | Git 추적: `.env.example`, `.env.production`, `config/env/*.env.example` (5종) / 비추적 로컬: `.env.infrastructure.local` 등 | **실제 비밀값 문서·Git 절대 미기재(`AGENTS.md` §9)**. `.env.production`은 공개 `VITE_*` 플래그만 유지, 배포 비밀은 `.env.infrastructure.local`(`0600`)에서 `pnpm run deploy:auth:sync`로만 GitHub Environment에 단계별 주입 |
| **`scripts/` 디렉터리** | 전체 **1,641개** = 최상위 **1,033개** + 하위 19폴더 **608개** (`git ls-files scripts/`) | 최상위: `verify-*`(353) · `studio-*`(161) · `audit/check/validate-*`(61) · `ci/run-*`(53) · `generate-*`(50) · `deploy/cloudflare/local-*`(34) · 기타(321) / 하위: `lib/`(315) · `blender/`(105) · `ux-audit/`(33) · `experiments/`(29) · `local-fullstack/`(28) |

---

## 11. Rust + WebAssembly 64-bit (`memory64`) 코어 엔진 & Vello GPU 아키텍처

웹툰 세로 스크롤 원고(폭 800~2,400px × 높이 20,000~60,000px, 수십 장의 래스터·마스크·조정 레이어)와 대형 PSD·3D 에셋을 다룰 때 기존 32비트 WebAssembly(`wasm32`)는 **4 GiB 선형 주소 공간 상한**과 JS 힙 직렬화 복사 비용이라는 벽에 부딪힌다. ToonStudio는 **Linebender Vello GPU 렌더러(`crates/studio-engine-vello`)**, **Wasm 3.0 `memory64` 선형 메모리 런타임(`StudioWasmLinearMemoryRuntime`)**, **무의존 순수 Rust 드로잉 코어(`crates/studio-wasm64-drawing-core`, Wave 16 통합 트랙)**를 결합해 브라우저 안에서 네이티브 앱급 처리량과 결정론적 메모리 안전성을 동시에 확보한다.

### 11.1 Vello GPU · Sparse-Strip 하이브리드 & `memory64` 이중 엔진 구조

```mermaid
flowchart TD
  JS["TypeScript Studio 런타임<br/>StudioWasmLinearMemoryRuntime (current)<br/>i64 주소 16 GiB 가상 상한 · 1 GiB 물리 워킹셋 예산"]

  subgraph VelloCrate["crates/studio-engine-vello (current)"]
    VCpu["vello_cpu 0.3.0<br/>결정론 CPU 기준 렌더러 · SceneIR JSON -> RGBA8"]
    VGpu["vello 0.12 + vello_hybrid 0.2<br/>wgpu 30.0.1 toon-fabric<br/>Device::from_webgpu_handle 제로카피 채택"]
    VText["parley 0.13 + harfrust 0.16 + skrifa 0.44<br/>세로쓰기 GSUB vert/vrt2 · Kurbo 3차 베지어 피팅"]
  end

  subgraph Core64["crates/studio-wasm64-drawing-core (migration · Wave 16)"]
    BrushK["brush_kernel.rs<br/>KM 광학 혼색 · 2층 종이 높이장 · 임파스토 Sobel"]
    FilterK["filter_warp_kernel.rs<br/>경계차단 가우시안 · 언샤프 · 다중핀 ARAP/MLS"]
    TileK["vector_psd_tile_kernel.rs<br/>RDP+3차 베지어 벡터화 · 8BPS PSD 스트리밍 · 64비트 타일 스와퍼"]
  end

  OPFS["OPFS SQLite + 256×256 타일 백킹 스토어<br/>64 MiB 슬라이딩 윈도우 스왑 · GC 할당 최소화"]

  JS -->|"SceneIR / PathIR / Font"| VelloCrate
  JS -->|"memory64 i64 오프셋 (미지원 시 Wasm32 명시 폴백)"| Core64
  Core64 <-->|"256×256 가상 타일 스왑-인/아웃"| OPFS
  VGpu -->|"단일 WebGPU 디바이스 공유"| GPU["브라우저 WebGPU Compute / Texture"]
```

### 11.2 핵심 모듈별 기술 원리 & 상태 구분 (`current` · `migration` · `target`)

| 구성 요소 | 상태 | 핵심 구현 원리 및 아키텍처 제약 | 저장소 근거 |
| --- | --- | --- | --- |
| **Vello CPU/GPU 하이브리드 크레이트** | `current` | `vello_cpu 0.3.0` 기준 렌더러(`render_scene_json`), `fit_polyline_json`(Kurbo 3차 베지어 피팅), `shape_text_json`(`parley` + `harfrust` 세로쓰기 GSUB `vert`/`vrt2`). `pkg-gpu` 빌드(`--features hybrid,lottie,svg`)에서는 `crates/vendor/wgpu-toon`(TOON-PATCH 0001)의 `Device::from_webgpu_handle`로 브라우저 WebGPU 디바이스를 직접 채택해 텍스처 복사를 차단하고, `velato`(Lottie)·`vello_svg`(SVG)를 같은 GPU 씬으로 내린다. | [`crates/studio-engine-vello/Cargo.toml`](../../crates/studio-engine-vello/Cargo.toml), [`lib.rs`](../../crates/studio-engine-vello/src/lib.rs), [`gpu_web.rs`](../../crates/studio-engine-vello/src/gpu_web.rs) |
| **Wasm 3.0 `memory64` 선형 메모리 런타임** | `current` | `StudioWasmLinearMemoryRuntime`과 `StudioWasm64MemoryManager`는 세 가지 사실을 엄격히 분리한다: ① `0x05` (`maximum | memory64`) 플래그 모듈 검증, ② 실제 `WebAssembly.Memory({ address: "i64", initial, maximum })` 1페이지(`64 KiB`) `bigint` 증설 확인, ③ 웹 표준 가상 주소 상한(`16 GiB`)과 실제 물리 워킹셋 예산(기본 `1 GiB`, 단일 뷰 상한 `256 MiB`, 기본 슬라이딩 윈도우 `64 MiB`) 분리. `growToFit()`마다 `viewGeneration` 토큰을 올려 detached `ArrayBuffer` 참조 버그를 막는다. Chrome 133+ · Firefox 134+ · Node 24+에서 동작하며, 미지원 환경(Safari 등)은 명시적 `memory32-requested`로 분리된다. | [`studio-wasm64-memory-governor.ts`](../../apps/web/src/domains/creator/studio-wasm64-memory-governor.ts) |
| **순수 Rust 무의존 드로잉 코어 (`#![forbid(unsafe_code)]`)** | `migration` (Wave 16 Track 1) | 외부 crates.io 의존성 **0개**(`MIT OR Apache-2.0`, 오프라인 재현 빌드 보장)로 `brush_kernel.rs`·`filter_warp_kernel.rs`·`vector_psd_tile_kernel.rs`를 구현한다. `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `wasm32-unknown-unknown --release`까지 검증한다. | `crates/studio-wasm64-drawing-core/` (Wave 16 병렬 트랙) |
| **4 GiB+ 가상 주소 타일 스와퍼 & 대용량 PSD 스트리밍** | `migration` (Wave 16 Track 1) | 64비트 `u64` 글로벌 타일 주소 공간(`VirtualTileSwapper64` / `Wasm64VirtualTileSwapper`)으로 상주 예산 초과 타일을 OPFS로 자동 스왑아웃한다. 대형 PSD 파일은 전체 버퍼를 JS 힙에 복제하지 않고 `8BPS` 바이너리 시그니처·폭·높이·채널·심도·컬러모드·레이어 섹션 오프셋을 스트리밍으로 먼저 파싱한다(`parse_psd_header_streaming`). | `crates/studio-wasm64-drawing-core/`, `apps/web/src/domains/creator/wasm64/drawing-runtime/` |
| **실시간 선화 벡터라이징 · 부울 연산 · 비동기 히스토리** | `current` (Kurbo·`manifold-3d`·`polygon-clipping`) / `migration` (Wasm64 코어·비동기 델타 직렬화) | 고속 프리핸드 폴리라인을 Ramer-Douglas-Peucker 단순화 + 3차 베지어 곡선으로 실시간 벡터화하고(`fit_polyline_json`, `vectorize_stroke_to_cubic_beziers`), 2D/3D 부울 연산은 `polygon-clipping`·`manifold-3d`로 처리한다. Undo/Redo 히스토리는 타일 단위 바이너리 델타(`AsyncDeltaHistorySerializer`)로 비동기 직렬화해 메인 스레드 멈춤을 방지한다. | [`crates/studio-engine-vello/src/lib.rs`](../../crates/studio-engine-vello/src/lib.rs), `apps/web/src/domains/creator/wasm64/drawing-runtime/` |
| **네이티브 `wasm64-unknown-unknown` 풀 릴리스 빌드** | `target` | Rust 안정 채널(`stable`)에서 `wasm64-unknown-unknown` 표준 라이브러리 배포와 Safari `memory64` 정식 지원이 완료되면, 현재 TS `memory64` 인코더 + `wasm32` Rust 아티팩트 이중 구조를 단일 `wasm64` Rust 릴리스 아티팩트로 통합한다. | 로드맵 (`target`) |

---

## 12. 12대 매체별 물리 브러시 질감 전략 & 광학 혼색·2.5D 임파스토·이종 매체 상호작용

디지털 브러시가 "플라스틱 도장처럼 보인다"는 불만은 해상도 부족 때문이 아니다. 종이 결이 붓을 따라 같이 끌려가거나(화면 고정 실패), 원형 스탬프가 격자 패턴으로 겹치거나, 파랑과 노랑이 탁한 회색으로 섞이거나, 크레파스 위에 수채를 칠해도 아무 반응이 없을 때 이질감이 생긴다. ToonStudio는 **12대 화구 매체별 물리 모델**, **월드 좌표 2층 종이 높이장**, **듀얼 브러시 3중 곱셈**, **7밴드 쿠벨카-문크 광학 혼색**, **2.5D 임파스토 & 이종 매체 상호작용**으로 이 문제를 정면으로 풀었다.

### 12.1 12대 매체별 물리 질감 전략 매트릭스 (`current` 기반 · `migration` Wave 15B/16 물리 확장)

| # | 매체 카테고리 | 핵심 물리 질감 전략 | 종이 결 모드 | 광학 혼색 · 높이 · 상호작용 특성 |
| --- | --- | --- | --- | --- |
| 1 | **`pencil` (연필 · 색연필)** | 28° 사선 마모 흑연 심 + 종이 봉우리(peak) 우선 포착 + 기울기 음영(`tiltDeg > 28°`) | `fixed-world` (고정 결) | 저필압 흰 종이 골짜기 보존, 떡지우개 봉우리 리프트·찰필 문지름 반응 |
| 2 | **`crayon` (크레파스 · 오일파스텔)** | 불규칙 다중 로브 왁스 덩어리 + 고대비 피크-캐치(진짜 0 골짜기) + 외곽 왁스 크럼 | `fixed-world` (고정 결) | `Float32Array` 왁스 발수 마스크 생성 → 위에서 수채 덧칠 시 **왁스 레지스트** 발현 |
| 3 | **`charcoal` (목탄 · 콘테)** | 압축 목탄 사각 단면 + 모서리 파절 결 + 굵은 황목 종이 골짜기 포착 | `rolling-tip` (붓 굴림) | 높은 스머지/번짐 반응성, 기울기 타원 확대(실측 `2.33×`) |
| 4 | **`pastel` (소프트 파스텔)** | 다공성 분필 입자 클러스터 + 벨벳 건식 확산 + 붓 굴림 결 | `rolling-tip` (붓 굴림) | 부드러운 건식 층 혼색, 저/중/고 필압 톤 분리 |
| 5 | **`gpen-ink` (G펜 · 마루펜 · 만화 잉크)** | 탄성 분할 펜촉(slit nib) + 속도 연동 테이퍼 + 고대비 선명 에지 | `fixed-world` (0% 번짐) | 저필압 극세선, 고필압 선명한 잉크 팽창, 고속 잉크 탄성 테일 |
| 6 | **`watercolor` (수채화 · 수묵)** | 모세관 종이 골짜기 스며들기(diffusion) + 마르는 경계 안료 농축(**웨트 엣지 백런 링**) | `fixed-world` (골짜기 유입) | 7밴드 Kubelka-Munk 감산 혼색(청+황 → 자연 초록), 왁스 위 발수 |
| 7 | **`oil-impasto` (유화 · 임파스토)** | 48개 개별 돈모(bristle) 다발 + 붓자국 고랑 높이 버퍼 축적 | `rolling-tip` (붓모 방향) | 2.5D 높이맵 3×3 Sobel 법선 실시간 광원(스페큘러 하이라이트 + 골 그림자) |
| 8 | **`acrylic-gouache` (아크릴 · 과슈)** | 높은 불투명 피복력 + 중간 임파스토 질감 + 빠른 건조 경계 | `rolling-tip` | 밑색 은폐력 우선, 붓모 관성 유지 및 후반부 안료 고갈 갈필 |
| 9 | **`marker` (알코올 마커 · 코픽)** | 사선 치즐 펠트 닙 + 미세 섬유 끝단 + 승산(Multiply) 겹칠 농도 누적 | `fixed-world` (매끈한 브리스톨) | 균일 플랫 워시, 겹칠 횟수에 비례한 자연스러운 음영 단계 |
| 10 | **`airbrush` (에어브러시 · 스프레이)** | 부드러운 가우시안 감쇠 + 미세 분무 노이즈 + 디더링(0% 밴딩) | 무결(확산 분무) | 낮은 에지 선명도, 그라데이션·역광 글로우 연출 |
| 11 | **`blending-stump` (찰필 · 스머지)** | 주변 안료 픽업 + 진행 방향 종이 골짜기 속으로 부드럽게 문지름 | `fixed-world` | 연필·목탄·파스텔 입자를 흰 종이 골짜기로 밀어 넣어 부드러운 그라데이션 형성 |
| 12 | **`kneaded-eraser` (떡지우개 · 지우개)** | 필압에 비례해 **종이 봉우리(높은 곳)의 흑연부터** 부드럽게 들어 올림 | `fixed-world` | 한 번에 하얗게 밀지 않고 종이 결 하이라이트와 반사광을 자연스럽게 복원 |

### 12.2 6대 핵심 물리 메커니즘 & 정량 오라클 실측 (`current` + `migration`)

1. **월드 좌표 2층 심리스 종이 높이장 (`migration`, `brush/paper-wet-physics/world-paper-heightfield.ts`)**: 저주파 매크로 종이 골짜기(주기 도메인 워핑 fBm)와 고주파 마이크로 방향성 섬유 결을 2층으로 합성해 `256×256` 심리스 타일 LUT에 사전 캐싱한다. `kent`, `cold-press`, `rough-cotton`, `sketchbook-tooth`, `linen-canvas` 5종 용지를 매 댑 `O(1)`으로 조회한다.
2. **듀얼 브러시 3중 곱셈 공식 (`migration`)**:
   $$\text{Coverage}(x, y) = \text{PrimaryTip}(u, v) \times \text{WorldPaperTooth}(x, y) \times \text{SecondaryTextureMask}(\tilde{u}, \tilde{v})$$
   건식 고정 결(`fixed-world`)은 캔버스 월드 좌표를 잠가 연필·크레파스가 종이 위를 긁는 감각을 살리고, 붓 굴림 결(`rolling-tip`)은 스트로크 진행 거리와 회전각을 따라 2차 텍스처를 굴려 파스텔·목탄·거친 붓의 입체감을 만든다.
3. **7밴드 쿠벨카-문크(Kubelka-Munk) 광학 혼색 (`current`)**: [`studio-webgpu-km7-spectral-core.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts)와 [`studio-webgpu-km7-compute-wgsl.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-km7-compute-wgsl.ts)가 비상업 `mixbox`를 0바이트 배제한 1차 원리 7파장(`[420..670]nm`) 흡수·산란 비($K/S = (1-R)^2 / 2R$)로 감산 혼색을 계산해 파랑+노랑에서 탁한 회색 대신 맑은 초록을 재현한다.
4. **이종 매체 상호작용 & 2.5D 임파스토 광원 (`current` WGSL · `migration` 물리 커널)**: 크레파스 왁스 마스크 위에 수채를 덧칠하면 `wax-resist`가 물감을 밀어내고 빈 종이 골짜기에만 안료를 남긴다. 유화/아크릴은 높이 버퍼(`Float32Array`)에 붓모 고랑을 쌓고 3×3 Sobel 법선으로 방향광 하이라이트와 그림자를 1패스로 셰이딩한다([`wgsl-compute-shaders.ts`](../../apps/web/src/domains/creator/webgpu-zero-copy-studio/wgsl-compute-shaders.ts)).
5. **안료 고갈 갈필 게이지 & 붓모 관성 (`migration`, Wave 16 Track 2 `brush-master-audit`)**: 획 길이(px)·필압·종이 거칠기에 따라 붓끝 물감·수분 잔량이 단조 감소해 후반부가 갈필(dry-brush bristle split)로 갈라지며, 급회전 시 붓모 각도가 물리 관성(`stepBristleDirectionInertia`)으로 매끄럽게 따라 돈다.
6. **전 카탈로그 시각 중복 제거 & 이름↔질감 1:1 정합성 감사 (`current` 60종 감사 · `migration` 전 카탈로그 감사)**: 64×32 표준 스트로크 지문을 렌더링해 브러시 이름/카테고리에서 기대되는 물리 벡터(예: 연필 `toothContrast >= 0.25`, G펜 `edgeSharpness >= 0.70`, 수채 `wetBleed >= 0.35`)와 실제 출력을 자동 대조하고, `pairwiseRmse < 0.025` 중복 쌍과 불일치 항목에 `recommendedPhysicsPatch`를 산출한다.

> **Wave 15B 정량 오라클 실측 (`2026-11-23`, 병렬 트랙 `f7be74c5` 보고 기준 — 5종 용지 × 2결 모드 10/10 PASS)**:
> - 종이 이빨 대비(`paperToothContrastIndex`): `0.2329` (`cold-press`, 기준 `>= 0.080`)
> - 격자 주기성 억제(`gridPeriodicityScore`): `0.1329` (기준 `< 0.350`, 대조군 격자 스탬프 `1.0000`)
> - 저/중/고 필압 톤 분리(`pressureToneSeparation`): `0.1586` (기준 `>= 0.080`)
> - 웨트 엣지 백런 링 비율(`wetEdgeRingRatio`): `1.1162×` (기준 `> 1.050×`)
> - 왁스 레지스트 발수율(`waxResistRejectionRatio`): `0.8798` (`88.0%`, 기준 `> 0.650`)
> - 12종 혼합 브러시 `1024×1024` 더티 타일 합성 `p95`: `1.432 ms` (기준 `<= 4.00 ms`)

---

## 13. O(1) 256×256 타일 베이킹 · O(Δ) 라이브=커밋 패리티 · 실시간 Foley 필기음 & 필기감 VFX

고품질 브러시를 구현하고도 200획만 넘어가면 캔버스가 버벅이거나, 그릴 때(Live)와 손을 뗀 뒤(Committed)의 선 굵기·질감이 달라지면 프로 작가는 즉시 도구를 떠난다. ToonStudio는 **렌더링 복잡도 O(1)/O(Δ) 구조화**와 **청각(Foley)·시각(VFX)·촉각(필압/Coalesced) 실시간 필기감**을 한 세트로 묶어 해결했다.

### 13.1 로그 밉맵 캐시 · 블루노이즈 격자 제거 · O(1) 베이킹 · O(Δ) 패리티

```mermaid
flowchart LR
  Pen["스타일러스 120~240Hz<br/>getCoalescedEvents + 3단 필압 커브<br/>(soft 0.68 · standard 1.0 · firm 1.48)"]
  Delta["O(Δ) 증분 델타 라이브 버퍼<br/>직전 커밋 이후 신규 구간(Δpoints)만 스탬핑<br/>로그 밉맵 캐시 [8,16,32,64] + R2 블루노이즈"]
  Baker["O(1) 256×256 타일 비트맵 베이커<br/>64 MiB LRU 상한 · Undo 시 영향 타일만 무효화<br/>pointerup 재래스터화 0회 -> 오차 0.0000"]
  Sensory["실시간 필기감 레이어 (비출력 0% 혼입)<br/>Web Audio Foley '슥삭슥삭' (current)<br/>Zero-Alloc 160입자 SoA 닙 VFX (migration)"]

  Pen --> Delta -->|"pointerup 직접 합성"| Baker
  Pen -.->|"36ms / 2.5px 스로틀 · 유휴 0% CPU"| Sensory
```

- **로그 밉맵 팁 캐시 & 스래싱 0건 (`migration`, Wave 15 `7bb61c7f` · Wave 15B `d0da8b09`)**: 필압이 미세하게 변할 때마다 매 댑마다 새 반지름 팁을 굽는 대신, 로그 밉맵 버킷(`[8, 16, 32, 64]px`)과 4-위상 회전 변주(`Phase 0..3`, LRU `512` 상한)로 양자화하고 연속 반지름은 정확 스케일 blit(`radius / bakedRadius`)한다. 4,000px 장시간 혼합 스트로크 실측에서 코어 스탬프 10종 캐시 적중률 **`99.5~99.8%`**, `createRadialGradient` **0회**, eviction **0건**, 최대 스트로크 시간 **`10.25 ms`**를 달성했다.
- **R2 플라스틱 상수 블루노이즈 격자 제거 (`migration`)**: 스탬프 간격과 종이 텍스처 주기가 정렬되어 나타나는 도장 격자(lattice/checkerboard)를 막기 위해 결정론적 2D R2 준난수 서브픽셀 지터를 적용하고, `sponge` 팁을 정방 셀에서 황금각 회전 보로노이 기공으로 교체했다.
- **O(1) 256×256 타일 베이킹 & O(Δ) 라이브=커밋 패리티 (`migration`, Wave 15C `brush-baked-cache`)**: 커밋된 획을 매 프레임 `O(N strokes)`로 다시 그리지 않고 `256×256` 타일 백킹 스토어(`LayerStrokeBitmapBaker`, 상한 `64 MiB`)에 1회만 베이킹한다. 라이브 드로잉 중에는 `IncrementalDeltaStrokeBuffer`가 직전 샘플 이후의 신규 구간(`Δpoints`)만 증분 스탬핑하고, `pointerup` 시 재래스터화 없이 라이브 버퍼를 베이커 타일에 그대로 합성해 **Live === Committed 픽셀 오차 `0.0000`**을 수학적으로 보장한다.

### 13.2 실시간 Web Audio Foley 필기음 · 3단 필압 커브 · Zero-Allocation SoA 닙 VFX

| 계층 | 상태 | 핵심 구현 및 성능·UX 계약 | 저장소 근거 |
| --- | --- | --- | --- |
| **라이브 스트로크 Foley 필기음 (`슥삭슥삭`)** | `current` (`main` HEAD `e4c9ed456`) | `/studio/canvas` 포인터 루프(`down`/`move`/`finish`/`publish`)에 직결. 브러시 ID·드로잉 모드를 6대 물리 마찰음(`graphite-pencil`, `gpen-ink`, `watercolor-sable`, `oil-impasto`, `airbrush`, `eraser-scrub`)과 종이 결(`manga-kent`, `cold-press-watercolor`, `rough-cotton`, `linen-canvas`, `smooth-bristol`)로 자동 매핑한다. 첫 포인터 제스처에서 `studio-procedural-foley-audio`를 동적 `import()`해 초기 번들 증가 **`+0.0 KiB`**을 유지하며, `36ms`·`2.5px` 스로틀로 끊김 없는 연속 마찰음을 합성한다. | [`studio-live-stroke-foley-bridge.ts`](../../apps/web/src/domains/creator/studio-cuttoon-editor/studio-live-stroke-foley-bridge.ts), [`StudioLiveFoleyFeelControls.tsx`](../../apps/web/src/domains/creator/studio-cuttoon-editor/StudioLiveFoleyFeelControls.tsx) |
| **원클릭 필기음 프리셋 & 3단 필압 커브 · Coalesced Pointer** | `current` (`main` HEAD `e4c9ed456`) | 빠른 인체공학 바에서 필기음 3단계(`quiet-atelier` 차분함 · `lively-asmr` ASMR · `silent-focus` 무음)와 필압 감도 커브 3프리셋(`soft γ=0.68` · `standard γ=1.0` · `firm γ=1.48`)을 원클릭 전환한다(`localStorage` 미사용). `extractCoalescedPointerSamples()`로 120~240Hz 고속 곡선 중간 샘플을 손실 없이 추출한다. | [`studio-live-stroke-foley-bridge.ts`](../../apps/web/src/domains/creator/studio-cuttoon-editor/studio-live-stroke-foley-bridge.ts) |
| **Zero-Allocation SoA 닙 필기감 VFX 오버레이** | `migration` (Wave 15C `dd109f14`) | `Float32Array`/`Uint8Array` 고정 풀 Struct-of-Arrays(최대 **160입자**, 핫 패스 GC 할당 **0 bytes**)로 6종 매체 필기감 입자(`dust-fleck` 흑연·목탄 가루, `wax-crumb` 왁스 조각, `capillary-soak-ring` 수채 스며듦 링, `impasto-ridge-glint` 붓모 능선 광택, `ink-snap-trail` 고속 잉크 테일, `eraser-shaving` 지우개 가루)와 동적 기울기 닙 커서를 그린다. 활성 입자가 0개면 `requestAnimationFrame`을 즉시 정지(**Idle 0% CPU**)하며, `prefers-reduced-motion` 시 자동 `off`, PNG/PSD 내보내기 **0% 비출력**을 강제한다. | `apps/web/src/domains/creator/brush/nib-particle-vfx/` (Wave 15C 병렬 트랙) |

---

## 14. WebGPU 제로 카피 필터·ARAP 변형·다중 사용자 CRDT 동시 스케치 & 장시간 소크 검증 체계

브러시 한 획만 빨라서는 프로 웹툰 작업실을 지탱할 수 없다. 실제 마감 현장에서는 다중 레이어 블렌드, 10종 이상 복합 필터 그래프, 수백 개 오브젝트 자유변환, 다중 핀 ARAP/MLS 퍼펫 변형·모핑, 여러 어시스턴트의 동시 스케치 협업이 30분 이상 쉬지 않고 뒤섞인다. ToonStudio는 **4종 WGSL `@compute @workgroup_size(16, 16)` 셰이더**, **Wasm64 ↔ WebGPU 제로 카피 링 버퍼 브리지**, **5축 전수 스트레스·소크 테스트 하네스**를 [`apps/web/src/domains/creator/webgpu-zero-copy-studio/`](../../apps/web/src/domains/creator/webgpu-zero-copy-studio/webgpu-vello-zerocopy-pipeline.ts)에 구현해 모든 드로잉 서브시스템을 하나의 60fps(`<= 16.7 ms`) 게이트로 묶었다(`current`).

### 14.1 4종 WGSL 컴퓨트 셰이더 & 바이트 동등 CPU 폴백 (`current`)

모든 셰이더는 `@compute @workgroup_size(16, 16)`과 16바이트 정렬 유니폼 계약을 따르며, 단위 테스트 단계에서 실제 **WESL WGSL 파서·링커(`wesl`)**로 구문·바인딩 링크를 검증한다([`wgsl-compute-shaders.ts`](../../apps/web/src/domains/creator/webgpu-zero-copy-studio/wgsl-compute-shaders.ts), [`cpu-compute-fallbacks.ts`](../../apps/web/src/domains/creator/webgpu-zero-copy-studio/cpu-compute-fallbacks.ts)).

| WGSL 셰이더 상수 | 워크그룹 / 바인딩 / 유니폼 | 1패스 GPU 연산 범위 | 바이트 동등 CPU 폴백 |
| --- | --- | --- | --- |
| **`WGSL_MULTI_LAYER_BLEND_SHADER`** | `16×16` · 5 bindings · `16 B` | Normal · Multiply · Screen · Overlay · Add 5종 블렌드 + 픽셀별 알파 마스크 1패스 합성(W3C Compositing Level 1 정확식) | `compositeMultiLayerCpu()` |
| **`WGSL_SEPARABLE_FILTER_GRAPH_SHADER`** | `16×16` · 5 bindings · `48 B` | 1D 분리형 가우시안 커널(수평/수직 또는 단일패스 퓨전) + 임계값 언샤프 마스크 + HSL 색조·채도·명도 그레이딩 1패스 퓨전 | `applySeparableFilterGraphCpu()` |
| **`WGSL_ARAP_MESH_WARP_SHADER`** | `16×16` · 4 bindings · `16 B` | Bowyer-Watson 델라우니 삼각 분할 + 다중 핀 ARAP/MLS 강체 변형·모핑(`morphT ∈ [0, 1]`) 무게중심 역매핑 + 쌍선형 샘플링 | `computeDelaunayTriangulation()`, `solveArapMlsMeshDeformation()`, `warpImageArapMeshCpu()` |
| **`WGSL_IMPASTO_RELIEF_COMPOSITE_SHADER`** | `16×16` · 4 bindings · `48 B` | 2.5D 임파스토 높이장(`Float32Array`) 3×3 Sobel 법선 추출 + Blinn-Phong 지향성 스페큘러·골 그림자 1패스 셰이딩 | `applyImpastoReliefCpu()` |

### 14.2 Wasm64 ↔ WebGPU 제로 카피 링 버퍼 브리지 (`current`)

[`ZeroCopyGpuRingBridge`](../../apps/web/src/domains/creator/webgpu-zero-copy-studio/webgpu-vello-zerocopy-pipeline.ts)는 3-슬롯 링 버퍼(`SharedArrayBuffer`, `ArrayBuffer`, 또는 실제 Wasm64 `WebAssembly.Memory({ address: "i64" }).buffer` 직접 마운트) 위에서 **256바이트 정렬 슬라이스 오프셋 뷰만 발급**한다.

- **버퍼 복사 0회 (`copyCount === 0`)**: `acquireZeroCopySlice()`가 반환하는 `Uint8Array`/`Float32Array`는 원본 `backingBuffer`와 동일한 메모리를 직접 가리키며, GPU 업로드 시 `queue.writeBuffer(targetBuffer, dstOffset, slice.buffer, slice.byteOffset, slice.byteLength)`로 중간 배열 복사 없이 바로 전송한다.
- **GPU 메모리 상한 거버너**: `registerGpuResource()`가 `gpuMemoryBudgetBytes`(기본 `128 MiB`)를 초과하려는 순간 가장 오래된 LRU GPU 자원의 `destroy()`를 호출해 VRAM 누수를 원천 차단한다.
- **WebGPU 미지원 자동 CPU 폴백**: 어댑터나 `GPUDevice`가 없는 환경에서는 `resolveExecutionMode()`가 `"cpu-fallback"`으로 전환하되 동일한 제로 카피 링 슬라이스 위에서 바이트 동등 CPU 커널을 실행해 GC 스파이크를 억제한다.

### 14.3 전 드로잉 기능 5축 스트레스 · 30분(3,600틱) 소크 벤치마크 실측 (`2026-11-23`, `current`)

[`drawing-tools-perf-soak-harness.ts`](../../apps/web/src/domains/creator/webgpu-zero-copy-studio/drawing-tools-perf-soak-harness.ts)와 [`webgpu-zero-copy-studio.test.ts`](../../apps/web/src/domains/creator/webgpu-zero-copy-studio/webgpu-zero-copy-studio.test.ts)를 Node `v24.22.1` 환경에서 실제 실행한 측정 결과다(프레임 예산 기준: **60fps = `16.7 ms`**).

| 검증 축 | 테스트 워크로드 (실측 조건) | 실측 `p50` | 실측 `p95` | 실측 `max` | 핵심 무결성 · 메모리 지표 | 판정 |
| --- | --- | --- | --- | --- | --- | --- |
| **① 12종 혼합 브러시** | 12매체 × 28댑(총 336댑, `128×128` 타일 + 높이장) | `0.2376 ms` | **`0.5289 ms`** | `1.0496 ms` | 12/12 매체 픽셀·높이 변이 확인 | **PASS** |
| **② 10종 복합 필터 그래프** | 블러·언샤프·HSL·노이즈·하프톤·임파스토·다중블렌드·비네트·소벨·블룸 연속 실행(`48×48`) | `0.9233 ms` | **`2.5888 ms`** | `3.3022 ms` | 10/10 고유 픽셀 체크섬 변별 | **PASS** |
| **③ 500 오브젝트 + ARAP 모핑** | 500개 SoA 자유변환·AABB 컬링 + 5핀 델라우니(16삼각형) ARAP 모핑 5단계(`0.0→1.0`) | `0.5685 ms` | **`0.5759 ms`** | `1.9604 ms` | 500/500 가시 계산, 유한 정점 무결성 `true` | **PASS** |
| **④ 8인 동시 스케치 CRDT 버스트** | 8명 × 40획(320 op) × 8라운드 무작위 셔플 + 10% 중복 패킷 혼입 병합 | `0.1050 ms` | **`0.1501 ms`** | `0.4651 ms` | **충돌 0건**, 도착 순서 독립 100% 수렴 | **PASS** |
| **⑤ 30분 모사(3,600틱) 소크** | 3,600틱(혼합 브러시·주기 필터·500오브젝트·CRDT·LRU 타일·제로카피 슬라이스 3,601회) | `0.0063 ms` | **`0.0135 ms`** | `3.8381 ms` | 복사 **0회**, 관리 메모리 상한 `0.50 MiB / 64 MiB` (`+0.39%`), 후반/초반 비율 **`0.405×`**(성능 저하 없음), V8 힙 증감 `+2.82 MB` | **PASS** |

```bash
# 실행 위치: 저장소 루트 (읽기 전용 테스트, 부작용 없음)
pnpm exec vitest run apps/web/src/domains/creator/webgpu-zero-copy-studio/
```

- **현재 구현(`current`) vs 향후 목표(`target`) 경계**:
  - `current`: 4종 WGSL 셰이더(WESL 파서/링커 검증 완료), 바이트 동등 CPU 폴백, Wasm64/SharedArrayBuffer 제로 카피 링 버퍼 브리지, GPU 메모리 상한 거버너, 5축 통합 소크 하네스(11/11 Vitest PASS).
  - `target`: 실기기 Chromium/Apple Silicon/Windows GPU 어댑터 대상 CI WebGPU `GPUComputePipeline` 자동 프로파일링, WebGPU Timestamp Query 기반 프레임 동적 해상도 스케일링, `f16`·Subgroups 확장 커널 자동 선택.

---

## 15. 연관 정본 문서

- **저장소 스크립트·설정·ENV 그룹핑 정본 가이드**: [저장소 스크립트(336개) · 루트 설정 파일 · ENV 그룹핑 가이드](../engineering/repo-scripts-and-configs-guide.md)
- **경쟁 도구·멀티디바이스 심층 벤치마크**: [글로벌 경쟁사 및 멀티디바이스 드로잉 UX 벤치마크 보고서 (2026-11)](../benchmarks/toonstudio-global-competitor-device-benchmark-2026-11.md)
- **IR·홍보·제휴 차별화 브리프**: [ToonStudio IR · 홍보 · 제휴 차별화 브리프 (2026-11)](../ir/toonstudio-ir-promo-differentiation-brief-2026-11.md)
- **기술 IR 현황 정본 (2026-11-22)**: [ToonStudio IR · 제품 기술 현황 브리프](../ir/toonstudio-ir-brief-20261122.md)
- **운영 인프라 및 ₩0 하이브리드 아키텍처**: [ToonStudio 인프라 지도](../operations/infrastructure-map.md) · [`deploy/DEPLOY_MANIFEST.json`](../../deploy/DEPLOY_MANIFEST.json)
- **렌더러 권위 원장 & 번들 가드레일**: [Studio 렌더러/엔진 역할 원장](../engines/renderer-roles.md) · [코드 구조와 번들 경계 패턴](../engineering/code-structure-and-bundle-patterns.md)
- **상용화 라이선스 & Remotion 정책**: [1인 기업 상용화 라이선스 마스터 감사 리포트](../legal/solo-founder-commercial-license-audit-20261122.md) · [Remotion 유지 결정](../reports/remotion-retention-decision-2026-11-05.md)
