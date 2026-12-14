# 공개 첫 화면 성능·접근성 후속 검증 — 2026-12-14

상태: **동결 후보 검증 완료**. 아래에 명시한 커밋의 로컬 production 빌드 실험과 회귀 검증 기록이다. 이후 main에 추가된 모든 제품 변경의 성능을 이 수치로 대신 검증하지 않는다. 운영 배포 또는 실제 방문자 성능 검증 완료를 뜻하지 않는다.


## main 반영 상태와 후속 범위

핵심 제품 변경은 [#3593](https://github.com/blue45f/toonstudio/pull/3593)으로 2026-12-14 15:44:27 KST에 이미 main에 병합됐다(커밋 `3717faec54eeecf017a452ab13a842662345a90e`). 이후 확인한 main `5ce6f951c5`에는 [#3601](https://github.com/blue45f/toonstudio/pull/3601)의 홈 시연 버튼 접근성 이름을 맞춘 기본 테스트 수정도 포함된다. 후속 PR은 강화한 회귀 검사, 현재 화면에 맞춘 검증 스크립트와 이 기록만 반영하며 제품 변경을 다시 구현하지 않는다.

성능 표는 **기준 b638 → 제품 ecbd**의 동결 비교다. 검증 입력 801과 그 이후 병합될 main을 구분한다. main에는 그 뒤 홈 히어로 관측 종료·동작 효과·실사용 Web Vitals 수집 등의 변경도 있으므로 이 표를 최신 main의 재측정 결과로 표시하지 않는다. 운영 배포는 이 작업에서 실행하지 않았다.

## 주요 관측

- LCP 중앙값 2.5초 목표: **홈 달성 (2.252초) · 작품 찾기 달성 (2.099초)**.
- 중앙값 증가가 관측된 항목: 홈 LCP 2.202 → 2.252초 (+2.3%); 홈 Speed Index 3.607 → 4.286초 (+18.8%); 작품 찾기 LCP 2.046 → 2.099초 (+2.6%). 각 지표의 증감을 별도로 기록하며, 표본 3회와 공유 호스트의 변동을 함께 해석한다.

## 이전 제품의 성능 실험 — 현재 통합 검증과 분리

이전 결과를 새 통합 제품의 완료 증거로 승격하거나 새 수치로 덮어쓰지 않는다. 각 역사 실험은 전후 두 단계·경로 두 개·경로별 3회로 구성되며, 원본 LHR의 경로·시각·지표·자원 통계·benchmark와 요약을 대조하고 파일별 SHA-256을 보존했다. 과거 실험 내부의 설정·브라우저 일치와 주측정과의 표본 분리를 확인하지만, 제품과 기준이 바뀐 새 실험과 SHA·빌드·설정이 같다고 표시하지 않는다. 중앙값과 개선율은 실험별로만 계산한다.

### 이전 공유 부하 실험

당시 기준은 `f126d07d4ad3fb538760bda44f244fbd171f0967`, 제품 빌드 소스는 `4ae783ae66626d0fafeecfde4a8e6662bec3a57e`, 성능 수집 checkout은 `c9be6f1d291b717424f0d5db5ff0a66338211fc8`이다. **역사적 성능 실험만 보존하며, 이 checkout의 전체 타입 검사·전체 회귀 완료는 주장하지 않는다.** 당시 중앙값 증가: 홈 TBT 159.5 → 175.0ms (+9.7%); 작품 찾기 LCP 2.205 → 2.221초 (+0.7%); 작품 찾기 FCP 1.273 → 1.331초 (+4.5%); 작품 찾기 Speed Index 4.206 → 5.381초 (+27.9%).

| 경로 | 측정 | LCP 중앙값(초) | TBT 중앙값(ms) | Speed Index 중앙값(초) | CPU benchmark 중앙값(최소–최대) |
| --- | --- | ---: | ---: | ---: | ---: |
| 홈 | 변경 전 | 2.432 | 159.5 | 4.210 | 3048.5 (2969.0–3062.5) |
| 홈 | 변경 후 | 2.273 | 175.0 | 3.771 | 3010.5 (2987.0–3025.0) |
| 작품 찾기 | 변경 전 | 2.205 | 228.0 | 4.206 | 2984.0 (2961.5–3036.5) |
| 작품 찾기 | 변경 후 | 2.221 | 193.0 | 5.381 | 2928.5 (2898.0–2965.0) |

별도 trace·최종 스크린샷 검토에서는 후보 작품 찾기의 첫 두 실행 `lhr-1797223097253-203500.json`, `lhr-1797223129247-221333.json`에서 PWA 설치 안내 추가 요청과 최종 설치 배너가 관측됐다. 기준 세 실행과 후보 세 번째 `lhr-1797223161970-911291.json`의 최종 화면에는 배너가 없었다. 배너 없는 후보 세 번째의 Speed Index는 5.038초로 당시 기준 중앙값 4.206초보다 높았다. 동일 해시 bootstrap부터의 지연과 공유 호스트 부하도 관측되어, 배너 단독 원인이나 코드만의 인과 효과로 단정하지 않는다. 이 문단은 별도 검토의 관측이며 생성기가 이미지를 판독한 결과가 아니다.


## 기준과 중복 방지

- 이번 비교를 위해 동결한 main 기준: `b63858ecf8324e16de1fcf5580962d369e095660` ([#3591](https://github.com/blue45f/toonstudio/pull/3591)). 기준 객체와 변경 목록 확인 시각은 **2026-12-14T17:40:57.331535+09:00**이다. 이 SHA를 직접 빌드하며, 이후 main HEAD의 최신 상태를 자동으로 추적한다고 표시하지 않는다.
- 직전 검토 기준 `df29b9b198bee301aaefd0bb490a12454cf9b599`에서 동결 기준까지 [실제 Git 차이](https://github.com/blue45f/toonstudio/compare/df29b9b198bee301aaefd0bb490a12454cf9b599...b63858ecf8324e16de1fcf5580962d369e095660)는 **375파일**이다. GNB·bootstrap 등 제품 변경을 포함하므로 과거 f126 기준 artifact를 재사용하지 않는다. 전체 파일 목록을 JSON에 보존했다.
- 제품을 직접 production 빌드한 커밋은 `ecbd317c64e03f0a6862842b1e1ee00a320a4f93`이고, 브라우저·전체 타입 검사와 harness를 새로 완료하고 아래의 단위 검사 증거를 확인한 현재 HEAD는 그 후손 `801d1f69a8e04915ceb606a399a3d2a5ca64ed0c`이다. **fresh product build reused for test-only integration** 모드로 원본 제품 빌드를 그대로 측정했다. 전체 Git tree의 blob·mode를 대조한 실제 차이는 6파일: `apps/web/src/domains/marketing/ReferenceCreatorDashboard.test.tsx`, `apps/web/src/shared/components/site-header-mobile-startup.test.tsx`, `e2e/public-entry-loading.spec.ts`, `scripts/lib/public-navigation-browser-contract.mjs`, `scripts/lib/public-opening-browser-contract.mjs`, `scripts/verify-public-site-experience.mjs`. 허용한 8개 검증 경로의 기존 일반파일 내용 수정만 인정하며, 제품·설정·자산과 그 밖의 모든 blob·mode는 동일하다. 원본 build metadata를 검증 커밋으로 바꾸지 않았다. 측정 빌드 ID는 `330eea4514d4`이다. 현재 HEAD와 추적 입력의 clean 상태를 확인했으며, 과거 4ae/c9 실험의 두 테스트 차이 기록으로 이번 계약을 대신하지 않는다.
- 양 phase의 수집 전후 `index.html` SHA-256이 같고, 후보의 현재 `dist/index.html` 및 `.vite/build-meta.json`도 기록과 일치한다. 검증 범위는 기록한 두 파일이며 모든 배포 파일의 전체 digest를 검사했다고 표시하지 않는다. 과거 4ae artifact를 새 제품 증거로 사용하지 않는다. 후속 문서 커밋은 이 기록만 추가한다.
- [#3568](https://github.com/blue45f/toonstudio/pull/3568)의 홈·작품 찾기 개편, [#3573](https://github.com/blue45f/toonstudio/pull/3573)의 정지 첫 원화·명시적 재생, [#3580](https://github.com/blue45f/toonstudio/pull/3580)의 정적 첫 화면·부팅 순서·하단 레일 준비를 유지한다.
- [#3585](https://github.com/blue45f/toonstudio/pull/3585)·[#3586](https://github.com/blue45f/toonstudio/pull/3586)의 도구 분리·bootstrap/SW 캐시 변경도 기준에 포함했다.
- [#3589](https://github.com/blue45f/toonstudio/pull/3589)의 중복 geometry 제거, 프레임 병합, 같은 ink 상태 발행 생략과 폰트·StrictMode 회귀를 main 그대로 채택했다. [#3590](https://github.com/blue45f/toonstudio/pull/3590)은 직전 main과 같은 Git tree를 반영한 이력이다. 이 작업을 이번 패치가 새로 구현한 것으로 계산하지 않는다.

사용자가 제시한 [2026-12-13 #3568 로그](https://github.com/blue45f/toonstudio/actions/runs/49081511233/job/150977360069)의 홈 LCP 8.007초, 작품 찾기 13.502초와 JS/CSS/폰트 212/24/15개는 역사적 기준이다. 이후 main의 개선 효과를 이번 패치의 효과에 합산하지 않는다.

## 과거 CI 원본 — 로컬 비교와 분리

세 CI job의 홈·작품 찾기 **각 3회, 총 18개 원본 LHR**을 확인했다. 원본 추출 자료의 `configSettings` 일치 확인과 각 실행값을 JSON의 `ciHistoricalBaselines`에 보존하고, 아래 중앙값을 다시 계산했다. CI 18회는 같은 모바일 profile이지만 CI와 로컬 Mac은 실행 호스트가 다르며, CI job 사이에도 runner·부하가 고정되지 않는다. 이 표를 Mac 결과와 합산하거나 호스트 간 차이를 이번 패치의 개선 비율로 계산하지 않는다.

| CI 기준 | 경로 | LCP 중앙값(초) | TBT 중앙값(ms) | CPU benchmark 중앙값 | JS/CSS/폰트 요청 수 중앙값 | LHCI 대표 실행 LCP(초) / TBT(ms) |
| --- | --- | ---: | ---: | ---: | --- | --- |
| [#3568](https://github.com/blue45f/toonstudio/pull/3568) | 홈 | 8.007 | 477.0 | 2977.0 | 155/12/13 | 8.007 / 477.0 |
| [#3568](https://github.com/blue45f/toonstudio/pull/3568) | 작품 찾기 | 13.502 | 1366.5 | 3027.5 | 212/24/15 | 13.502 / 1366.5 |
| [#3586](https://github.com/blue45f/toonstudio/pull/3586) | 홈 | 2.111 | 335.0 | 4421.5 | 139/10/13 | 2.110 / 257.5 |
| [#3586](https://github.com/blue45f/toonstudio/pull/3586) | 작품 찾기 | 1.959 | 643.5 | 4465.0 | 187/20/15 | 1.959 / 643.5 |
| main `f126d07` | 홈 | 2.038 | 559.9 | 3034.0 | 139/10/13 | 2.036 / 542.9 |
| main `f126d07` | 작품 찾기 | 1.960 | 944.0 | 2891.5 | 187/20/15 | 1.960 / 985.5 |

마지막 열은 LHCI `median-run`으로 선택된 **한 실행**의 값이다. 그 실행의 LCP·TBT가 각 지표별 중앙값인 것은 아니다. 예를 들어 #3586 홈은 대표 실행과 중앙값이 다르다. 대표 파일명, 3회 원본 값, JS/CSS/폰트의 요청 수·전송 바이트와 재계산 중앙값을 JSON에 함께 보존했다. 요청 수는 navigation 수집 범위이며 첫 paint 이전 요청만을 뜻하지 않는다.

| CI 기준 | 실제 checkout SHA | workflow run head SHA | 원본 출처 |
| --- | --- | --- | --- |
| [#3568](https://github.com/blue45f/toonstudio/pull/3568) | `6f0c9841ca3cc5f962a6aeeb0c391557776188f6` | `836d5cd898a62f76882325ab1d411e8c10861355` | [job 150977360069](https://github.com/blue45f/toonstudio/actions/runs/49081511233/job/150977360069) · [artifact 16663357130](https://github.com/blue45f/toonstudio/actions/runs/49081511233/artifacts/16663357130) |
| [#3586](https://github.com/blue45f/toonstudio/pull/3586) | `f219aeb2820c9dff060e6a27edcf470433742a89` | `239964c00a7ac6987bd7cc6d30ba571c131fef2e` | [job 151340494618](https://github.com/blue45f/toonstudio/actions/runs/49195546071/job/151340494618) · [artifact 16710791647](https://github.com/blue45f/toonstudio/actions/runs/49195546071/artifacts/16710791647) |
| main `f126d07` | `f126d07d4ad3fb538760bda44f244fbd171f0967` | `f126d07d4ad3fb538760bda44f244fbd171f0967` | [job 151362578085](https://github.com/blue45f/toonstudio/actions/runs/49202337998/job/151362578085) · [artifact 16713756700](https://github.com/blue45f/toonstudio/actions/runs/49202337998/artifacts/16713756700) |

PR job의 실제 checkout은 테스트용 merge SHA일 수 있어 workflow run head와 다르다. 코드 식별에는 위 checkout SHA를 사용한다. 이번 후보 패치의 GitHub Actions Lighthouse 결과는 이 보고서의 증거에 없으며, 과거 job을 후보 CI 통과로 표시하지 않는다. 과거 workflow의 LCP·TBT assertion은 경고이므로 job 성공만으로 LCP 2.5초·TBT 200ms 달성을 판단하지 않는다.


## 통합한 제품 변경과 검증 보완

1. 첫 번째를 포함한 화면 아래 작품 레일을 viewport에 접근할 때 준비한다. 움직임 줄이기에서도 로딩을 지연하며, 실제 Tab·Shift+Tab 기본 이동 전에 DOM을 준비한다. 필터·더보기 요청에서는 즉시 준비하며, 같은 경계에서 한 번 `eager`로 준비한 카드는 이를 해제해도 DOM·입력값·초점을 유지한다.
2. 꺼진 주변 효과의 canvas·scene·weather 엔진과 CSS를 읽지 않는다. 설정 변경·저장소 동기화·고대비·움직임 줄이기 정책은 유지한다.
3. 홈 시연 버튼·작품 표지의 표시 문구와 접근성 이름을 일치시키고 실제 DOM 공백을 보완한다. 이미지·색상·타이포그래피·레이아웃·재생 동작을 유지한다.
4. 소재 검색을 Enter로 다시 연 직후 Escape가 배경 안내에 전달되던 경합을 입력 초점의 layout 단계 준비로 수정한다.
5. main의 밑줄 측정 최적화 위에 RTL 음수 scrollLeft 범위와 물리적 좌우 fade만 보완한다. 기존 main의 측정·폰트 최적화를 덮어쓰지 않는다.
6. #3591의 내 작업·소재 마켓·작품 찾기·커뮤니티·배우기 5축 GNB와 하위 메뉴를 유지한다. 모바일에서는 CSS로 숨겼던 PC 메뉴의 DOM 생성과 밑줄 측정을 생략하고 PC 폭으로 돌아오면 5축 메뉴·스타일·키보드 탐색을 복원한다. 컴포넌트는 정적 import이며, 이 변경의 범위는 마운트와 측정 비용이다.
7. SW 검증기는 예열 리소스의 저장·재읽기가 끝난 완료 상태를 기다리고, 오프라인 보고서의 검사 수·캐시 수·누락 목록을 함께 확인한다. 검증용 서버는 WOFF2를 올바른 MIME으로 제공한다. 이는 검증 절차의 보완이다.
8. 검증 커밋에는 첫 소재 검색의 실제 lazy import 완료 대기, jsdom ResizeObserver fixture의 설치·원상복구, RTL 가시 영역·초점·geometry 횟수의 회귀 계약을 합쳤다. cached Enter→Escape 경합 검사의 프레임 차단 조건과 제품 구현, `/create`·`/studio` 경로 회귀도 유지한다.

## 전후 측정과 환경

Lighthouse **13.6.0**. 전후 보고서의 실제 host Chrome User-Agent와 Lighthouse 설정 전체가 같고, 두 경로를 각 **3회** 측정했음을 생성기가 확인했다. 원본 LHR의 실행 시각도 해당 수집 구간과 대조했다. 실제 UA·설정·실행값은 [JSON 결과](./public-entry-loading-performance.json)에 보존했다. 두 빌드의 preview는 `127.0.0.1:4177`과 `--strictPort`를 사용한다.

수집 동안 **이 작업에서 실행한** 무거운 빌드·검사 작업을 중지한다. 다른 작업도 사용하는 Mac이므로 외부 컴파일러·공유 시스템 부하를 완전히 통제할 수 없다. 동일한 브라우저 설정이 동일한 호스트 부하까지 보장하지 않는다. 실행별 CPU benchmark와 부하 기록을 함께 보고, 관측된 차이를 코드 변경만의 인과 효과로 단정하지 않는다. phase별 환경 기록은 before-latest: 기록 있음 · after: 기록 있음이며, 개인 로컬 경로를 역할 토큰 또는 상대 파일명으로 치환한 기록을 JSON에 포함했다.

| 경로 | LCP 중앙값 | TBT 중앙값 | CLS 중앙값 | 성능 점수 중앙값 | LCP ≤2.5초 |
| --- | --- | --- | --- | --- | --- |
| 홈 | 2.202 → 2.252초 (+2.3%) | 106.0 → 64.0ms (-39.6%) | 0.00000 → 0.00000 | 96 → 96 | 달성 |
| 작품 찾기 | 2.046 → 2.099초 (+2.6%) | 273.5 → 157.0ms (-42.6%) | 0.00024 → 0.00024 | 91 → 95 | 달성 |

표는 저장된 실행값에서 **각 지표별 중앙값**을 다시 계산했다. LHCI의 `median-run` 대표 실행과는 다를 수 있다. 표시 수치만 반올림한다. TBT 200ms 기준은 **홈 달성 (64.0ms) · 작품 찾기 달성 (157.0ms)**이다. 목표에 못 미친 지표를 workflow 성공만으로 달성으로 표시하지 않는다.

### FCP·Speed Index 부표

| 경로 | FCP 중앙값 전 → 후(초) | Speed Index 중앙값 전 → 후(초) |
| --- | --- | --- |
| 홈 | 1.267 → 1.252 (-1.2%) | 3.607 → 4.286 (+18.8%) |
| 작품 찾기 | 1.264 → 1.246 (-1.4%) | 4.234 → 4.065 (-4.0%) |

FCP와 Speed Index도 같은 원본 3회에서 지표별로 따로 계산했다. LCP만으로 첫 콘텐츠 표시와 화면이 채워지는 속도를 대신 판단하지 않는다.

| 경로 | 실행 | LCP(초) | TBT(ms) | CLS | JS/CSS/폰트 요청 수 | CPU benchmark |
| --- | --- | ---: | ---: | ---: | --- | ---: |
| 홈 | 변경 전 1 | 2.350 | 99.6 | 0.00000 | 140/12/14 | 3113.0 |
| 홈 | 변경 전 2 | 2.191 | 111.5 | 0.00000 | 140/12/14 | 3095.0 |
| 홈 | 변경 전 3 | 2.202 | 106.0 | 0.00000 | 140/12/14 | 3109.5 |
| 홈 | 변경 후 1 | 2.336 | 60.5 | 0.00000 | 140/11/14 | 3106.5 |
| 홈 | 변경 후 2 | 2.249 | 68.0 | 0.00000 | 140/11/14 | 3043.0 |
| 홈 | 변경 후 3 | 2.252 | 64.0 | 0.00000 | 140/11/14 | 3101.0 |
| 작품 찾기 | 변경 전 1 | 2.199 | 287.0 | 0.00024 | 189/23/16 | 3113.5 |
| 작품 찾기 | 변경 전 2 | 1.885 | 261.0 | 0.00024 | 189/23/16 | 3099.5 |
| 작품 찾기 | 변경 전 3 | 2.046 | 273.5 | 0.00024 | 189/23/16 | 3095.5 |
| 작품 찾기 | 변경 후 1 | 2.099 | 162.0 | 0.00024 | 189/22/16 | 2988.0 |
| 작품 찾기 | 변경 후 2 | 2.169 | 150.0 | 0.00024 | 189/22/16 | 3015.5 |
| 작품 찾기 | 변경 후 3 | 2.090 | 157.0 | 0.00024 | 189/22/16 | 2967.5 |

### 자원 요청 수와 전송량의 변동 범위

| 경로 | 측정 | 자원 | 요청 수 중앙값(최소–최대) | 전송량 KiB 중앙값(최소–최대) |
| --- | --- | --- | ---: | ---: |
| 홈 | 변경 전 | JavaScript | 140 (140–140) | 682.7 (682.7–682.7) |
| 홈 | 변경 전 | CSS | 12 (12–12) | 183.7 (183.7–183.7) |
| 홈 | 변경 전 | 폰트 | 14 (14–14) | 358.0 (358.0–358.0) |
| 홈 | 변경 후 | JavaScript | 140 (140–140) | 670.1 (670.1–670.1) |
| 홈 | 변경 후 | CSS | 11 (11–11) | 181.5 (181.5–181.5) |
| 홈 | 변경 후 | 폰트 | 14 (14–14) | 358.0 (358.0–358.0) |
| 작품 찾기 | 변경 전 | JavaScript | 189 (189–189) | 801.4 (801.4–801.4) |
| 작품 찾기 | 변경 전 | CSS | 23 (23–23) | 219.1 (219.1–219.1) |
| 작품 찾기 | 변경 전 | 폰트 | 16 (16–16) | 415.3 (415.3–415.3) |
| 작품 찾기 | 변경 후 | JavaScript | 189 (189–189) | 788.7 (788.7–788.7) |
| 작품 찾기 | 변경 후 | CSS | 22 (22–22) | 216.9 (216.9–216.9) |
| 작품 찾기 | 변경 후 | 폰트 | 16 (16–16) | 415.3 (415.3–415.3) |

요청 수와 전송량은 Lighthouse `resource-summary`의 **navigation 수집 전체 범위**이며, 첫 paint 또는 LCP 이전 요청만을 뜻하지 않는다. 세 실행에서 보류 콘텐츠·글꼴 등이 준비되는 시점에 따라 요청 수가 달라질 수 있어 최소·최대도 함께 표시한다. JavaScript·CSS·폰트 각각의 중앙값은 서로 다른 실행에서 나온 값일 수 있으며, 하나의 대표 실행의 요청 묶음으로 해석하지 않는다. 전송량은 raw `transferSize`를 사용하고 표시할 때만 1 KiB=1024바이트로 환산했다. 원본 3개 값과 재계산 통계는 JSON에 보존했다. GitHub Actions의 과거 TBT와 로컬 TBT를 직접 개선 비율로 비교하지 않는다.


### 홈 Speed Index 추가 분석

최종 홈 6개 원본의 설정·실제 UA가 같고, before·after 각각 3회 모두 설치 안내 JS/CSS를 요청했으며 실제 최종 스크린샷에 같은 설치 배너가 표시됐다. 이전 실험의 배너 유무 차이는 이번 SI 증가를 설명하지 않는다. 후보 3회 중 2회의 SI가 기준 3회 전체보다 높으므로 이상치로 제외하지 않았다.

| 홈 보조 지표 중앙값 | 변경 전 | 변경 후 |
| --- | ---: | ---: |
| 저속 모바일 simulated SI | 3,606.824ms | 4,285.992ms |
| 원본 trace observed SI | 326ms | 298ms |
| 원본 trace 마지막 시각 변화 | 2,087ms | 1,878ms |
| main-thread work | 2,306.972ms | 2,051.860ms |
| script bootup | 624.500ms | 521.708ms |
| CPU benchmark | 3,109.5 | 3,101 |

원본 trace의 시각적 완료·CPU 작업은 개선됐지만 simulated SI 악화와는 다른 지표다. trace 개선을 근거로 **홈 SI +18.8%**를 취소할 수 없다. 원본 6회로 구체적 원인을 확정하지 못했고, 호스트 부하·설치 배너·모바일 헤더 중 하나를 단독 원인으로 결론짓지 않는다. 이 결과는 남은 성능 한계다. 최종 화면 구성이 같다는 관찰은 픽셀 단위 동일성을 의미하지 않는다. JSON의 `homeSpeedIndexReview`에 실행값·비교·판단 근거를 보존한다.

## 회귀 검증

- 전체 Web 타입 검사 **37,292/37,292개**. `scope=full`, `complete=true`, 진단 0개 및 완료 종료 표식을 확인했다. 검증 커밋 `801d1f69a8e04915ceb606a399a3d2a5ca64ed0c`의 최종 실행 manifest와 실제 보고서 SHA-256, harness 완료 후 보존한 사본을 대조했으며 사전·최종 fingerprint와 모든 worker의 실제 파일 coverage를 확인했다. 검사 범위·완료 요약을 JSON에 보존한다.
- API 타입 검사 종료 코드 0.
- 관련 Vitest **260개**, **20개 파일**, 1회 실행의 전체 통과 요약과 종료 코드를 확인했다. 횟수는 ANSI를 제거한 최종 로그에서 계산했다. 원래 실행 커밋은 `862550f77beda35ff17613a6be7d4b4f9d913a0c`, 시작 시각은 `2026-12-14T06:09:56.826444+00:00`이다. 이후 현재 검증 커밋까지 전체 Git tree의 유일한 차이가 기존 `e2e/public-entry-loading.spec.ts`의 `100644` 내용 수정뿐임을 확인했다. 제품·단위 검사·설정 입력의 blob·mode가 동일하여 원래 완료 로그를 재사용했고, 현재 검증 커밋에서 단위 검사를 다시 실행한 것으로 표시하지 않는다.
- production 브라우저 **32개** 통과. 기존 a11y smoke **24개**와 새 공개 진입 **8개**의 개별 통과 결과와 최종 합계가 일치한다.
- 별도 상호작용 브라우저 **13개** 통과. 결과의 `ok=true`, 개별 결과·합계, page/static 오류 0개, 실제 제품 빌드 SHA·ID 및 `INTERACTION_BROWSER_EXIT=0`을 함께 확인했다. 모바일↔PC 메뉴 복원과 공개 페이지에서의 주변 효과 전환을 포함한다. 설정 화면은 작업 집중 정책에 따라 전역 배경을 그리지 않으므로, 해당 설정의 전파는 별도 공개 페이지에서 확인한다.
- 새 검사는 375·390·1440px, 한국어·영어, light·dark·contrast, 움직임 줄이기·일반 motion을 포함한다. 세 시연 버튼을 각각 화면에 노출해 label-content-name-mismatch와 color-contrast를 검사한다. 첫 Shift+Tab 진입·Tab 순서·스크롤 준비·확장 중 초점을 검사한다.
- 두 production 빌드 및 `bundle-final.log`와 `harness-final.log`에 기록된 검증의 완료 종료 코드가 모두 0이다. 단위·브라우저·상호작용·타입·bundle 로그와 전체 Web 타입 보고서 7개는 완료 manifest의 SHA-256과 일치하며, harness 로그도 같은 완료 기록의 별도 SHA-256과 대조했다. 단위 로그의 실제 실행 커밋과 재사용 여부는 위에 별도로 기록했다. 로그에 없는 별도 gate의 실행 완료는 주장하지 않는다.


### 추가 브라우저·오프라인 검증과 실패 이력

- 전체 공개 사이트 검증 **110/110 통과**. 현재 5축 메뉴의 커뮤니티 라벨·활성 링크, 메뉴의 마지막 키보드 순환 링크(`/studio/support`), 모바일·태블릿·PC 공개 흐름과 오프라인 안내를 실제 production preview에서 검사했다.
- Service Worker **30/30 통과**. 편집기 리소스 **997개 검사·997개 캐시·누락 0개**, 오프라인 전송량 0바이트, uncaught page error 0개를 확인했다. 500/503/timeout 복구, 403/404 유지, 대기 업데이트의 명시적 적용도 포함한다.
- 별도 상호작용 13개는 page/static 오류 0개이지만 **API fallback/unavailable 관찰 55건**이 있다. 로컬 preview의 guest·catalog·서비스 대체 응답이며 실인증 백엔드 검증 완료를 뜻하지 않는다.
- production 32개 검사 최초 실행에서는 **31개 통과·1개 실패**였다. 1440px·한국어·고대비·움직임 줄이기에서 첫 시연 버튼의 노출 비율 0.833이 기존 0.9 기준에 못 미쳤다. 기존 글꼴·프레임·유한 애니메이션 준비 대기를 노출 검사 앞으로 옮기고 native scroll을 다시 적용했다. 비율 90%, timeout, 제품 CSS와 검사 조합은 그대로 유지했다.
- 진단용 두 context에서 세 버튼의 노출 비율은 모두 1.0이었고 최초 실패는 재현되지 않았다. 따라서 특정 제품 원인을 고쳤다고 단정하지 않는다. 준비 순서 수정 뒤 전체 **32/32**를 새로 실행해 통과했다. 최초 실패 로그·수정 커밋·최종 로그를 함께 보존하며 최종 통과만으로 이력을 덮어쓰지 않는다.

### 동결 기준과 같은 tree의 추가 CI 로그

[#3591 CI job 151402998534](https://github.com/blue45f/toonstudio/actions/runs/49214913819/job/151402998534)의 실제 checkout `25356006f3b08c9092cc88bd3457984128a2592c`는 기준 main b638과 전체 tree `3a08d602c0e443ee50c977d2042e26e7f111b646`가 같다. 기존 출력 로그의 반올림 값으로 재계산한 중앙값은 다음과 같다.

| 경로 | LCP 중앙값 | TBT 중앙값 | JS/CSS/폰트 요청 |
| --- | ---: | ---: | --- |
| 홈 | 2.121초 | 867ms | 140/12/14 |
| 작품 찾기 | 1.965초 | 1,744ms | 189/23/15 |

이 보충 로그는 timing 1ms·CLS 소수점 4자리 정밀도다. 해당 run의 원본 LHR 설정·실제 UA는 별도로 회수하지 못했으며, 앞의 원본 18회와 같은 정밀도의 증거로 표시하지 않는다. 작품 찾기 LHCI 대표 실행 LCP 약 2.567초는 지표별 중앙값 1.965초와 다르다. CI TBT가 여전히 200ms를 넘는다는 사실과 로컬 후보 TBT 157ms를 함께 기록하며, 서로 다른 호스트 사이 개선율은 계산하지 않는다.

## 재현

동결 기준 `b63858ecf8324e16de1fcf5580962d369e095660`와 제품 커밋 `ecbd317c64e03f0a6862842b1e1ee00a320a4f93`를 각각 독립 clone/worktree에서 직접 production 빌드하고 같은 Chrome·의존성·환경을 사용한다. 후보 제품 빌드 입력은 `ecbd317c64e03f0a6862842b1e1ee00a320a4f93`, 새 브라우저·전체 타입·harness 입력은 `801d1f69a8e04915ceb606a399a3d2a5ca64ed0c`이다. 제품 커밋을 직접 빌드한 뒤 허용된 검증 파일만 후손에 통합하고 원본 dist를 유지한다. 전체 tree의 blob·mode 및 ancestry가 이 계약을 만족하지 않으면 새 제품 빌드와 재측정이 필요하다. 양 phase에서 측정 전후 HEAD·추적 입력의 clean 상태·실제 빌드 metadata·index digest를 기록한다. 과거 4ae 빌드나 과거 회귀 로그로 현재 실행을 대신하지 않는다. 아래 JSON을 저장소 루트의 임시 파일 `lighthouserc.public-loading.json`으로 저장한다. 원래 assertion과 아래 실제 profile을 유지하며 preview 포트 4177을 고정한다. 수집 동안 이 작업의 타입 검사·빌드·다른 브라우저 검사를 병행하지 않고 외부 부하를 기록한다. b638의 early PWA install-prompt capture를 유지하며 설치 배너를 숨기거나 브라우저 조건을 바꾸어 수치를 맞추지 않는다.

~~~json
{
  "ci": {
    "assert": {
      "assertions": {
        "categories:performance": [
          "warn",
          {
            "aggregationMethod": "median-run",
            "minScore": 0.9
          }
        ],
        "cumulative-layout-shift": [
          "warn",
          {
            "aggregationMethod": "median-run",
            "maxNumericValue": 0.1
          }
        ],
        "largest-contentful-paint": [
          "warn",
          {
            "aggregationMethod": "median-run",
            "maxNumericValue": 2500
          }
        ],
        "total-blocking-time": [
          "warn",
          {
            "aggregationMethod": "median-run",
            "maxNumericValue": 200
          }
        ]
      }
    },
    "collect": {
      "numberOfRuns": 3,
      "settings": {
        "chromeFlags": "--no-sandbox --disable-dev-shm-usage",
        "formFactor": "mobile",
        "screenEmulation": {
          "mobile": true,
          "width": 412,
          "height": 823,
          "deviceScaleFactor": 1.75,
          "disabled": false
        },
        "throttling": {
          "rttMs": 150,
          "throughputKbps": 1638.4,
          "requestLatencyMs": 562.5,
          "downloadThroughputKbps": 1474.5600000000002,
          "uploadThroughputKbps": 675,
          "cpuSlowdownMultiplier": 4
        },
        "throttlingMethod": "simulate",
        "emulatedUserAgent": "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36",
        "locale": "en-US",
        "disableStorageReset": false
      },
      "startServerCommand": "pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port 4177 --strictPort",
      "startServerReadyPattern": "Local",
      "startServerReadyTimeout": 60000,
      "url": [
        "http://127.0.0.1:4177/",
        "http://127.0.0.1:4177/discover"
      ]
    },
    "upload": {
      "target": "filesystem",
      "outputDir": ".lighthouseci"
    }
  }
}
~~~

~~~sh
CI=1 pnpm run build:bundle
CI=1 CHROME_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' pnpm exec lhci autorun --config=lighthouserc.public-loading.json
CI=1 TOONSTUDIO_E2E_PREVIEW=1 PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test e2e/a11y-smoke.spec.ts e2e/public-entry-loading.spec.ts --workers=1
pnpm run typecheck
pnpm run harness:verify --pre-push
~~~

순서대로 실행한다. 다른 preview가 포트를 차지하면 strictPort 오류를 해결한 뒤 진행한다. 재현용 임시 설정은 제품 소스에 커밋할 필요가 없다. 배포 명령은 포함하지 않는다.

## 해석 범위

- 로컬 production 빌드의 simulated 모바일 실험이다. 실제 저사양 단말·방문자 p75·운영 CDN/네트워크에서 LCP 2.5초 이하를 보증하지 않는다.
- 공유 Mac의 외부 부하와 3회 표본으로 생기는 불확실성이 남는다. 효과의 방향과 크기를 판단할 때 개별 실행·benchmark·환경 기록을 함께 사용해야 한다.
- 로컬 preview는 운영 API에 연결하지 않는 구성이다. 정적 catalog fallback과 API 오류가 측정에 포함될 수 있다. 각 실행의 failedAudits 등 기록을 JSON에 보존한다. 별도 E2E의 API fixture 결과는 성능 수치와 혼합하지 않는다.
- 접근성 점수만으로 표시 문구·이름 일치를 입증하지 않는다. 해당 axe 규칙과 실제 DOM·키보드 검사를 별도로 실행했다.
- 운영 배포·데이터 변경 및 실제 방문자 성능 검증을 이 보고서의 완료 범위에 포함하지 않는다.

## main 5ce 통합 후 별도 측정·검증

확인 시각 **2026-12-14T19:09:31.167846+09:00**. 새 제품 빌드·검증 입력은 `567ec9ee7d1e7d156a10a6f8b3508716a09507d9`, 대조한 main은 `5ce6f951c560f62d52f5c09eef905ab6f1211e52`다. 전체 Git tree의 blob·mode 차이는 기존 검증 파일 8개와 보고서 2개뿐이며 제품·설정·자산은 같다. 원본 build gitSha는 `567ec9ee7d1e7d156a10a6f8b3508716a09507d9`, build ID는 `a1fa5838783e`다.

이 절은 해당 main 제품을 새로 빌드한 **독립된 단일 후보 측정**이다. 짝이 되는 기준 측정이 없어 패치 개선율을 계산하지 않는다. 앞의 **b638 → ecbd** 원본·통계·커밋과 **홈 SI +18.8%** 한계는 그대로 보존하며, 새 수치로 과거 결과를 덮어쓰지 않는다. 이후 바뀌는 main까지 이 수치로 검증했다고 주장하지 않는다.

Lighthouse **13.6.0** simulated 모바일로 경로별 3회, 총 6회 측정했다. 여섯 원본의 설정·버전·실제 host Chrome UA, 실행 구간, raw SHA-256, 지표·자원·benchmark와 요약의 일치를 확인했다. 현재 dist의 index와 metadata도 수집 전후 기록과 일치한다.

| 경로 | LCP 중앙값(초) | TBT 중앙값(ms) | Speed Index 중앙값(초) | LCP ≤2.5초 | TBT ≤200ms |
| --- | ---: | ---: | ---: | --- | --- |
| 홈 | 2.323 | 92.5 | 3.880 | 달성 | 달성 |
| 작품 찾기 | 1.886 | 189.5 | 4.225 | 달성 | 달성 |

| 실행 | LCP(초) | TBT(ms) | Speed Index(초) | CPU benchmark |
| --- | ---: | ---: | ---: | ---: |
| 홈 1 | 2.323 | 106.0 | 3.726 | 3000.0 |
| 홈 2 | 2.337 | 61.5 | 3.880 | 3054.5 |
| 홈 3 | 2.253 | 92.5 | 4.341 | 3121.5 |
| 작품 찾기 1 | 1.886 | 1315.3 | 4.608 | 3036.5 |
| 작품 찾기 2 | 1.874 | 189.5 | 4.217 | 2971.0 |
| 작품 찾기 3 | 2.123 | 184.0 | 4.225 | 3108.5 |

홈: TBT 200ms 초과 **0/3회**, 최대 **106.0ms**.
작품 찾기: TBT 200ms 초과 **1/3회**, 최대 **1,315.3ms**. 중앙값이 200ms 이하이더라도 모든 회차가 200ms 이하였다는 뜻은 아니다. 여섯 회차를 모두 포함했으며 높은 값을 제외하지 않았다. 이 분산의 원인은 단정하지 않는다.

이번 커밋에서 단위 **374개 / 24파일**, production 브라우저 **32개**(a11y smoke 24·공개 진입 8), 별도 상호작용 **13개**를 새로 실행해 통과했다. 상호작용의 page/static 오류는 0개, API fallback/unavailable 관찰은 **55건**이며 실인증 운영 백엔드 검증을 뜻하지 않는다.

전체 Web 타입은 **37,314/37,314개**, `scope=full`·`complete=true`·진단 0개다. 현재 root 보고서와 최종 snapshot의 hash, 사전·최종 fingerprint, 중복·누락 없는 worker coverage를 확인했다. build·unit·browser·interaction·Lighthouse·bundle·정상 `harness:verify --pre-push` 일곱 단계의 실제 `EXIT_CODE=0`과 최종 manifest·HEAD·clean 상태를 확인했다.

앞 절의 단위 260개 재사용 및 공개 사이트 110개·SW 30개는 ecbd 실험의 기록으로 남기며 이번 실행 횟수에 합산하지 않는다. 원본 해시·설정·6회 실행값과 완료 증거는 JSON의 `latestMainIntegration`에 별도로 담았다. 공유 호스트의 simulated 실험이므로 실제 방문자 p75·운영 CDN 성능을 보증하지 않는다. 이 검증 절차에는 운영 배포를 포함하지 않는다.


### 작품 찾기 TBT가 길었던 실행의 원본 검토

위 새 통합본의 첫 작품 찾기 실행에는 Lighthouse가 `Unattributable`로 표시한 **1,685ms 작업**이 보고됐다. 다음 두 실행의 최대 보고 작업은 132ms와 131ms다. 첫 실행의 main-thread `Other`는 2,350.716ms로 나머지 702.512ms·758.004ms보다 컸지만, Script Evaluation과 Style & Layout 전반이 더 커진 양상은 아니었다.

이 값은 **simulate 모드의 Lighthouse 작업 시계**에 속한다. 무제한 환경에서 같은 길이의 실제 정지를 관측했다고 표현하거나 원본 네트워크 시각과 직접 겹쳐 해석하지 않는다. 이 작업에는 특정 스크립트 URL·콜스택이 없으므로 제품 코드, 브라우저 내부 작업 또는 공유 호스트 영향 중 무엇이 원인인지는 확정하지 못했다. 첫 TBT 1,315.3ms를 그대로 남기며, 낮은 중앙값을 근거로 응답성 변동이 모두 해결됐다고 표시하지 않는다.
