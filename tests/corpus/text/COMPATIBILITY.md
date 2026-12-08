# Vello 텍스트 의존성 호환성 검증

## 고정 폰트

`fonts/NotoSansKR-Regular.otf`는 공식 `notofonts/noto-cjk`의 KR subset 원본이다.
폰트, OFL-1.1 전문, 출처·고정 커밋·SHA-256을 함께 보관한다.
원본 바이트를 수정하거나 서브셋을 다시 생성하지 않았다.

```sh
node scripts/prepare-vello-text-font.mjs --check
```

파일이 없는 부분 체크아웃에서는 `--check` 없이 실행하면 고정 원본을 받고
크기·SHA-256이 일치할 때만 저장한다. 이미 존재하는 잘못된 폰트는 자동 덮어쓰지 않는다.
폰트가 없거나 손상되면 Rust 테스트는 실패한다. OS 설치 폰트에 기대거나 CJK 테스트를 건너뛰지 않는다.

`Roboto-Regular.ttf`는 기존 Latin·폰트 범위 밖 글자 검증에 계속 사용한다.
Roboto로 한글을 처리해 크래시가 없다는 결과는 실제 한글 표시 검증으로 취급하지 않는다.

## 필수 텍스트 계약

```sh
cargo test --manifest-path crates/studio-engine-vello/Cargo.toml --locked --test text
node --test scripts/vello-text-compatibility.test.mjs
```

Rust 검증은 실제 한글 glyph ID·윤곽, 한·영·숫자 혼합, 명시 개행과 폭 경계,
글리프 PathIR JSON 왕복의 CPU 픽셀, 세로 메트릭·실제 `vert`/`vrt2` 치환을 검사한다.
이는 원고 편집기 전체의 저장·재열기나 최종 내보내기 검증을 대신하지 않는다.

## 업데이트 전후 결과

`compatibility-corpus.json`의 동일 13개 사례로 이전 의존성과 갱신 의존성을 각각 실행한다.
두 체크아웃에는 **동일한** 이 코퍼스, 폰트, `examples/text_compatibility.rs`를 사용한다.
Cargo manifest와 lockfile은 각 검증 대상 버전을 유지한다.

```sh
cargo run --manifest-path crates/studio-engine-vello/Cargo.toml --locked --example text_compatibility -- /tmp/vello-text-before
```

이전 버전 체크아웃에서 위 명령을 실행한 뒤 갱신 버전 체크아웃에서 출력 폴더를 바꿔 실행한다.

```sh
cargo run --manifest-path crates/studio-engine-vello/Cargo.toml --locked --example text_compatibility -- /tmp/vello-text-after
node scripts/compare-vello-text-output.mjs --baseline /tmp/vello-text-before --candidate /tmp/vello-text-after --output /tmp/vello-text-comparison.json
```

각 결과는 Git SHA, 추적 파일의 수정 여부, 실제 lockfile 의존성 버전,
입력 문장·폰트·크기, 모든 글리프의 위치·경로, CPU 렌더 RGBA를 보관한다.
폰트는 프로젝트 Node 런타임의 crypto로 실제 바이트 SHA-256을 계산해 기록·비교한다.
양쪽 결과가 모두 비어 있거나 깨진 경우도 성공으로 판정하지 않는다.
작업본이 수정된 상태라면 Git SHA만으로 결과를 재현할 수 있다고 보고하지 않는다.

비교는 같은 입력인지 확인하고 글리프 JSON과 RGBA 바이트가 모두 같을 때 통과한다.
누락된 사례, 글리프 변화, 픽셀 변화는 실패하며 사례별 크기·줄 수·글리프 수와
달라진 채널 수·최대 채널 차이를 남긴다. Parley의 의도된 줄 경계 재셰이핑도 자동 면제하지 않는다.
차이가 있으면 실제 변경 원인과 원고에 미치는 영향을 검토한 뒤 승인 여부를 기록해야 한다.

코퍼스는 일반 한글, 좁은 말풍선, 한·영·숫자, 결합 문자, 좁은 폭의 합자 포함 문장,
후행 공백, 세로쓰기·괄호·세로 속 가로 숫자를 포함한다.
현재 공개 API의 기본 줄바꿈 정책을 그대로 사용한다. 좁은 폭의 Latin 사례가
합자 내부 강제 분할을 유발한다고 가정하지 않으며, 실제 줄 수·넘친 폭을 결과에서 확인한다.
실제 에디터, WebGPU/CanvasKit 경로, 장시간 작화 및 저장·내보내기 검증은 별도로 수행한다.

## 2026-12-08 의존성 갱신 검증 결과

Parley 0.14.0, 직접 의존 HarfRust 0.16.2, Skrifa 0.49.0을 적용한 소스로
Rust 1.97.0의 형식 검사·Clippy와 텍스트 24건을 통과했다. 라이브러리의 실패 버퍼
및 65,536개 색상/알파 조합 회귀 2건도 통과했다. 기존 수동 4K 성능 벤치마크는
이 결과에 포함하지 않았다.

업데이트 전 `2598b5096461c874fe18b537c8fb9c5e86f428fa`의 잠긴 의존성과
갱신 작업본을 같은 코퍼스로 실행한 native 비교 13건에서 글리프 JSON과 RGBA가 모두 일치했다.
기존 배포 CPU WASM과 실제 재빌드 CPU WASM에서도 생성 JS의 공개 셰이핑·렌더 함수를
직접 호출해 동일한 13건을 비교했으며, 변경된 글리프 결과와 RGBA 채널은 0건이었다.

[검증 결과 JSON](../../benchmarks/results/vello-text-dependency-compatibility.json)에
비교 사례, 실제 폰트·WASM 해시와 빌드 출처 해시를 기록했다. Native 후보는 수정된 작업본이므로
그 안의 Git SHA 단독이 아닌 `candidateSourceSha256`과 `BUILD_PROVENANCE.json`으로 식별한다.
이전 WASM의 빌드 소스는 추정하지 않고 실제 바이너리 해시로 식별했다.

큰 AppleGothic 폰트에서는 갱신된 수평 셰이핑 경로의 AAT 분석을 세로 조각마다
반복하는 비용이 확인됐다. 한 번의 세로쓰기 호출 안에서 Parley의 폰트·레이아웃
컨텍스트와 직접 TTB 셰이퍼를 재사용하도록 수정했다. 각 조각의 입력 버퍼와
레이아웃·글리프 결과는 새로 만들며, AAT 기능과 기존 오류 처리를 유지한다.
전역 캐시를 추가하지 않아 다른 폰트·크기의 다음 호출과 상태를 공유하지 않는다.
반복 혼합 조각의 위치, 폰트·크기 교차 호출의 독립성, 개행만 있는 입력을 회귀로 검증했다.

이 재사용은 세로 조판의 반복 초기화 비용을 줄이는 변경이다. 큰 AAT 폰트의
독립적인 수평 호출까지 같은 성능이라고 가정하지 않는다. 최종 성능은 같은 프로세스에서
기존 배포 WASM과 새 WASM을 교대로 실행한 실제 표본으로 따로 판정한다.

### 최종 Mac 품질·성능 실측

현재 main의 npm 의존성을 고정 설치한 Apple M2 Max / Node 24.22.1에서 측정했다.
정식 품질 측정은 기존과 같은 폰트 및 Chromium headless-shell 158.0.8127.18을 사용했고,
제품 Canvas·Vello CPU·CanvasKit의 PNG 3개가 기존 기준과 바이트까지 같았다.
[세로쓰기 품질 결과](../../benchmarks/results/text-vertical-quality.json)에
현재 CPU/GPU 무결성 해시, 실제 표본, 품질 판정을 기록했다. GPU 해시 확인을
실기기 WebGPU 렌더링 실측으로 해석하지 않는다.

성능 비교는 같은 Node 프로세스에서 30회 예열 후 각각 160회 실행했다.
AB/BA 순서는 각 80회이며, 원본 JSON과 제품 스키마 결과의 동일성을 측정 전후에 확인했다.
세로쓰기 표본 하나는 한글 혼합 1건과 Roboto 숫자 5건을 연속 처리한 합계이고,
수평 표본은 독립적인 입력 1건이다.

| 비교 | 이전 p50(ms) | 최종 p50(ms) | 같은 회차의 최종/이전 비율 중앙값 |
| --- | ---: | ---: | ---: |
| 기존 배포 → 최종, 세로쓰기 6건 | 21.850500 | 8.299125 | 0.376575 |
| 재사용 전 업데이트 → 최종, 세로쓰기 6건 | 34.552709 | 7.993000 | 0.231484 |
| 기존 배포 → 최종, AppleGothic 수평 `한` | 0.942542 | 2.650917 | 2.808331 |
| 기존 배포 → 최종, AppleGothic 수평 `2026` | 1.009834 | 2.704708 | 2.681055 |

비율 중앙값은 두 p50을 나눈 값과 다르다. 세로쓰기의 반복 초기화 회귀는 해결됐지만,
개별 수평 호출의 AAT 초기화 비용 증가는 남아 있다. 폰트 기능을 끄거나 전역 캐시를
추가해 숨기지 않았으며, 전체 편집기·GPU·모든 텍스트 작업의 성능 동등성을 주장하지 않는다.
[성능 원시 표본](../../benchmarks/results/vello-large-font-performance.json)에
각 산출물·폰트·실행기의 해시와 모든 표본을 보관했다. 다음으로 재측정할 수 있다.

```sh
pnpm exec tsx scripts/benchmark-vello-large-font.mjs --baseline /tmp/vello-before/pkg --unoptimized /tmp/vello-before-reuse/pkg --candidate crates/studio-engine-vello/pkg
```

기존 배포 산출물은 `2598b5096461c874fe18b537c8fb9c5e86f428fa`, 재사용 전 업데이트는
`24e34f951ca2c70a0d2d321db07c71bec72f2e33`의 CPU pkg로 복원할 수 있다.
측정기는 서로 다른 실제 모듈과 WASM 해시를 요구하며 시스템 폰트는 복사해 배포하지 않는다.
