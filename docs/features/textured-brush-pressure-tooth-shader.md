# 텍스처 브러시 셰이더의 필압 LUT·종이 이빨 단계

작성 기준일: 2026-10-29(2026-11-29 소프트웨어 WebGPU 실행 결과 추가) · 대상: `apps/web/src/domains/creator/render/` 의 텍스처 브러시 WebGPU 런타임(`studio-engine-webgpu-textured-brush-runtime.ts`)

이 문서는 dab 필압을 256칸 단조 LUT 로 바꿔 크기·불투명도·흐름에 반영하고, 종이 결을 "이빨 문턱"으로 평가하는 계산을 **셰이더 안에서** 하는 단계의 현재 구현, 검증 범위, 한계를 적는다. **검증 상태: Node(WGSL 구문 해석, 산술 TS 재현, 가짜 GPU 장치 시험)와 소프트웨어 WebGPU(2026-11-29, Chromium 158·SwiftShader)에서 검증했다. 하드웨어 GPU 픽셀은 검증하지 않았다(4장).**

## 1. 상태 요약

| 영역 | 상태 | 근거 |
| --- | --- | --- |
| 셰이더 단계(정점: 필압 LUT·크기·알파 비율, 조각: 이빨 문턱) | current, Node 검증 | `render/studio-engine-webgpu-textured-brush-shader.ts`, `render/studio-webgpu-pressure-tooth.ts` |
| 계획 선택 필드 `gpuPressureTooth`와 지문 포함 | current | `render/studio-engine-webgpu-textured-brush-plan.ts` |
| 런타임 uniform(@binding(5))·검증·업로드 | current | `render/studio-engine-webgpu-textured-brush-runtime.ts` |
| LUT 원천: 기기 필압 프로필, 필압 곡선 그래프 지수 | current | `studioWebGpuPressureLutFromStylusProfile`, `studioWebGpuPressureLutFromCurveExponent` |
| 이빨 문턱 원천: 건식 매체 침착 프리셋(peak-catch) | current | `studioWebGpuPaperToothForMedium` |
| 기본값(단계 없음)의 동작 | 기존과 같음: 비율은 정확히 1.0, 결 변조는 기존 식을 select 로 고름, 인스턴스 버퍼 배치·계획 지문 불변 | 3장 |
| 제품 드라이 미디어 캔버스에서 단계 켜기 | target(꺼짐) | 5장 |
| 소프트웨어 WebGPU(SwiftShader) 실행 | 단계 산술 일치, 격자 정렬 획 픽셀 일치, 소수 좌표 획은 래스터라이저 차이(4장) | 4장 |
| 하드웨어 GPU 픽셀 | 미검증 | 4장 |

## 2. 구조

### 2.1 계획과 지문

- 텍스처 브러시 계획에 선택 필드 `gpuPressureTooth`(`StudioWebGpuPressureToothResponse`, 계약은 `render/studio-webgpu-pressure-tooth-contract.ts`)를 둔다. 값은 `createStudioWebGpuPressureToothResponse`가 만든 정규형만 허용한다. 항등 LUT 는 `null`로, LUT 와 이빨이 모두 꺼지면 응답 자체가 `null`(계획에 싣지 않음)이 된다.
- 계획 지문(`fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics`)은 필드가 있을 때만 그 값을 넣는다. 필드가 없으면 키 자체가 없어 **기존 계획의 지문이 바뀌지 않는다.** 필드가 있으면 지문이 달라지므로 영수증·발표 임대의 `sourceFrameFingerprint`가 픽셀 의미를 그대로 대변한다.
- 런타임은 정규형이 아닌 응답(길이·범위·단조·문턱 순서 위반, 다른 kind)을 실은 계획을 GPU 쓰기 전에 `invalid-frame`으로 거부한다.
- `withStudioWebGpuPressureTooth(plan, response)`가 응답을 싣거나 떼고, 계획에 지문이 있었다면 다시 계산한다.

### 2.2 uniform 배치(@group(0) @binding(5), 정점·조각 단계, 1,072바이트)

| float | 뜻 |
| --- | --- |
| 0 | LUT 사용(0/1) |
| 1~3 | 크기·불투명도·흐름이 필압을 따르는 비중(0~1) |
| 4 | 이빨 사용(0/1) |
| 5, 6, 7 | 가벼운 필압 문턱, 강한 필압 문턱, 페더 |
| 8 | 문턱 보간 필압 감마 |
| 12~267 | LUT 256칸(꺼져 있으면 항등 i/255) |

런타임은 생성 때 항등 값을 올리고, 실행마다 계획의 응답(없으면 항등)을 인스턴스 버퍼보다 먼저 올린다. 필압·이빨 단계 때문에 인스턴스 버퍼(dab 28 float)는 바뀌지 않는다. 계획의 `pressure`는 이미 정점 속성(location 6)에 있었고 이번에 처음 셰이더가 읽는다.

### 2.3 셰이더 산술

정점 단계(dab 마다):

1. q = LUT(p): p·255 의 칸 i0 = min(floor, 254), 분율 f 로 `mix(LUT[i0], LUT[i0+1], f)`.
2. 채널 비율 = r(q)/max(r(p), 1/64) (0~64 로 자름), r(x) = 1 − gain + gain·x. r(q) = r(p)이면 정확히 1.0 이다.
3. 크기: 사각형 기저 오프셋에 크기 비율을 곱한다(팁 UV 는 그대로라 팁이 함께 커진다). 알파: 불투명도 비율 × 흐름 비율을 premultiplied 색 전체에 곱하되, 최종 알파가 1을 넘지 않도록 1/알파 로 상한을 둔다.
4. 이빨 문턱 = light + (heavy − light)·q^curve. 필압이 셀수록 내려간다(heavy ≤ light 를 검증).

조각 단계(픽셀마다): 높이 = 기존 결 값(절차 노이즈 또는 R8 에셋, 대비·반전 적용 뒤). 이빨이 켜져 있으면 침착 = smoothstep(문턱 − 페더, 문턱 + 페더, 높이), 결 변조 = mix(1, 침착, dab 결 깊이). 꺼져 있으면 기존 식 mix(1, 높이, 결 깊이)를 select 로 그대로 고른다.

비율 모델의 뜻: 계획의 크기·불투명도·흐름은 CPU 가 이미 필압 응답을 적용한 값이다. 이 단계는 "같은 dab 의 필압이 q 였다면"을 선형 응답 r(x)로 근사해 그 비율만 곱한다. 계획의 실제 응답 곡선이 선형이 아니면 근사다.

### 2.4 이빨 문턱과 CPU 권위

이빨 수학은 `brush/studio-paper-media-profile-v1.ts`의 `resolveStudioPaperDepositScaleForHeightV1` peak-catch 식(문턱 보간 + smoothstep)과 같다. `studioWebGpuPaperToothForMedium(medium)`이 건식 매체(크레용·초크·목탄·파스텔·연필·건식 일반)의 프리셋 값을 그대로 옮긴다. 수채·유화 등 다른 모드는 `null`이다. 높이 원천은 계획의 결이므로 CPU 문서 렌더러의 종이 타일(de-tiled 높이장)과 같은 픽셀을 내지는 않는다.

## 3. 기본값이 기존 동작과 같다는 근거

- 셰이더: 비율은 단계가 꺼져 있으면 select 로 정확한 1.0 이 되고, 1.0 곱셈은 IEEE 에서 정확하다. 결 변조는 기존 식과 같은 식을 select 로 고른다.
- TS 재현 시험: 항등 uniform 에서 임의 dab 2,000개의 크기·알파 비율이 정확히 1, 결 변조가 기존 식의 f32 재현과 `Object.is`로 같다.
- 런타임 시험(가짜 GPU 장치): 인스턴스 버퍼가 단계 유무와 무관하게 바이트 단위로 같고, 단계를 뗀 계획의 지문이 원래 지문과 같다.
- 한계: 실제 GPU 컴파일러가 바뀐 셰이더 전체를 다르게 최적화(FMA 결합 등)할 가능성은 실기기에서 확인하지 않았다.

## 4. 검증 방법과 결과

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| WGSL 구문·식별자 | `wesl` 링커로 셰이더 전체 해석, 문법 오류 음성 대조 (`render/studio-webgpu-pressure-tooth.test.ts`) | 통과 |
| WGSL 타입 검사(저장소 밖) | 스크래치 디렉터리의 naga 30.0.1 `Validator`(ValidationFlags::all)로 변경 전·후 셰이더를 검증. 저장소와 CI 에는 넣지 않았다 | 변경 전(함수 3·진입점 2)·후(함수 7·진입점 2) 모두 통과 |
| 산술 재현 | LUT 표본(기기 프로필 곡선과 1/255 안), 비율 식, 알파 상한(최종 알파 ≤ 1), 이빨 침착이 CPU 권위와 2e-6 안(건식 매체 전부), 문턱의 필압 단조성 | 통과 |
| 런타임 | 가짜 GPU 장치: 항등 uniform 업로드, @binding(5) 레이아웃(정점+조각), 선언된 응답 업로드와 이후 항등 복원, 정규형이 아닌 응답의 GPU 쓰기 전 거부, 자원 1회 해제 | 통과 |
| 소프트웨어 WebGPU 단계 산술 | 2026-11-29, Chromium 158 을 xvfb 위 헤드 모드로 띄워 SwiftShader WebGPU 어댑터에서 제품 셰이더의 단계 함수를 계산 셰이더로 감싸 실행(셰이더 문자열이 제품 문자열의 부분 문자열인지 확인). 필압 1,287개 × 높이 131개 = 168,597 표본, 구성 15개(항등, 기기 프로필 LUT 3종, 곡선 지수 3종, 사용자 LUT 2종, 건식 매체 6종 이빨만) | TS 재현과 최대 1.4e-6, `resolveStudioPaperDepositScaleForHeightV1` 과 최대 1.33e-6. 셰이더 한 줄 변형 2개(LUT 배율 255→254, 이빨 혼합 1.0→0.95)는 1e-5 문턱에서 실패해 검출됨 |
| 소프트웨어 WebGPU 획 픽셀 | 제품 런타임으로 획 11개(dab 24~63개, 지름 8.7~33 px)를 그려, 제품 CPU 함수(계획·uniform·재현·팁·결·합성)로 만든 픽셀 중심 기준과 rgba16float 값으로 비교 | 꼭짓점이 1/16 px 격자에 놓인 획 3개는 단계를 켠 채 반정밀도 1 ULP(2.44e-4) 안에서 같다. 단계는 획마다 1,123~5,708 픽셀을 바꾸고, 인스턴스 버퍼는 단계 유무와 바이트 단위로 같다. 소수 좌표 획 8개는 단계를 꺼도 최대 0.75 까지 다르다(6장 래스터라이저) |
| 하드웨어 GPU 픽셀 | — | **미검증**. 실기기 GPU 의 fast-math·FMA 결합은 확인하지 않았다 |

## 5. 제품 경로에서의 위치

- 이 런타임은 제품의 드라이 미디어 캔버스(`StudioCanonicalVNextDryMediaCanvas.tsx` → `planning/canonical-vnext-dry-media-presentation-controller.ts`)가 쓰는 바로 그 런타임이다. 새 렌더러를 만들지 않았고, 계획이 단계를 선언하면 같은 경로에서 셰이더가 평가한다.
- 현재 제품 어댑터(`planning/canonical-vnext-dry-media-product-adapter.ts`)는 단계를 싣지 않는다. 그 캔버스는 GPU 프레임이 Canvas 문서 렌더러와 **채널 오차 0**으로 같을 때만 화면 권한을 주는데(`planning/canonical-dry-media-document-parity.ts`), 문서 렌더러는 필압 프로필을 입력 때 이미 적용해 저장하고 GPU LUT·이빨 문턱을 평가하지 않는다. 이 상태에서 단계를 켜면 패리티가 깨져 GPU 프레임이 표시되지 않는다. 켜려면 CPU 기준 렌더러가 같은 단계를 먼저 채택해야 한다(target).
- 필압이 종이 질감을 바꾸는 일은 이 단계 없이도 제품에서 동작한다. CPU가 도장마다 질감 깊이를 계산하고, 어댑터는 그 값을 도장의 `grainDepth`에 싣는다([펜 입력으로 바뀌는 질감 깊이](brush-texture-pen-depth.md)). 이 셰이더는 질감을 곱하기만 하므로, 다른 방식으로 섞는 질감은 어댑터에 오기 전에 자격 검사(`canvas/studio-canonical-dry-media-authority.ts`)가 Canvas로 돌린다.

### 5.1 실제 편집기에서 잰 것

2026-12-23에 개발 빌드와 소프트웨어 WebGPU(SwiftShader) Chromium(1440×900)에서 획 하나를 긋고 선택 도구로 골라, 캔버스가 GPU 그림과 문서 그림을 어떻게 견주는지 쟀다. 하드웨어 GPU에서는 재지 않았다.

| 브러시와 설정 | 결과 |
| --- | --- |
| 마른 갈퀴, 불투명도 100% | 촉이 두 개라 받지 않는다(`unsupported-multi-tip`) |
| 방향성 평붓, 기본 불투명도 80% | 받지 않는다(`unsupported-paint-model`). 불투명도가 정확히 100%여야 한다 |
| 방향성 평붓, 불투명도 100% | 결이 없는 브러시라 계획에서 거절한다(`grain-required`) |
| 방향성 평붓, 불투명도 100%, "질감 진하기" 60% | GPU가 그렸고 문서 그림과 견줬다. 584,640픽셀 가운데 30,569픽셀이 다르고 가장 큰 차이는 255 가운데 227이라 화면에 쓰지 않는다 |

견줄 때 복사한 GPU 그림은 비어 있지 않았다. 두 그림은 실제로 다르다. GPU 그림은 결의 칸을 잇지 않아 네모가 보이고 잉크 양이 문서 그림의 1.16배다. 문서 그림은 결을 이어 읽고, 촉 안에 종이 결을 따로 입힌다. 따라서 이 캔버스를 제품에서 쓰려면 셰이더가 문서 렌더러와 같은 결과 종이를 그려야 한다(target).

## 6. 한계와 열린 항목

- 비율 모델은 선형 응답 근사다(2.3장).
- 이빨 높이 원천은 계획의 결이며 CPU 종이 타일과 다르다(2.4장).
- 소수 좌표 획의 픽셀은 CPU 기준과 다르다. SwiftShader 는 꼭짓점을 1/16 px 로 맞춰, 보간된 `document`·`local` 값이 픽셀 중심에서 최대 0.043 px 어긋난다. 정수 칸 절차적 결은 칸 경계 0.04 px 안의 픽셀에서 칸이 바뀌어 단계를 꺼도 최대 0.75 차이가 난다. GPU 가 받은 보간 값으로 같은 CPU 식을 다시 계산하면 522,522 픽셀에서 2.44e-4 안으로 같으므로, 단계·재현의 결함이 아니라 래스터라이저 차이다. 단계(이빨 smoothstep·알파 비율)는 이 차이를 키운다. 소수 좌표에서도 맞추려면 텍스처 브러시 셰이더가 보간 값 대신 `@builtin(position)`으로 정확한 픽셀 위치에서 표본화해야 한다(이 단계 이전부터 있던 한계).
- 비정규 f32 필압(2^-126 미만): WebGPU 구현은 비정규 수를 0 으로 다룰 수 있다. SwiftShader 에서 필압 1e-40 dab 이 필압 0 처럼 크기·알파 비율 1 로 그려졌고, CPU 계약은 그 dab 을 지웠다. 계획(`studio-engine-webgpu-textured-brush-plan.ts`)이 dab 채널의 -0·비정규 값을 0 으로 접어, 이제 CPU 와 GPU 가 장치와 관계없이 같은 값을 읽는다.
- 텍스처 브러시 실브라우저 하니스(`scripts/studio-engine-webgpu-textured-brush-browser.ts`, 실행은 `scripts/verify-studio-engine-webgpu-textured-brush.mjs`)의 CPU 허용치 0.012 는 위 셰이더 변형 2개를 격자 정렬 획 3개 중 일부에서만 잡는다(LUT 배율은 1개, 이빨 혼합은 2개). 이 단계의 사례는 그 하니스에 아직 더하지 않았다. 4장의 결과는 세션 밖 하니스(반정밀도 1 ULP 문턱)로 얻었다.
- 새 시험 파일(`render/studio-webgpu-pressure-tooth.test.ts`)은 필수 CI 목록에 넣지 않았다. 전체 `pnpm test`에는 포함된다.
- 런타임 파일은 셰이더 문자열을 `render/studio-engine-webgpu-textured-brush-shader.ts`로 옮겨 1,607줄에서 1,501줄로 줄었다(파일 크기 기준선 이하).
