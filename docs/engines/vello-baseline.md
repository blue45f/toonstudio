# Vello Baseline Pin (V14 current / V12 history)

- 요구 근거: `docs/architecture/ToonStudio_Vello차세대엔진_공격적활용_CSP초월_인플레이스최종아키텍처_V12_2026-08-08.md`의 Vello 핀·vendor 요구
  — "정확한 commit, Cargo.lock, source URL, license를 `docs/engines/vello-baseline.md`에 기록한다."
- 핀의 단일 진실 원천: `crates/studio-engine-vello/Cargo.lock` (아래 버전 전부 이 파일에서 실측).
  직접 의존 선언은 `crates/studio-engine-vello/Cargo.toml`.
- 라이선스는 로컬 crates.io 레지스트리 캐시의 각 크레이트 `Cargo.toml` `license` 필드 실측값이며,
  `docs/architecture/ToonStudio_V12_차세대엔진_승격게이트_매트릭스.csv`(이하 V12 매트릭스)의 라이선스 열과 대조했다.


## 0. 현재 제품 핀과 경계 (2026-12-08, current)

현재 `Cargo.lock` 기준 제품 핀은 Vello Classic **0.12.0**, upstream
`vello_hybrid` **0.2.0**, `vello_cpu` **0.4.0**, `vello_svg` **0.11.0**,
Velato **0.12.0**, usvg **0.48.1**, wgpu **30.0.1**이다. `kurbo 0.13.1`,
`peniko 0.6.1`, Parley/Fontique **0.14.0**과 vendored `wgpu-toon` 단일-device 패치를 사용한다.
직접 의존 Skrifa는 **0.49.0**, HarfRust는 **0.16.2**이다. GPU 전이 의존성의
Skrifa **0.44.0**과 HarfRust **0.12.0**은 각 소비자의 타입 경계를 유지한다.
Glifo는 **0.5.0**, naga는 **30.0.2**가 잠긴다. `vello_common`은 CPU가 소비하는
**0.4.0**과 Hybrid의 **0.2.0**을 구분한다.

CPU 0.4.0 기준선 개정은 [ADR 0004](../adr/0004-2d-baseline-canvaskit-plus-vello-cpu.md),
전체 9개 corpus와 변경 golden 두 개의 실제 검토는
[2026-11-23 검증 기록](vello-cpu-upgrade-2026-11-23.md)에 남긴다.

2026-10-20 vello 0.11 포팅으로 §3.1의 "wgpu 30 도달 불가" 판정은 해소됐다.
`wgpu-toon`은 wgpu **30.0.1**로 리베이스되어 TOON-PATCH 0001에 adoption
절반만 남았고, 최신 릴리스가 구 메이저를 핀하는 세 크레이트(vello_hybrid→
wgpu 30, velato·vello_svg→vello 0.11)는 `crates/vendor/`에 핀 이동본을
둔다(§3.2). 이 문단의 포팅 연혁은 2026-10-20 기록이며, 현행 vello/naga 핀은
위 현재 목록과 `Cargo.lock`을 따른다. WGSL variant 코퍼스 검증용 dev 핀도
현재 naga 30.0 계열을 사용한다.

브라우저 산출물(CPU `pkg`·GPU `pkg-gpu`)은 저장소 루트에서 다음으로 재현한다.
Node 24, Rust 1.97.0의 `wasm32-unknown-unknown` target, `wasm-pack`을 먼저 준비한다.
Cargo.lock과 같은 버전의 CLI를 `cargo install --locked wasm-bindgen-cli --version 0.2.129`로
설치하고 `wasm-bindgen` 실행 파일을 PATH에 넣는다. CLI 자체 의존성도 배포된 lockfile로 설치해야 한다.
두 레인 모두
fixed SIMD를 명시 적용한다 — rustc의 wasm32 기본 타깃 기능에는 simd128이 없어
플래그가 없으면 수치 커널이 스칼라로만 컴파일된다(적용 전 바이너리 v128 명령
0개 실측). fixed SIMD128은 Baseline Widely Available이라 dual-build 없이 단일
바이너리로 배포한다(프론티어 기록 §5 SIMD fixed 재빌드 단위).

```bash
node scripts/build-vello-artifacts.mjs
node scripts/generate-third-party-notices.mjs --refresh-vello-notices
node scripts/build-vello-artifacts.mjs --check
pnpm run audit:licenses
```

빌드 명령은 빈 임시 Cargo target과 출력 디렉터리에서 CPU/GPU를 모두 실행한다.
내부 `wasm-pack build --target web --release --mode no-install`은 `--locked --no-default-features`를
Cargo에 전달하며 GPU에만 `--features hybrid,lottie,svg`를 추가한다.
빌드 전에 PATH의 실제 `wasm-bindgen` 버전을 잠긴 Cargo 버전과 대조하고 실행 파일 해시를 기록한다.
CLI가 없거나 버전이 다르면 실패하며, wasm-pack의 자동 다운로드나 잠기지 않은 `cargo install` 대체 경로는 사용하지 않는다.
CPU/GPU 각 빌드 뒤에도 같은 CLI 파일과 버전인지 확인한다.
두 빌드가 끝나고 빌드 전후 source와 dependency graph가 일치한 경우에만
`pkg`·`pkg-gpu`·각 `INTEGRITY.sha256`·`BUILD_PROVENANCE.json`을 갱신한다.
`NOTICE`와 라이선스 묶음은 그 다음 고지 갱신 명령이 담당한다.
`--refresh-vello-notices`는 Vello 고지만 갱신한 뒤 모든 배포 엔진의 기존 고지와
출처를 검증한다. 전체 엔진 고지를 다시 만들 때는 각 엔진의 원본 라이선스를
준비하고 기존 `--refresh-shipped-engine-notices` 명령을 사용한다.

`BUILD_PROVENANCE.json`은 Cargo manifest/lock, Rust `src`, 네 vendor 전체 소스,
저장소 Cargo 설정, 빌드 스크립트의 digest와 실제 Rust/Cargo/wasm-pack/wasm-bindgen 버전 및 CLI 해시를 기록한다.
CPU/GPU별 잠긴 패키지 목록, feature, 생성 JS/WASM/타입 파일 해시도 함께 묶는다.
고지 갱신은 이 영수증부터 검증하므로 이전 WASM에 새 Cargo 목록만 붙일 수 없다.
`build-vello-artifacts.mjs --check`는 Rust 설치 없이 Node 내장 모듈만으로 출처를 재검사한다.
고지 검증도 같은 출처 검사를 수행한다.
소스 변경 후 기존 바이너리·`INTEGRITY.sha256`만 유지해도 검사에 실패한다.

- Classic과 Hybrid는 서로 독립된 명시 선택 provider다. Hybrid 실패 뒤 Classic/CPU를 호출하지 않는다.
- Hybrid의 현재 제품 encoder는 bounded SceneIR path/fill/stroke/gradient/group/clip/blend만 받는다.
  paragraph text, mask, filter는 GPU 제출 전에 capability error로 닫는다.
- 두 GPU backend 모두 `StudioGpuFabric`가 소유한 동일 `GPUDevice`를 채택하며 결과는
  `GPUTexture`로 반환한다. 제품 hot path CPU readback은 없다.
- strict Vello SVG subset 밖의 안전한 filter/mask/text/Lottie는 사전 선택된 ThorVG 전문
  provider가 맡을 수 있지만, ThorVG 역시 문서 권위나 실패 후 대체 엔진이 아니다.
- `THIRD_PARTY_INVENTORY.json`은 CPU 88개, GPU 147개 외부 Rust crate와 exact license
  bundle을 고정하고 `scripts/generate-third-party-notices.mjs --check`가 이를 검증한다.

### 의존성 업데이트의 검증 경계

위 출처 검증과 Rust 컴파일은 작화 픽셀 검증을 대신하지 않는다. 기존 `pkg`를 읽은
Vitest 성공이나 Vello/Skia가 동일한 glyph PathIR을 그린 결과만으로는 Parley 업데이트
전후 줄바꿈·글리프 선택이 같다고 판정할 수 없다. 새 빌드의 가로/세로 텍스트, 실제 CJK
폰트, 금칙·문장 부호·종중횡조, 이전 원고 저장/재열기/내보내기를 별도로 비교한다.
`tests/benchmarks/harness/text-vertical-quality.ts`는 실제 폰트 경로를
`TOON_CJK_FONT`·`TOON_BROWSER_CJK_FONT`로 받고 HarfBuzz 방향별 셰이핑을 대조한다.
설치 폰트가 없는 환경의 구조 테스트 성공을 한글 시각 검증 완료로 기록하지 않는다.

실제 `/studio` 문서 표면은 `StudioCanvasViewportDomOverlays.tsx`의
`StudioSkiaDocumentSurface`가 담당한다. 남아 있는 `vello*` 변수명을 엔진 선택의 근거로
삼지 않는다. Vello의 선택형 SVG/텍스트·비교 렌더러 경계는 주 브러시 픽셀이나 원고·Undo
저장 권위를 바꾸지 않는다. 실패 처리는 `studio-engine-failure-policy.ts`의 명시 선택과
마지막 프레임 유지 정책을 따른다.

업데이트 후에는 같은 소스·WASM SHA로 실제 브라우저 텍스트·작화 회귀를 확인하고,
장시간 안정성은 기존 5시간 soak의 300분 실행 결과로 따로 기록한다. 짧은 진단과 과거
벤치마크 수치는 새 버전의 장시간 검증 증거가 아니다. 실패 시 의존성만 되돌리지 않고
검증된 커밋의 Cargo·소스·CPU/GPU 산출물·출처 영수증·고지 목록을 한 묶음으로 복구한다.

아래 V12 표와 벤치마크는 **2026-08-08 당시의 역사적 기준선**이다. 현재 버전·배포 경계는
위 절과 `Cargo.toml`/`Cargo.lock`/renderer role ledger가 우선한다.

## 1. 핀 표 (Cargo.lock 실측, 2026-08-08)

| 크레이트 | 핀 버전 (Cargo.lock) | 라이선스 (manifest 실측) | 소스 URL | V12 역할 (매트릭스 v12_role 요약) |
| --- | --- | --- | --- | --- |
| vello (Classic) | 0.9.0 | Apache-2.0 OR MIT | https://crates.io/crates/vello · https://github.com/linebender/vello | 경로 수가 많고 매 프레임 변경되는 벡터 아일랜드. `gpu` 피처 뒤의 optional 의존(wasm PoC 레인)이자 네이티브 검증용 dev-dependency |
| vello_cpu | 0.2.0 | Apache-2.0 OR MIT | https://crates.io/crates/vello_cpu · https://github.com/linebender/vello/releases | 결정적 기준 렌더·썸네일·시각 회귀·GPU 장애 복구 (기준 백엔드) |
| vello_common | 0.2.0 | Apache-2.0 OR MIT | https://crates.io/crates/vello_common | Sparse Strips 공통 하부 — vello_cpu가 소비하는 경로·페인트·타일 공통층(Hybrid 장면 허브 후보의 공통 기반) |
| kurbo | 0.13.1 | Apache-2.0 OR MIT | https://crates.io/crates/kurbo · https://github.com/linebender/kurbo | ToonStudio 공통 2D 기하 언어 (Bezier·stroke outline·trim·guides) |
| peniko | 0.6.1 | Apache-2.0 OR MIT | https://crates.io/crates/peniko · https://github.com/linebender/peniko | Paint·Gradient·Image·Blend 공통 표현 |
| color (Linebender Color) | 0.3.3 | Apache-2.0 OR MIT | https://crates.io/crates/color · https://github.com/linebender/color | Vello/Peniko 장면 색 타입 의존. 현재 `/studio` 광색역·CSS 색 변환의 제품 오너는 Color.js/Culori 및 자체 고비트 경로이며 이 crate가 그 역할을 대체한다고 주장하지 않는다 |
| parley | 0.11.0 | Apache-2.0 OR MIT | https://crates.io/crates/parley · https://github.com/linebender/parley | 다국어 문단·말풍선·줄바꿈·편집 레이아웃 (Vello glyph layout source) |
| fontique | 0.11.0 | Apache-2.0 OR MIT | https://crates.io/crates/fontique (parley 저장소) | 폰트 탐색·fallback (Parley 하위 기반) |
| harfrust | 0.10.0 | MIT | https://crates.io/crates/harfrust | 텍스트 shaping (Parley 하위 기반) |
| skrifa | 0.42.1 / 0.43.2 / 0.44.0 (3중 핀) | MIT OR Apache-2.0 | https://crates.io/crates/skrifa | 폰트 outline·metrics. 0.42.1=vello 0.9.0·vello_encoding 소비, 0.43.2=직접 의존(`skrifa = "0.43"`)·parley 소비, 0.44.0=glifo 소비 |
| ICU4X (icu_* 11종) | 2.2.0 (전부 동일) | Unicode-3.0 | https://crates.io/crates/icu_segmenter 외 | 언어 분절·정규화·속성 (Parley 하위 기반). icu_collections·icu_locale·icu_locale_core·icu_locale_data·icu_normalizer(+data)·icu_properties(+data)·icu_provider·icu_segmenter(+data) |
| wgpu (+ wgpu-core/hal/types) | 29.0.4 (전부 동일) | MIT OR Apache-2.0 | https://crates.io/crates/wgpu · https://github.com/gfx-rs/wgpu | 단일 GPUDevice·Queue·자원·프로파일링 허브. **2026-08-08부터 소스는 `crates/vendor/wgpu-toon`(crates.io 29.0.4 + TOON-PATCH 0001, `[patch.crates-io]` 배선)** — 같은 버전·같은 상류 바이트이며 패치는 `toon-fabric` 피처 뒤에만 있다(§3). 매트릭스의 wgpu 30 트랙은 vello 0.9의 `wgpu ^29.0.3` 핀 때문에 도달 불가로 판정(§3.1) |
| naga | 29.0.4 | MIT OR Apache-2.0 | https://crates.io/crates/naga | WGSL validation·reflection·backend translation (vello_shaders 경유) |

보조 핀(같은 Cargo.lock 실측, 위 크레이트가 끌어오는 Vello 생태계 내부 크레이트):

| 크레이트 | 핀 버전 | 라이선스 | 역할 |
| --- | --- | --- | --- |
| glifo | 0.3.0 | Apache-2.0 OR MIT | 글리프 아틀라스·반복 텍스트 캐시 (vello_cpu 텍스트 경로) |
| vello_encoding | 0.9.0 | Apache-2.0 OR MIT | vello 0.9.0 장면 인코딩 내부 크레이트 |
| vello_shaders | 0.9.0 | Apache-2.0 OR MIT | vello 0.9.0 WGSL 셰이더 번들 (naga 소비자) |

라이선스 대조 결과: Linebender 계열·wgpu·naga는 V12 매트릭스의 `MIT OR Apache-2.0` 표기와 일치한다
(manifest 표기 순서만 `Apache-2.0 OR MIT`로 다른 경우 있음 — 동일 듀얼 라이선스).
매트릭스 11행(Fontique + HarfRust + Skrifa + ICU4X)의 `각 프로젝트 고지`는 본 표의 실측값으로 구체화된다:
fontique `Apache-2.0 OR MIT` / harfrust `MIT` / skrifa `MIT OR Apache-2.0` / icu_* `Unicode-3.0`.

제품 호출 범위 주의(2026-08-10 source audit): 위 `V12 역할`은 후보/패키지 역할이며 곧바로 `/studio`
제품 오너를 뜻하지 않는다. Kurbo editable proxy, Parley/Skrifa/Fontique/Harfrust, Glifo 역할 cache와
Velato는 현재 package/provider/benchmark 경계이고 확인된 비테스트 기본 제품 caller가 없다.
Linebender Color는 Vello/Peniko 장면 내부 의존이며 실제 CSS·광색역 제품 색관리 오너는
Color.js/Culori 및 기존 고비트 경로다. `vello_svg`의 제품 표면도 CPU RGBA asset preview이고
interactive GPU Scene Fragment가 아니다.

## 2. 이미 실측된 증거

- **Vello GPU(Classic) 네이티브 패리티** — `tests/benchmarks/results/vello-gpu-native.json`
  (하니스 `crates/studio-engine-vello/tests/gpu_parity.rs`, vello 0.9.0 wgpu Metal headless vs vello_cpu 0.2.0):
  7개 장면 중 6개 퍼지 불일치 **0.0000%**, `03-curves`만 0.0366%(≈0.037%, 게이트 0.6%의 1/16).
  GPU p50 1.54~1.62ms / 128²(readback 포함, 테스트 전용 증거 수집).
- **vello_cpu 골든 코퍼스** — `tests/corpus/vector/golden`
  (8개 장면 `*.vello-cpu.png`, 01-solid-shapes~08-dense-lineart).
- **cross-renderer diff 게이트** — `tests/visual/cross-renderer-diff.test.ts` +
  `tests/benchmarks/results/cross-renderer-diff.json`: CanvasKit 0.41.1(CPU surface) vs vello_cpu 0.2.0,
  대칭 3×3 근방·채널당 δ≤48 퍼지 비교, 게이트 0.5%. 최악 장면 `03-curves` 0.0732%로 통과,
  평탄 영역 장면(04~07)은 0 유지.
- **wasm32 + vello(GPU) + wgpu 빌드 성공 (2026-08-08)** —
  `crates/studio-engine-vello`에서 `cargo build --release --target wasm32-unknown-unknown --features gpu`
  → `` Finished `release` profile [optimized] target(s) in 21.28s `` (빌드 로그 실측).
  산출물 `target/wasm32-unknown-unknown/release/studio_engine_vello.wasm` = 4,406,493바이트(≈4.4MB,
  opt-level="s"+LTO). 컴파일 목록에 vello 0.9.0·wgpu 29.0.4·wgpu-types 29.0.4·wasm-bindgen-futures 0.4.76
  포함 — Vello GPU 레인이 wasm32 타깃에서 링크됨을 실증. `gpu` 피처는 기본 wasm-pack 산출물에서 제외되는
  optional lane이다(`crates/studio-engine-vello/Cargo.toml` 주석).
- **실브라우저 WebGPU 구동 패리티 (2026-08-08)** — `tests/benchmarks/results/vello-gpu-browser.json`
  (하니스 `packages/studio-engine-vello/src/__tests__/gpu-browser-probe.test.ts`):
  Chromium 140.0.7339.186(playwright headless shell, `--enable-unsafe-webgpu --enable-features=WebGPU
  --use-angle=metal`)에서 wgpu `BrowserWebGpu` 어댑터 획득·렌더·readback 성공. 7개 장면 중 6개 퍼지
  불일치 **0.0000%**, `03-curves` 0.0366% — 네이티브 Metal 레인(§2 첫 항목)과 동수치, 게이트 0.6%.
  최신 재실측 GPU p50 2.9~3.0ms / 128²(readback + wasm-bindgen JSON 경계 포함, 프로브 전용 증거 수집).
  재실행 커맨드:
  `VELLO_GPU_BROWSER_PROBE=1 pnpm exec vitest run packages/studio-engine-vello/src/__tests__/gpu-browser-probe.test.ts`
  (repo를 로컬 HTTP로 서빙하고 Playwright Chromium → 시스템 Chrome headless → headed 순서로
  WebGPU 어댑터를 탐색한다).
- **pkg-gpu 산출물 파이프라인 (2026-08-08)** — GPU 레인은 별도 배포물
  `crates/studio-engine-vello/pkg-gpu/`로 커밋된다(기본 CPU `pkg/`는 바이트 불변 유지). 재현 절차:
  1. `wasm-pack build --target web --release --out-dir pkg-gpu -- --features gpu`
     (wasm-opt 포함, 산출 wasm 4,256,707B≈4.26MB, 빌드 19.76s/전체 33.21s 실측)
  2. `pkg-gpu/.gitignore` 삭제 + 생성 JS(`studio_engine_vello.js`) 머리에
     `// @generated by wasm-pack …` + `/* eslint-disable */` 배너 2줄 선두 삽입
     (루트 eslint flat config가 `pkg/`만 ignore하므로 생성물 배너로 게이트 통과 — 배너 포함 상태가 핀 대상)
  3. `shasum -a 256 package.json studio_engine_vello.d.ts studio_engine_vello.js
     studio_engine_vello_bg.wasm studio_engine_vello_bg.wasm.d.ts > INTEGRITY.sha256`
  `scripts/verify-studio-engine.mjs`가 `pkg/`와 `pkg-gpu/` 두 매니페스트를 모두 검증한다.
  JS 경계: `packages/studio-engine-vello/src/gpu-browser.ts`(`loadVelloGpuBrowser`·`probeWebGpu`·
  `renderSceneToPixelsGpu`·`compareGpuVsCpu`, 동적 import로 CPU 번들 무영향), Rust 경계:
  `src/gpu_web.rs`(wasm32+`gpu` 전용), 장면 인코딩은 네이티브 패리티 하니스와 공용 `src/gpu_scene.rs`.

## 3. vendor/fork 전략 (V12 §5) — **개설됨 (2026-08-08)**

### 3.1 상류 조사 결론 (실측)

- **wgpu 29.0.4(현행 핀)**: 외부 `GPUDevice` 채택 경로 없음. `src/lib.rs`의 `mod backend`는
  private, `backend::webgpu::WebDevice.inner`는 `pub(crate)`, JS 핸들로부터의 공개 생성자 부재.
  `Device::from_custom`은 채택이 아니라 백엔드 전체 재구현을 요구한다.
- **wgpu 30.0.0**: crates.io 인덱스 실측 존재(2026-07-02 발행). **export 방향은 이미 상류에 있다** —
  `pub mod webgpu`(GpuDevice/GpuQueue/GpuTexture/GpuTextureView/GpuBuffer 재노출),
  `Device::as_webgpu()`·`Queue::as_webgpu()`·`Texture::as_webgpu()`,
  `Device::create_texture_from_webgpu_handle()`. 그러나 **adoption 방향(`Device::from_webgpu_handle`)은
  wgpu 30에도 없다.**
- **버전 승격은 오늘 불가**: crates.io 인덱스 실측상 vello 0.9.0 의존은 `wgpu ^29.0.3`이고,
  wgpu 30은 semver major라 도달 불가. wgpu 30으로 가려면 vello까지 포크해야 하므로,
  **벤더 대상은 wgpu 29.0.4 쪽이 최소 표면**이라고 판정했다.
  → **2026-10-20 해소**: vello 0.11.0이 `wgpu ^30`을 핀하면서 전제가 사라졌다.
  포팅 실측 결과 벤더 대상은 wgpu 30.0.1 리베이스(adoption 헝크만 잔존)와
  vello_hybrid/velato/vello_svg 핀 이동 3건으로 확정됐다(§3.2). 위 판정은
  당시 기록으로 남긴다.

### 3.2 벤더 트랙 구조

```text
crates/vendor/wgpu-toon/                 crates.io wgpu 30.0.1 + TOON-PATCH 0001 (adoption 절반만)
crates/vendor/wgpu-toon/PATCHES/         0001-webgpu-handle-adoption.patch (재현 절차 포함)
crates/vendor/wgpu-toon/UPSTREAM.sha256  벤더 트리 전 파일 핀
crates/vendor/vello-hybrid/              crates.io vello_hybrid 0.2.0, wgpu 핀 29.0.3 -> 30.0.1 (TOON-VENDOR.md)
crates/vendor/velato/                    crates.io velato 0.12.0, vello 핀 0.10 -> 0.11 (TOON-VENDOR.md)
crates/vendor/vello-svg/                 crates.io vello_svg 0.11.0, vello 핀 0.10 -> 0.11 (TOON-VENDOR.md)
crates/studio-engine-vello/              [patch.crates-io] wgpu/vello_hybrid/velato/vello_svg = 각 vendor 경로
```

- 상류 원본: `https://static.crates.io/crates/wgpu/wgpu-30.0.1.crate`,
  sha256 `527ccdf43dd5b2e8676eed9984ce00e2bbb0a1b85b70c1969dcb6cd2eb55ab9e`
  (crates.io 인덱스 `cksum`과 일치 확인, 2026-10-20).
- 패치는 **3개 파일** — `Cargo.toml`, `src/backend/webgpu.rs`, `src/api/device.rs`.
  29.0.4 베이스의 6개 파일에서 줄었다: export 절반(`pub mod webgpu`,
  `as_webgpu`, `create_texture_from_webgpu_handle`)은 wgpu 30 상류에 이미
  있어 백포트 헝크가 소멸했고, 남은 것은 adoption 헝크뿐이다. 각 hunk에
  WHY / UPSTREAM / REMOVE WHEN 주석이 붙는다(§5.1 "숨은 임시 패치 금지").
- **드리프트 게이트**: `crates/studio-engine-vello/tests/vendor_patch_parity.rs`가 벤더 트리 전
  파일 해시를 `UPSTREAM.sha256`과 대조하고, 패치 파일이 선언한 파일 집합과 상류 체크섬 기록을
  검증한다. 미선언 편집은 테스트 실패로 드러난다.

### 3.3 패치 표면 (TOON-PATCH 0001)

| # | 항목 | 상류 상태 | 제거 조건 |
| --- | --- | --- | --- |
| 1 | `pub mod webgpu` JS 핸들 타입 재노출 | wgpu 30에 동일 존재 | **소멸 (2026-10-20 리베이스)** |
| 2 | `Device/Queue/Texture::as_webgpu()` | wgpu 30에 동일 존재 | **소멸 (2026-10-20 리베이스)** |
| 3 | `Device::create_texture_from_webgpu_handle()` | wgpu 30에 존재(우리 것은 DropCallback 생략) | **소멸 (2026-10-20 리베이스)** |
| 4 | `Device::from_webgpu_handle()` — 외부 GPUDevice/Queue 채택 | **상류 부재(30 포함)** | 상류가 채택 API를 받아들일 때 |

§5.4 upstream 원칙: 1~3은 순수 백포트라 핀 상향과 함께 자연 소멸했고(2026-10-20 실측), **4번이 ToonStudio의
상류 PR 후보**로 남는다(웹 백엔드의 모든 `Drop`이 이미 no-op이라 소유권 이전 위험이 없다는 점이 근거).

### 3.4 두 빌드 트랙 (§5.2)

```text
Track A  upstream-compatible — 벤더 크레이트의 `toon-fabric` 피처 OFF
         cargo test                                              (네이티브)
         cargo check --target wasm32-unknown-unknown --features lottie
         → 모든 패치 hunk가 cfg-out 되어 상류 30.0.1과 API 동일. 상류 회귀 감지용.

Track B  toon-vello — `toon-fabric` ON (`hybrid` 피처가 `fabric`을 포함한다)
         cargo check --target wasm32-unknown-unknown --features hybrid,lottie,svg
         wasm-pack build --target web --release --out-dir pkg-gpu -- --features hybrid,lottie,svg
         → adopt_gpu_device / render_scene_gpu_texture_json 진입점 포함.
         (2026-10-22 정정: 이전 표기의 `lottie,fabric`은 커밋된 pkg-gpu의 실제
         빌드 명령과 달랐다. 정본은 §0의 재현 절차와 Cargo.toml 피처 주석이다.)
```

트랙 전환은 **Cargo 피처 하나**다(`[patch]` 토글이나 `--config` 곡예 없음). 커밋된 `pkg-gpu/`
산출물은 Track B다 — Track A는 `cargo check`로 상시 검증한다.

### 3.5 zero-copy 실증 (최초 2026-08-08, 현재 정본 JSON은 2026-09-23 재측정)

`tests/benchmarks/results/toon-vello-fork.json`, 하니스
`packages/studio-engine-vello/src/__tests__/toon-vello-fork-browser-probe.test.ts`
(`TOON_VELLO_FORK_PROBE=1`). **현재 JSON은 `measuredAt` 2026-09-23T19:07:29Z 실행 결과**다:
시스템 Chrome 153.0.8010.53 headless(`--enable-unsafe-webgpu --use-angle=metal` 인자), wgpu `BrowserWebGpu`.
JSON의 어댑터 이름·드라이버 필드가 비어 있어 하드웨어는 확인할 수 없다(미확인). 하니스는 같은 파일을 덮어쓰므로
2026-08-08 최초 실행(Chromium 140.0.7339.186)의 JSON은 남아 있지 않고, 그 수치는 아래 "이전 기록"으로만 남는다.

- **채택 성립**: `adopt_gpu_device(fabricDevice)` 후 `fabric_device_handle() === fabricDevice`
  (플래그가 아니라 **JS 객체 참조 동일성**으로 판별).
- **L4 성립**: `render_scene_gpu_texture_json`이 돌려준 `GPUTexture`를 fabric 디바이스가
  바인드그룹에 직접 넣어 컴퓨트 패스에서 소비 — 검증 오류 0. 같은 디바이스 GPU copy(L3)도 통과.
- **픽셀 동등**: 공유 텍스처에서 읽은 바이트가 기존 L0 경로(`render_scene_gpu_json`) 결과와
  **바이트 일치** — 패치가 렌더 결과를 바꾸지 않는다. Hybrid sparse-strip 경로도 바인딩이 통과하고
  퍼지 불일치는 0%다(JSON `pixelParityVsL0Lane.equal`·`hybridSparseStrip`).
- **교환 비용** (p50, 크기마다 워밍업 2회 뒤 9회 측정(`TIMED_SAMPLES`), `performance.now()` 차이,
  같은 실행에서 L0 기준선 동시 측정. 2026-09-23 JSON의 `exchangeCost`):

  | 크기 | L0 교환(렌더+readback+업로드) | adopted 렌더→공유 텍스처 | 배속 |
  | --- | --- | --- | --- |
  | 256² | 1.30ms | 1.40ms | 0.93× |
  | 512² | 2.30ms | 0.70ms | 3.29× |
  | 1024² | 5.00ms | 1.60ms | 3.12× |

  읽는 법: 값이 0.1ms 단위로만 나오는 것은 브라우저 타이머 해상도 때문이다. 256²의 0.93×는 "이득이
  측정되지 않음"(L0의 readback 1.0ms + 업로드 0.3ms가 이미 작다)으로 읽는다. 512²·1024²에서는 L0가
  지불한 readback(1.6ms·3.6ms)과 업로드(0.7ms·1.4ms)가 adopted 경로에는 없고, 이 **readback 성분이
  사라진 것**이 배속(약 3.1~3.3배)의 실체다. 한 번의 실행·표본 9회·기기 미확인의 값이므로 제품 성능으로
  일반화하지 않는다.
- **이전 기록**(2026-08-08, Chromium 140.0.7339.186 headless metal, 현재 JSON에는 없음): 256² 5.10→2.70ms
  (1.89×), 512² 5.50→2.60ms(2.12×), 1024² 7.30→3.00ms(2.43×). 당시에는 adopted 경로가 submit→완료 왕복
  플로어(≈2.4ms)에 붙는다고 풀이했지만, 2026-09-23 JSON의 같은 디바이스 복사(`sameDeviceCopyP50Ms`)는
  0.2~0.3ms라 이 풀이는 현재 값으로 확인되지 않는다. 두 측정은 브라우저 버전·실행 시점·기기가 달라 서로
  바꿔 인용하지 않는다. 다른 문서가 1.89~2.43×를 인용하면 위 날짜와 조건을 함께 적는다.

- JS 경계: `packages/studio-engine-vello/src/gpu-browser.ts`
  (`adoptGpuDevice`·`isGpuDeviceAdopted`·`gpuDeviceHandle`·`renderSceneToTextureGpu`).
  Rust 경계: `crates/studio-engine-vello/src/gpu_web.rs`의 `fabric` 모듈(wasm32 + `fabric` 전용).
  `adopted` 가드가 있어 self-owned 디바이스에서는 공유 텍스처를 내주지 않는다(조용한 거짓 zero-copy 금지).

### 3.6 (이력) 개설 전 기록

V12 Codex §6은 `toon-vello` fork를 현 저장소 안에서 다음 구조로 관리하도록 규정한다.

```text
vendor/vello-upstream
patches/vello
engines/vello-adapter
```

그리고 두 CI 빌드 트랙을 유지한다.

```text
upstream-compatible: Vello upstream + wgpu 29
next:                toon-vello patches + wgpu 30
```

~~**현재 상태: 미개설.**~~ → **2026-08-08 개설, §3.2가 실제 구조다.** 디렉터리 이름은 V12 §5.1의
예시(`vendor/vello-upstream`·`patches/vello`)와 다르게 `crates/vendor/wgpu-toon`을 택했다 —
실측 결과 패치가 필요한 곳이 vello가 아니라 **wgpu**였기 때문이고(§3.1), 리포의 Rust 크레이트는
모두 `crates/` 아래 있으므로 경계를 그쪽에 맞췄다. next 트랙의 "wgpu 30 rebase"도 §3.1 근거로
**wgpu 29.0.4 + 최소 패치**로 대체했다(vello 0.9가 `wgpu ^29.0.3`을 핀하므로 30은 도달 불가).
아래는 개설 판단 당시의 원문 기록이다.

**개설 조건**: 레인 2(Vello GPU WebGPU wasm)가 **실브라우저 WebGPU 실구동 패리티 게이트를 통과**했을 때
(네이티브 패리티와 동일한 퍼지 게이트 + 성능 실측을 브라우저에서 재현). 그 시점부터 §6의 patch backlog
(external texture import/export, `as_webgpu` PoC, scene fragment cache, device-loss recreation 등)를
독립 커밋 + upstream 가능성 메모 규율로 착수한다. 그 전까지의 실패·격리 기록은 ADR-0011 원장이 담당한다.

**조건 충족 (2026-08-08)**: §2의 실브라우저 WebGPU 패리티 실측(Chromium 140, 7장면 게이트 통과,
`tests/benchmarks/results/vello-gpu-browser.json`)으로 개설 조건이 충족되었다. fork 디렉터리·next 트랙
개설 자체는 별도 트랙으로 착수한다(ADR-0011 레인 2 유지 게이트) — 본 문서 §1 핀은 그때까지
upstream-compatible 트랙 단일 소스로 유지된다.

### 3.7 실 GPU 측정 상태와 기록 양식 (2026-10-22)

§3.5의 정본 JSON은 포팅 전(wgpu 29 세대) 측정이 이력으로 남은 것이고, 포팅 후
실행(2026-10-21, 이 VM)은 어댑터가 `Cpu`(SwiftShader)라 실 GPU 교환 비용은
아직 미측정이다. 실 GPU(Metal) 측정의 실행 절차·기록 양식·판정 기준·CPU 폴백
원인 항목화는 [`docs/engines/vello-real-gpu-measurement.md`](vello-real-gpu-measurement.md)가
정본이다. 새 결과가 나오면 하니스가 JSON을 덮어쓰므로, §3.5 표와
`docs/candidates/engine-portfolio/capability-survey.md`의 배속 행을 같은 변경에서
함께 고쳐야 한다(`toon-vello-fork-doc-parity.test.ts`가 어긋남을 잡는다).

## 4. Velato Lottie 레인 (ADR-0011 Velato 레인, 2026-08-08)

- **핀**: velato 0.11.0, `Apache-2.0 OR MIT`,
  https://crates.io/crates/velato · https://github.com/linebender/velato.
  crates.io 인덱스 실측(2026-08-08): 0.9.x/0.10.x는 `vello ^0.7.0` 의존이라 본 리포 핀(0.9.0)과
  비호환, **0.11.0이 `vello ^0.9.0`·`kurbo ^0.13`·`peniko ^0.6` 의존**으로 §1 핀과 단일 버전으로
  유니파이된다(rust-version 1.88 ≤ 로컬 rustc 1.97.1). Cargo.toml 피처:
  `lottie = ["gpu", "dep:velato"]` — gpu 피처의 strict superset.
- **경계**: Rust `crates/studio-engine-vello/src/lottie.rs`
  (velato Composition 파싱→frame 시점 vello 0.9 Scene 하강, `src/gpu_web.rs`
  `render_lottie_gpu_json`이 SceneIR 레인과 공용 텍스처/readback 경로 재사용),
  TS `packages/studio-engine-vello/src/lottie.ts`(`renderLottieToPixelsGpu`,
  `LottieRenderError`). 에러 계약: 파싱 실패·미지원 구성·범위 밖 프레임·비정상 크기는 전부
  `{"code":"lottie-*","reason":"..."}` JSON 명시 에러 — 조용한 빈 프레임 없음.
- **패닉 격리 (velato 0.11.0 소스 실측)**: velato importer(`Composition::from_slice`)는
  레이어 회전(`ks.r`) 부재/분리, 셰이프 트랜스폼 분리 위치/회전, 비-precomp 에셋(이미지),
  Add(16)/HardMix(17) 블렌드에서 `todo!()`/`unimplemented!()`로 패닉한다(wasm abort).
  `src/lottie.rs`의 스키마 사전 검증이 이 구성 전부를 importer 도달 전에
  `lottie-unsupported` 명시 에러로 변환한다(네이티브 게이트로 고정:
  `tests/lottie_parity.rs` `parse_rejects_*`).
- **실측 증거**:
  - 네이티브(Metal): `crates/studio-engine-vello/tests/lottie_parity.rs` 8테스트 —
    직접 저작 픽스처 2종(`tests/fixtures/lottie/translating-square.json`·`rotating-bar.json`,
    외부 다운로드 없음)에서 프레임 0/30/60 바이트 동일 결정성, 위치 키프레임 중간값(선형 96px)
    실보간, 0°→90° 회전 실측, 캔버스 밖 완전 클리핑(전 픽셀 0), 자유 스케일(64²≈256px²·
    256²≈4096px² 커버리지) 검증.
  - 실브라우저(WebGPU): `tests/benchmarks/results/velato-lottie-browser.json`
    (하니스 `packages/studio-engine-vello/src/__tests__/lottie-browser-probe.test.ts`,
    `VELLO_LOTTIE_BROWSER_PROBE=1`): Chromium 140.0.7339.186 headless, wgpu `BrowserWebGpu`
    어댑터에서 2픽스처×3프레임 전부 결정성 통과, 프레임 상호 상이 + 클리핑 재현,
    p50 3.1~3.3ms / 128²(JSON 파싱+velato 하강+렌더+readback+JS 경계 포함).
  이 결과는 provider/하니스 증거이며 기존 `/studio` animation player의 기본 비테스트 caller로
  Velato가 승격됐다는 뜻이 아니다.
- **산출물 갱신**: `pkg-gpu/`는 이제
  `wasm-pack build --target web --release --out-dir pkg-gpu -- --features lottie`로 빌드한다
  (lottie ⊃ gpu — SceneIR GPU 레인 동일 포함, 재빌드 후 §2 실브라우저 패리티 프로브 재실행으로
  7장면 동수치 재확인). wasm 4,256,707B → **4,595,864B**(+339,157B, +8.0% — velato 하강 비용).
  §2 재현 절차 2단계(수동 배너 삽입)는 더 이상 필요 없다: 루트 eslint flat config가
  `crates/studio-engine-vello/pkg-gpu/**`를 ignore하므로 wasm-pack 생성물 원본이 그대로 핀 대상이다.
  INTEGRITY.sha256은 §2와 동일한 shasum 절차로 재생성.
