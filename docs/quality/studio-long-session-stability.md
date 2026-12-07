# Studio 장시간 작화 안정성 검증

상태: `current` · 기준일: 2026-12-07

이 문서는 장시간 검사의 실행 방법과 증거 범위를 정의한다. 검사 도구를 추가하거나
짧은 회귀 검사를 통과했다는 사실을 300분 실측 통과로 기록하지 않는다. UI·UX 검수
점수와 장시간 작화 안정성 판정은 각각의 근거를 보관한다.

## 검증 범위

| 검사 | 확인하는 동작 | 별도 검증이 필요한 범위 |
| --- | --- | --- |
| 같은 페이지 300분 | 획 수락, 브러시 전환, history, 오류, 메모리, 필수 화면 증거 | 실제 작업자의 모든 도구 조합과 원고 크기 |
| 같은 원고의 저장·재열기 | 소크 종료 원고의 로컬 저장과 같은 브라우저 context에서의 reload 복구 | OS 강제 종료, 물리 저장장치 장애, 서버·클라우드 저장 |
| 처음·끝의 지연 회귀 | 같은 입력·브러시·경로·원고 상태에서 pointermove 관측부터 다음 RAF까지의 p95·p99 | 물리 펜 접촉부터 화면 표시, 실제 잉크 표시 완료, append 완료 |
| 모바일 화면 프로필 | Chromium의 화면 크기·UA·합성 touch 입력 | 실제 Safari, iPad·Apple Pencil, Android WebView·열화·배터리 |

검사는 생산 빌드의 `/studio/canvas`와 실제 UI 입력을 사용한다. 인증 세션은
guest 경계로 고정되므로 인증된 계정의 API·DB 저장이나 협업 서버의 내구성으로
해석하지 않는다. 보고서의 `physicalDeviceCertified: false`를 유지한다.

## 두 가지 작업 부하

- `bounded-churn`: 원고를 제한된 상태로 되돌리며 Undo/Redo와 메모리 유지량을
  검사한다. 처음·끝의 같은 조건 지연 회귀 판정은 이 모드에서만 허용한다.
- `accumulate`: 같은 원고에 획과 history를 누적한다. 원고 증가를 보존하며
  저장·복구와 입력 지연 표본을 확인한다. 원고 규모가 달라지는 효과를 시간 경과에
  따른 동일 부하의 지연 악화로 판정하지 않는다.

기존 기본 간격은 한 cycle당 약 30초이며 paint 브러시 중심이다. 장시간 페이지
유지와 실제 빠른 연속 작화의 처리량은 같은 주장이 아니다. 지우개·레이어·필터·
3D·페이지 전환을 포함한 실물 장치의 혼합 작업은 수행한 조작과 실패를 별도 기록한다.

## 실행 전 확인

저장소 루트에서 실행한다. `AGENTS.md`의 권한·검증 규칙을 적용하며 검사 실행은
웹·API 운영 배포를 수행하지 않는다. 데이터가 없는 전용 테스트 context와 출력
디렉터리를 사용한다. 실행자는 대상 SHA, 선택한 환경과 예상 실행 시간을 확인한다.

1. `git status --short --branch`로 깨끗한 소스를 확인한다. 실행 도중 소스를 바꾸지 않는다.
2. 저장소가 지정한 Node·pnpm과 lockfile로 의존성을 설치한다.
3. `pnpm run build:bundle`로 생산 빌드를 만든다. `dist/.vite/build-meta.json`의
   전체 Git SHA와 buildId가 현재 소스와 일치해야 한다.
4. Playwright Chromium을 준비한다. 같은 출력 디렉터리를 두 실행에서 재사용하지 않는다.
5. 짧은 사전 검사에서 도구·입력·저장·지연 계측이 실제로 동작하는지 확인한다.

수동 300분 Actions 검사는 같은 설정의 3분 사전 검사와 시각 분석을 먼저 실행한다.
사전 검사는 별도 페이지이며 300분 본 검사 시간에 합산하지 않는다. 사전 검사 실패 시
본 검사를 시작하지 않고 원본 증거를 보존한다.

## 권장 수동 실행

GitHub Actions의 기존 `Studio 5h stability soak`를 사용한다. 기본 runner와 다섯
환경의 matrix를 유지하고 새 정기 작업이나 유료 runner를 추가하지 않는다.

```bash
gh workflow run studio-five-hour-soak.yml --ref main \
  -f minutes=300 \
  -f profile=desktop \
  -f workload=bounded-churn \
  -f input=pen \
  -f verify_persistence=true \
  -f measure_pointer_latency=true \
  -f check_latency_regression=true \
  -f diagnostic=false
```

위 명령은 실제 원격 검사를 시작한다. 선택한 ref의 실행 `head_sha`와 보고서의
`sourceCommit`을 확인해 결과를 특정 빌드에 연결한다. 이후 main이 바뀌면 새 main의
통과로 옮겨 적지 않는다.

누적 원고는 별도 실행한다.

```bash
gh workflow run studio-five-hour-soak.yml --ref main \
  -f minutes=300 \
  -f profile=desktop \
  -f workload=accumulate \
  -f input=pen \
  -f verify_persistence=true \
  -f measure_pointer_latency=true \
  -f check_latency_regression=false \
  -f diagnostic=false
```

수동 실행의 concurrency key는 run ID를 포함하므로 두 실행이 서로 취소되지 않는다.
정기 검사는 기존 ref별 중복 취소를 유지한다. 정기 기본값은 300분·다섯 환경·
`bounded-churn`이며 저장·재열기, 입력 지연 계측과 지연 회귀를 모두 켠다.

| 입력 | 일반 수동 기본값 | 정기 기본값 | 제약 |
| --- | --- | --- | --- |
| `verify_persistence` | `true` | `true` | 진단 모드에서는 `false` |
| `measure_pointer_latency` | `false` | `true` | 지연 회귀를 요청하면 `true` 필요 |
| `check_latency_regression` | `false` | `true` | `bounded-churn`과 입력 계측 필요 |
| `diagnostic` | `false` | `false` | `true`이면 1~3분만 가능 |
| `sample_heap_per_stroke` | `0` | `0` | 매 획 GC는 원인 조사용 |

잘못된 boolean 값, 누적 모드의 동일 부하 회귀 요청, 계측 없는 회귀 요청은 빌드 전에
거부한다. GitHub.com의 현재 수동 입력 한도는 25개이며 이 workflow는 기존 입력을
유지하고 두 개를 추가한다. [공식 workflow 문법](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_dispatchinputs)을 기준으로 검사한다.

## 로컬 생산 미리보기에서 짧게 확인

```bash
TOONSPECTRUM_SOAK_MINUTES=3 \
TOONSPECTRUM_SOAK_PROFILE=desktop \
TOONSPECTRUM_SOAK_INPUT=pen \
TOONSPECTRUM_SOAK_WORKLOAD=bounded-churn \
TOONSPECTRUM_SOAK_VERIFY_PERSISTENCE=1 \
TOONSPECTRUM_SOAK_MEASURE_POINTER_LATENCY=1 \
TOONSPECTRUM_SOAK_CHECK_LATENCY_REGRESSION=1 \
TOONSPECTRUM_SOAK_STOP_ON_FAILURE=1 \
TOONSPECTRUM_SOAK_OUT=artifacts/stability/desktop-pen-preflight \
pnpm exec tsx scripts/verify-studio-five-hour-soak.mts

TOONSPECTRUM_SOAK_OUT=artifacts/stability/desktop-pen-preflight \
pnpm exec tsx scripts/analyze-studio-five-hour-visual.mts
```

본 검사는 `TOONSPECTRUM_SOAK_MINUTES=300`과 새로운 출력 경로로 실행한다.
workflow가 허용하는 최대 시간은 300분이다. 480분·24시간 등의 다른 인증 이름을
붙이거나 여러 짧은 실행 시간을 합산하지 않는다.

CPU·GPU 원인 조사 실행은 수락 검사와 분리한다.

```bash
gh workflow run studio-five-hour-soak.yml --ref main \
  -f minutes=3 \
  -f profile=desktop-webgpu \
  -f diagnostic=true \
  -f verify_persistence=false \
  -f check_latency_regression=false \
  -f latency_baseline=false
```

`diagnostic=true`는 제품 동작이 정상이어도 수락 통과가 아니다. 일반 수동 입력의
`verify_persistence` 기본값이 `true`이므로 진단 요청에는 위와 같이 `false`를 명시한다.

## 통과 판정과 증거

일반 장시간 수락에는 다음 조건을 함께 요구한다.

- runner와 시각 분석이 각각 exit 0이며 `status=pass`, `ok=true`,
  `acceptance.fiveHourProofComplete=true`다. 저장·복구와 동일 조건 지연 회귀까지
  포함한 종합 판정은 `acceptance.longSessionStabilityProofComplete=true`를 요구한다.
- 빌드·준비 시간을 제외한 같은 편집 페이지의 실제 시간이 300분 이상이다.
- initial·10~290분·final의 31개 메모리 체크포인트와 10~290분·final의 30개
  PNG가 있다. 예정/관측 시각·파일 SHA-256·소스/빌드 식별자가 일치한다.
- 실제 획 수락·history 진행 증거가 있고 입력 누락·거절, 허용되지 않은 runtime/GPU
  오류와 drawing-longtask 실패가 없다.
- 요청한 저장·재열기와 지연 회귀의 증거가 모두 완료됐고 내용 불일치·성능 악화가 없다.

원고 복구 단계는 연속 작화의 최종 증거를 먼저 확정한 뒤 진행한다. 재열기에 쓰인
별도 페이지 epoch나 복구 시간이 앞선 연속 세션의 시간·메모리·지연 표본을 대체하지
않아야 한다. 저장된 내용으로 복구하며 테스트가 그림을 다시 써 넣어 성공시키지 않는다.

복구에서는 실제 JSON 백업의 전체 프로젝트 필드를 비교하며 최상위 `savedAt`만
비교에서 제외한다. 모든 페이지·숨긴 레이어·그룹과 master를 보존하고, 로컬 저장소의
페이지·master가 실제 편집기 백업과 일치해야 한다. 마지막 획의 수락·ID·저장 시각을
검사한다. PNG는 현재 화면의 artwork crop이며 전체 다중 페이지 내보내기가 아니다.
실제 픽셀의 비어 있지 않음을 확인하고 디코딩한 픽셀 차이를 허용 오차 0으로 비교한다.

지연 회귀는 처음·끝의 원시 move 표본을 모아 p95·p99를 계산한다. 획별 p95를 다시
평균내지 않는다. 같은 session·page epoch·문서 URL·입력 종류·브러시·경로·원고 상태와
각 구간의 서로 다른 수락 획 4개 이상·유효 move 112개 이상을 요구한다. baseline은
준비 시간 `min(10분, 요청 시간÷4)`가 지난 뒤, terminal은 요청한 전체 시간이 지난 뒤 같은 페이지에서
수집한다. p95 또는 p99가 baseline의 1.2배를 넘으면 지연 회귀로 실패한다. 이는
프로젝트의 상대 악화 정책이며 물리 펜 지연의 보편적 합격 기준이 아니다.
0ms 기준선이나 빠진 마지막 표본은 정상값으로 대체하지 않는다.
해당 값은 다음 RAF callback까지의 관측이며 실제 잉크 표시 완료를 뜻하지 않는다.

기존 메모리 한도와 50ms drawing-longtask 정책은 유지한다. 누적 원고의 정상적인
성장과 정리가 실패한 retained memory를 함께 비교해 원인을 분류한다. 지원되지 않는
계측이나 증거 누락은 `incomplete`로 판정한다. 짧은 실행은 자체 검사에 통과하더라도
5시간 증명이 아니며, 취소된 실행의 남은 `running` 보고서도 완료로 인정하지 않는다.

## 실패 처리와 운영 연결

첫 실패의 원고·report·PNG·원시 표본을 보존한다. 실패한 측정을 재시도로 지워
최종 통과만 남기지 않는다. 제품 오류, 검사기 오류, 환경 미지원의 원인을 구분하고
재검증은 새 출력 경로와 해당 수정 SHA로 수행한다. CI 실패를 숨기려고 기준을
완화하거나 검사·artifact 단계를 건너뛰지 않는다.

검사 코드 병합은 서비스 배포와 별도로 기록한다. 실제 웹·API 변경이 포함된 배포는
루트 `AGENTS.md`와 승인된 운영 매니페스트의 SHA·필수 CI·스모크·롤백 절차를 따른다.
검사 자체는 사용자 원고나 운영 DB를 변경하지 않으며 검사 실패 때문에 운영 배포를
자동 실행하지 않는다.

실물 펜, 원고 크기별 혼합 작화, 강제 프로세스 종료, 네트워크 단절 중 인증된 서버
저장과 재연결은 이 검사만으로 완료 처리하지 않는다. 실제 장치·OS·브라우저·입력 도구,
수행 시간·원고 조건과 결과를 추가한 뒤 해당 범위의 수락을 판단한다.

## 구현 근거

- [5시간 실행기](../../scripts/verify-studio-five-hour-soak.mts)
- [완료 증거 판정](../../scripts/lib/studio-soak-evidence.ts)
- [같은 원고의 저장·복구 판정](../../scripts/lib/studio-soak-persistence.ts)
- [입력 지연 관측](../../scripts/lib/studio-soak-pointer-latency.ts)
- [같은 조건의 지연 회귀 판정](../../scripts/lib/studio-soak-latency-regression.ts)
- [메모리 정책](../../scripts/lib/studio-memory-growth-policy.mjs)
- [시각 분석](../../scripts/analyze-studio-five-hour-visual.mts)
- [workflow 입력 검증](../../scripts/studio-soak-workflow-plan.mjs)
- [Actions workflow](../../.github/workflows/studio-five-hour-soak.yml)
- [기존 입력·소크 수락 기록](studio-pointer-and-soak-acceptance-20260923.md)
