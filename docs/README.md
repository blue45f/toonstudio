# ToonStudio 문서 안내

- 상태: **현재 문서 체계**
- 최종 갱신: **2026-12-19**
- 저장소 탐색 카탈로그: [`docs/engineering/repo-scripts-and-configs-guide.md`](engineering/repo-scripts-and-configs-guide.md) · [`config/README.md`](../config/README.md) ([`config-catalog.json`](../config/config-catalog.json)) · [`scripts/README.md`](../scripts/README.md) ([`script-catalog.json`](../scripts/script-catalog.json))

## 문서 권위 순서

```text
소스·테스트·manifest
  > 기계 원장과 ratchet
  > 현재 아키텍처 문서
  > 승인된 ADR
  > 역사적 보고서·감사·벤치마크
  > OpenWiki 탐색 문서
```

문서가 소스와 다르면 소스를 우선하고 문서를 즉시 갱신한다.

### Blender 웹 모델링·UV·재질 구현 계약

- [Blender 동작 분석과 웹 모델링 구현 계약](studio/blender-native-modifier-contracts.md) — 원본 프로그램 화면 연결과 웹 메시 기능 구현 경계
- [UV 분석 및 구현 계약](studio/blender-native-uv-contracts.md) — 면 코너 UV·아일랜드 편집과 GLB 전달 (`migration`)
- [웹 UV 정리 계약](studio/blender-native-uv-pack-contracts.md) — UV 아일랜드 단일 타일 정리 후속 구현 (`migration`)
- [웹 모델 가져오기 계약](studio/blender-native-editable-import-contracts.md) — 설치 없는 GLB·OBJ·VRM 편집 메시 등록 경로
- [웹 툰 재질 계약](studio/blender-native-toon-material-contracts.md) — 슬롯별 툰 재질 저장·렌더·GLB·BG3D 미완성 경계

## 디렉터리 분류

| 경로 | 성격 | 현재 사실의 권위 여부 |
| --- | --- | --- |
| `docs/architecture/` | 현재 구조, 목표 구조, 장기 설계 | 현재 표시 문서만 권위 있음 |
| `docs/adr/` | 결정 시점의 맥락과 선택 | 결정 기록으로 권위 있음 |
| `docs/operations/`, `DEPLOY.md` | 현행 운영·배포 정본 정책과 런북 (`infrastructure-map.md`, `ai-deployment-quickstart.md` 등) | 현재 표시 문서만 권위 있음 |
| `docs/engineering/` | 코드 구조·번들 경계 등 개발 패턴과 가드레일 해설 | 현재 표시 문서만 권위 있음(가드레일 규칙의 권위는 스크립트와 기준선) |
| `docs/tech/` | IT 개발자·기획자용 차세대 웹 엔지니어링 기술 백서 (Remotion·WebGPU·WASM·AI 하네스·멀티디바이스·차세대 Chrome API) | 개별 문서 상단 상태 표기 우선(`current`/`target` 분리) |
| `docs/ir/` | IR 피치덱·홍보·제휴 차별화 브리프 및 제품 기술 현황 정본 | 개별 문서 상단 상태 표기 우선(`current`/`target` 분리) |
| `docs/engines/` | 엔진 역할·핀·품질 계약 | 생성 원장과 현재 표시 문서 우선 |
| `docs/features/` | 기능별 현재 구현·정책 (접근성 1단계, Claude AI 보조, 잠재 안료 혼합, 필터 갤러리 등) | 현재 표시 문서만 권위 있음 |
| `docs/asset-provenance/` | UI 폰트·3D/2D 에셋 출처·라이선스 원장([`asset-inventory.md`](asset-provenance/asset-inventory.md) 포함) | 출처·권리 원장으로 관리(정책 개정 대기 항목은 본문 명시) |
| `docs/studio/` | Studio 설계·제작 계약 (Blender 웹 모델링·UV·재질 계약 등) | 개별 문서 상단 상태 표기 우선, 현재 표시 문서만 권위 있음 |
| `docs/design/` | UX·디자인 기반과 분석 (2026-09 기반 문서와 2026-10/11 분석 포함) | 혼합 — 분석 시점의 기록, 현재 표시 문서만 권위 있음 |
| `docs/qa/` | 반복 검증 절차와 시점별 QA 기록. 테스트 구현은 실제 소스 옆과 `e2e/`에서 확인 | 현행 절차와 날짜가 붙은 증거를 구분 |
| `docs/archive/` | 완료된 백로그·과거 운영 사고/QA·시효 만료 계획서 아카이브([`archive/README.md`](archive/README.md)) | **역사 자료** — 현재 사실을 주장하지 않음 |
| `docs/reports/`, `docs/evidence/` | 특정 commit·실험·라이선스 감사의 증거 | 해당 시점의 증거이며 현재 구조 문서가 아님 |
| `docs/candidates/`, `docs/benchmarks/`, `tests/benchmarks/` | 엔진 후보 비교 방법과 측정 결과 | 측정 조건 안에서만 유효(역사 자료) |
| `docs/rewrite/`, `docs/quality/`, `docs/maintenance/` | 과거 재구성 감사·품질 수용·복구 기록 | 역사 자료 |
| `docs/technology/` | 공유 엔지니어링 기록·플레이북 | 참고 자료 — 현재 구조 문서가 아님 |
| `docs/launch-loop/` | 자율 출시 검증 루프 원장(`scripts/launch-loop-runner.sh` 연동) | 루프 작업 원장 |
| `openwiki/` | 빠른 탐색과 설명 | 보조 문서 |

### `docs/` 루트 문서 구성 (`docs/*.md`, 199개)

`docs/` 최상위에 놓인 문서는 기존 링크·테스트·감사 증거 호환성을 위해 경로를 유지하며 접두사별 역할로 구분한다.

| 접두사 / 유형 | 문서 수 | 성격 및 탐색 경로 |
| --- | ---: | --- |
| 대문자 정책·운영 문서 (`FREE_INFRASTRUCTURE.md`, `AUDIO-ASSETS.md`, `BACKEND_CAPABILITY_DISTRIBUTION.md`, `SECURITY_ADVISORY_EXCEPTIONS.md`, `COMPLIANCE.md` 등) | 10 | 현행 저장소 정책·자산·보안 예외 안내(상단 상태 표기 우선) |
| `studio-*.md` | 123 | Studio 엔진·브러시·3D·협업·벤치마크 및 통합 기록(신규 정본은 `docs/studio/` 또는 `docs/architecture/`에 작성) |
| `creator-*.md` · `webtoon-*.md` | 15 | 크리에이터 허브·워크스페이스·웹툰 제작 워크플로 설계 및 벤치마크 기록 |
| 기타 주제 문서 (`ranking-architecture.md`, `competitor-analysis.md`, `supporter-center.md` 등) | 51 | 도메인별 기능 설계·검토·참고 문서(신규 문서는 성격에 맞는 `docs/<카테고리>/` 하위에 생성) |

## 로컬 검증 경로 선택

비슷한 이름의 풀스택 도구 둘은 서로의 별칭이 아니다. 둘 다 **운영 검증과 분리**한다.

| 확인할 것 | 시작할 정본 | 테스트 코드 |
| --- | --- | --- |
| API·웹·DB·오브젝트 스토리지 왕복, 6인 스튜디오 시드 | [로컬 개발 스택·격리 스모크](operations/local-full-stack-testing.md). 개발용 `local:test`는 로컬 DB를 재사용하고, `local:test:smoke`는 자체 임시 스택을 정리한다. | [스택 계약](../scripts/local-test-stack.test.mjs) · [격리 스모크 계약](../scripts/verify-local-full-stack.test.mjs) |
| 이메일 인증·세션 폐기·브라우저 로그인·누출 검사 | [로컬 인증·Playwright 하네스](operations/local-fullstack-verification.md). `scripts/local-fullstack/cli.mjs`의 별도 스택을 사용한다. | [인증 하네스 CLI 계약](../scripts/local-fullstack/cli.test.mjs) · [스모크 계약](../scripts/local-fullstack/smoke.test.mjs) |

기능별 단위·통합 검증은 [Vitest 수집 기준](../vitest.config.ts), 브라우저 시나리오는 [Playwright 설정](../playwright.config.ts)의 `e2e/`를 먼저 확인한다. 기록된 실행 결과는 당시 SHA와 조건에서만 유효하다. 창작 AI의 현재 사용법은 [AI 보조 기능](features/ai-assist.md), 과거 증거는 [11월 27일 합성 원고 검증](qa/ai-assist-verification-2026-11-27.md), [11월 28일 QA 프로젝트 검증](qa/ai-assist-verification-2026-11-28.md), [대체 텍스트 회귀 기록](qa/managed-alt-text-loopback-2026-11-23.md)을 참고한다.

## 현재 구조를 읽는 순서

1. [`../ARCHITECTURE.md`](../ARCHITECTURE.md)
2. [`architecture/README.md`](architecture/README.md)
3. [`architecture/modular-monorepo-target.md`](architecture/modular-monorepo-target.md)
4. 해당 애플리케이션·패키지의 README
5. 관련 ADR과 테스트

기능을 추가할 때는 [기능 확장 실무 가이드](engineering/feature-extension-guide.md)에서 모듈·상태·권한·테마·3D·협업·API/DB·자산 수명과 검증 경로를 연결한다. 개별 계약과 정책은 해당 정본 문서를 따른다.

관리자의 사업계획·운영 자료 통합은 [통합 작업실 계약](features/admin-integrated-workspace.md)에서
화면·검증 규칙·서버 저장·기존 자료 가져오기와 운영 적용의 승인 경계를 확인한다.
Cloudflare 모델 종료·Onpod 무료 한도 기록의 관리자 통합은 [AI·무료 플랜 운영 보드](operations/admin-ai-operations-board.md)의 현재 구현·DB 준비·가져오기·롤백 계약을 따른다.

Studio는 다음 문서를 추가로 본다.

1. [`architecture/studio-current-boundaries.md`](architecture/studio-current-boundaries.md)
2. [`engines/renderer-roles.md`](engines/renderer-roles.md) — 기계 생성 파일
3. [`engineering/code-structure-and-bundle-patterns.md`](engineering/code-structure-and-bundle-patterns.md) — 파일 크기·진입 그래프 가드레일과 분해·지연 로딩 패턴. 그리는 동안의 프레임 비용은 [`engineering/drawing-frame-cost.md`](engineering/drawing-frame-cost.md)
4. 관련 `docs/adr/` 결정

실험 앱(`apps/brush-lab`, 구 `apps/character-lab`은 2026-11-27 `/studio/character`로 흡수·보관)은 다음 문서를 추가로 본다.

1. [`adr/0026-labs-experimental-apps-engine-selection-and-promotion.md`](adr/0026-labs-experimental-apps-engine-selection-and-promotion.md) — 위치·엔진 선택·라이선스·승격 절차
2. [`reports/character-lab-engine-alternatives-2026-10-01.md`](reports/character-lab-engine-alternatives-2026-10-01.md) — 엔진 대안 비교(역사 자료)
3. [`engines/labs-brush-engine-references-2026-10-01.md`](engines/labs-brush-engine-references-2026-10-01.md), [`engines/labs-character-engine-references-2026-10-01.md`](engines/labs-character-engine-references-2026-10-01.md) — 채택 기법·참고 코드·논문·라이선스·수치 목표 원장

Godot의 Studio 3D 적용 가능성 평가(2026-10-15)는 역사 자료다. 2026-10-21 소유자 결정(PR #2354)으로 운영 Godot 섬이 제거돼 ADR-0028 은 Superseded 이고 현재 기능이 아니다. 다음 문서를 추가로 본다.

1. `reports/godot-3d-evaluation-2026-10-15.md`(삭제됨 — git 이력에서 확인 가능) — 3D 한계 진단, 적용 모드 비교, 측정 해석(`target` 평가 보고서, 2026-10-15 시점)
2. `adr/0028-godot-3d-adoption-modes.md`(삭제됨 — git 이력에서 확인 가능) — 모드별 채택 조건·롤백·공급망(Superseded, 모드 B~D 보류)
3. [`evidence/godot-3d-poc/2026-10-15/README.md`](evidence/godot-3d-poc/2026-10-15/README.md) — 측정 원본 JSON과 읽는 법
4. [`../tools/godot-3d-poc/README.md`](../tools/godot-3d-poc/README.md) — PoC 재현 순서(운영 연결·배포 없음)

Mixbox 작동 원리 분석과 독립 구현 방침(2026-10-15, 역사 자료)은 다음 문서를 추가로 본다.

1. [`reports/mixbox-working-principle-analysis-2026-10-15.md`](reports/mixbox-working-principle-analysis-2026-10-15.md) — 잠재 안료 혼합의 구조, clean-room 구현 방침, 권리 상태와 미해결 항목
2. [`../third_party/mixbox/LICENSE-GRANT.md`](../third_party/mixbox/LICENSE-GRANT.md) — 제작사 서면 합의 기록(소유자 작성 대기)
3. [`features/latent-pigment-mixing.md`](features/latent-pigment-mixing.md) — 독립 구현(잠재 안료 혼합기 `toonstudio-latent-pigment-v1`)의 구조, 안료 선택과 출처, 적합 오차, 성능, 한계, 권리 상태(현재 구현)
4. [`features/paint-pigment-mixing.md`](features/paint-pigment-mixing.md) — 실측 안료 반사율을 일부 쓰는 새 물감 혼합기(`toonstudio-paint-pigment-v1`)의 물감 출처, 계산, 섞은 색, 한계, 저장 호환, 출처 경계(현재 구현)

CC0 MyPaint 브러시 라이브러리(2026-10-29, 현재 구현)는 다음 문서를 본다.

1. [`features/mypaint-cc0-brush-library.md`](features/mypaint-cc0-brush-library.md) — mypaint-brushes(CC0) 196종을 고정된 libmypaint 1.6.1 WASM 으로 실제 실행하는 선택 획 변환의 변환 규칙, 검증, 레거시 획 경로 한계

필터 갤러리, 젖은 종이 정착 굽기와 브러시·필터 REA 내재화(2026-10-29)는 다음 문서를 본다.

1. [`features/filter-gallery.md`](features/filter-gallery.md) — 효과를 최대 8겹 쌓는 비파괴 필터 갤러리의 저장 형식, 실행 경로(Konva·Worker·예산), 효과 목록과 기능 대응, 한계(현재 구현)
2. [`features/wet-paper-bake.md`](features/wet-paper-bake.md) — 수채·수묵 젖은 종이 확산 레인 4종(먹 번짐·백런·입자 침전·갈필)의 정착 굽기 실행 경로(Canvas 시분할·SVG PNG), 모델, 상한·결정성, Sumi 이식 범위, 한계(현재 구현)
3. [`reports/brush-filter-rea-internalization-2026-10-29.md`](reports/brush-filter-rea-internalization-2026-10-29.md) — REA 분석 대상·증거, 프로그램 × 브러시·필터·기능 적용 범위, 이식과 독립 구현의 구분, 확인하지 못한 것(역사 자료)
4. [`evidence/rea-brush-filter-internalization-20261029.json`](evidence/rea-brush-filter-internalization-20261029.json) — 위 보고서의 REA 증거 원장(증거 ID·원본 해시·통계)
5. [`reports/drawing-app-public-doc-coverage-2026-11-29.md`](reports/drawing-app-public-doc-coverage-2026-11-29.md) — Procreate·ibisPaint·MediBang·Clip Studio·Photopea·습식 잉크 공개 문서 832개 항목 대조, 빈자리 순위와 채운 것, 근거 경계(역사 자료)
6. [`features/brush-texture-pen-depth.md`](features/brush-texture-pen-depth.md) — 필압·기울기·속도가 도장마다 종이 질감의 깊이를 바꾸는 계산, 저장 호환, 화면·PNG·SVG·GPU 계획 경로, 측정값과 한계(현재 구현)
7. [`features/brush-texture-images.md`](features/brush-texture-images.md) — 내장 종이·무늬 열 장, 직접 고른 그림, 가져온 Photoshop·Procreate 브러시의 무늬를 사방으로 이어지는 타일로 브러시와 획에 저장하는 방식, 그림을 작게 적는 형식, 저장 크기, 진하기 규칙, 화면·PNG·SVG 경로, 측정값과 한계(현재 구현)
8. [`features/brush-paper-tooth.md`](features/brush-paper-tooth.md) — 종이를 읽는 브러시의 종이 모델 세 가지, 긴 획의 끝까지 결을 넣는 방법, 예전 획을 지키는 규칙, 측정값과 한계(현재 구현)
9. [`features/brush-imported-tips.md`](features/brush-imported-tips.md) — 가져온 브러시의 촉과 제어: 둥근 붓의 경도, 256칸까지 담는 촉 그림, 두 촉, 화면과 같은 크기로 나가는 벡터 SVG, Photoshop 패널의 각도·뒤집기·지터·분산·최소 지름·포즈를 읽는 법, 측정값과 한계(현재 구현)
10. [`features/retouch-brush-live-display.md`](features/retouch-brush-live-display.md) — 문지르기·닷지/번·혼색·리퀴파이가 긋는 동안 보이는 방법, 뗀 획을 모두 저장하는 차례, 펜 필압, 손가락·펜·손바닥 규칙, 측정값과 한계(현재 구현)
11. [`features/smudge-color-drag.md`](features/smudge-color-drag.md) — 문지르기가 지나온 자리의 색을 끌어오는 계산, 가는 선이 빗살처럼 복사되지 않게 한 방법, 물감 방식, 측정값과 한계(현재 구현)
12. [`features/retouch-brush-shape.md`](features/retouch-brush-shape.md) — 문지르기·닷지/번·혼색이 그리기 브러시의 붓끝과 종이 결을 빌려 쓰는 방법, 붓끝을 만들고 쓸고 가는 계산, 기억하는 법, 측정값과 한계(현재 구현)
13. [`reports/drawing-app-public-doc-coverage-2026-12-24.md`](reports/drawing-app-public-doc-coverage-2026-12-24.md) — Krita·GIMP·Painter·Rebelle·Infinite Painter 등 첫 대조에 없던 열일곱 프로그램의 공개 문서 816개 항목 대조, 새로 찾은 빈자리 35개와 먼저 만들 것(역사 자료)
14. [`features/blend-modes.md`](features/blend-modes.md) — 레이어·폴더·브러시·보정 레이어의 혼합 모드 27가지를 고르는 곳, 화면·합치기·자동 액션·내보내기에서 화면과 같은 것과 바꿔 옮기는 것, 섞는 계산, 측정값과 한계(긋는 동안의 획과 반전은 아직)(현재 구현)

참조 사이트(플로터·1toon) 분석과 도입 결정(2026-10-16, 역사 자료)은 다음 문서를 추가로 본다.

1. [`reports/reference-sites-plotr-1toon-benchmark-2026-10-16.md`](reports/reference-sites-plotr-1toon-benchmark-2026-10-16.md) — 외부 두 사이트의 관찰 기록, 우리 현황 대조 17행, 이번에 한 일과 다음 차례, 확인하지 못한 것

UI/UX 자동 측정 하니스와 기준선(2026-10-16, 역사 자료)은 다음 문서를 추가로 본다.

1. [`../scripts/ux-audit/README.md`](../scripts/ux-audit/README.md) — 측정 항목, 점수 규칙, 실행·보안 규칙(현재 구현)
2. [`reports/ux-audit-baseline-2026-10-16.md`](reports/ux-audit-baseline-2026-10-16.md) — 개발 서버 기준 합계 95.12 와 시간 지표 최악 가정 하한 89.71, 감점 유형별 회수 점수, 미측정 항목, 다시 재는 법

인프라 구성은 2026-10-23 onpod 컷오버를 마쳤다. 아래 지도에는 2026-10-29 공급자 조회 기록과 2026-11-22 저장소 배포 도구·마이그레이션 원장(133개) 동기화 기록이 구분되어 있으며, 과거 공급자 조회를 실시간 상태로 간주하지 않는다. 인프라·배포·DB·도메인·비밀값 작업 전에 다음 문서를 먼저 본다.

1. [`operations/infrastructure-map.md`](operations/infrastructure-map.md) — 구성요소별 위치·비용·상태, 요청 경로, 비밀값 저장 위치(이름만), 배포·DB 접속 문자열 동기화·롤백 절차, 측정으로 확인한 제약, 열린 결정
2. [`operations/infrastructure-cost-and-credit-management.md`](operations/infrastructure-cost-and-credit-management.md) — Pro→Standard 비용·지원 종료 후 현금 산식, 대표 부하·장시간 작화 증거, 성능 합격·복귀 조건과 전환 체크리스트(`target`, 실제 전환 미확정)
3. [`operations/ai-deployment-quickstart.md`](operations/ai-deployment-quickstart.md) — AI·운영자용 5단계 정본 배포 명령(`deploy:preflight`, `deploy:web`, `deploy:cloud -- --smart`, 사후 스모크·롤백 가드)
4. [`adr/0030-seoul-origin-hybrid-infrastructure.md`](adr/0030-seoul-origin-hybrid-infrastructure.md) — Core API·DB는 onpod 서울, 웹 엣지는 Cloudflare 유지(Accepted). 근거 측정, 대안, 컷오버 전 열린 문제
5. [`../deploy/onpod/README.md`](../deploy/onpod/README.md) — onpod DB에 운영 스키마를 올리는 재현 도구(상시 승인 배포 단위가 아니다)

2026-11-20의 Onpod 배포·읽기 전용 감사와 활동보고서 활용 범위는 [Onpod 활용 증빙 보완 기록](reports/onpod-utilization-evidence-2026-11-21.md)에서 확인한다. 특정 시점의 배포·가동 증거와 미확인인 운영 사용량·크레딧 차감·성능 개선을 구분하며, 원본 출처와 발췌 필드는 [증빙 원장](evidence/onpod-utilization-2026-11-21.json)에 연결한다.

onpod.ai 호스팅 이전 평가(2026-10-22, 평가 시점의 기록이며 현재 구성은 위 문서가 정본이다)는 다음 문서를 추가로 본다.

1. [`adr/0029-onpod-hosting-migration.md`](adr/0029-onpod-hosting-migration.md) — 무료 한도 대조, 구성요소별 판정, Core API 1단계 이전 절차·롤백(Proposed, DB 판정은 ADR-0030이 대체)
2. [`reports/onpod-evaluation-2026-10-22.md`](reports/onpod-evaluation-2026-10-22.md) — 설치·로그인·MCP 검증 결과, 벤더 수치의 기준과 확인일, 정책 적합성, 미확인 목록(재구축 승인 전 스냅샷)
3. [`FREE_INFRASTRUCTURE.md`](FREE_INFRASTRUCTURE.md) — 무료 우선 정책 안에서의 위치를 요약한 onpod 소절

열린 편집기 접근성 1단계(2026-10-22, 현재 구현)는 다음 문서를 추가로 본다.

1. [`features/accessibility-stage1.md`](features/accessibility-stage1.md) — 패널을 열 때마다 하는 axe·키보드 순회·이름/역할 감사의 범위와 방법, 고친 것, 문서화된 예외, 미해결과 확인하지 못한 것(실제 화면 낭독기 낭독은 미확인), 실행 방법과 CI 편입 판단

AI 보조(2026-10-22 도입, 2026-10-29부터 키 없이도 ToonStudio AI로 실행 — 병합 전에는 브랜치에만 있다)는 다음 문서를 추가로 본다.

1. [`features/ai-assist.md`](features/ai-assist.md) — 연결 정책, 아트 디렉터·명령 도우미·번역·대체 텍스트 4종의 입력·출력·비용 상한, 공통 UX 원칙, 구조, 보안, 검증과 하지 못한 것, 새 기능을 더하는 법
2. [`reports/claude-ai-assist-benchmark-2026-10-22.md`](reports/claude-ai-assist-benchmark-2026-10-22.md) — 공개 페이지에서 읽은 경쟁 제품 사실, 설계 판단, 추가 AI 보조 기능 구상 10건(역사 자료)
3. [`operations/free-ai-runtime.md`](operations/free-ai-runtime.md) — Claude 연결이 기존 BYOK 정책 안에서 어떻게 다뤄지는지(Claude 소절)
4. [`benchmarks/ai-settings-ux-benchmark-2026-10-29.md`](benchmarks/ai-settings-ux-benchmark-2026-10-29.md) — 키 없이 시작·키 붙여넣기·여러 키·경로 표시를 비슷한 서비스와 비교한 설정 사용성 벤치마크(공개 문서 기반)

차세대 웹 엔지니어링 기술 백서, 글로벌 경쟁사·멀티디바이스 벤치마크 및 IR·홍보 브리프(`2026-11-23`)는 다음 문서를 본다.

1. [`tech/toonstudio-nextgen-engineering-whitepaper.md`](tech/toonstudio-nextgen-engineering-whitepaper.md) — 브라우저 올인원 단위경제, WebGPU 7밴드 KM·Rust WASM·WebAudio Foley, Remotion 구현 원리·실전 사용법, AI 스웜 하네스·자동 래칫, 멀티 디바이스 I/O, 차세대 Chrome API 27종 실전 가이드
2. [`benchmarks/toonstudio-global-competitor-device-benchmark-2026-11.md`](benchmarks/toonstudio-global-competitor-device-benchmark-2026-11.md) — Clip Studio Paint · Procreate · Photoshop · Rebelle 7 · Blender · ibisPaint · 웨어러블/TV/XR 드로잉 UX 비교와 시나리오별 의사결정 매트릭스
3. [`ir/toonstudio-ir-promo-differentiation-brief-2026-11.md`](ir/toonstudio-ir-promo-differentiation-brief-2026-11.md) — IR 피치덱·홍보·제휴 복붙용 핵심 메시지, 8대 기술 해자, 2026-11-23 실측 지표, `current` vs `target` 경계표 ([2026-11-22 기술 IR 정본](ir/toonstudio-ir-brief-20261122.md) 연계)

### 베타 홍보물

- [베타 홍보 영상·자막·게시 문안](ir/beta-promo.md) — 기존 제품 투어를 재편집한 세로 30초·가로 60초 영상, 한·영 자막, 표지와 원본 시간표 (`current`)

## 문서 상태 표기

- **현재**: 소스와 테스트로 지금 검증 가능
- **마이그레이션**: 현재·레거시·목표 경로가 함께 존재
- **목표**: 아직 완료되지 않은 의도
- **역사 자료**: 특정 날짜·commit·실험을 기록하며 현재 사실을 주장하지 않음

## 작성 및 정리·아카이브 정책 (`2026-11-22` 정비)

- 기본 언어는 한국어다.
- 명령, 식별자, API 이름, 원문 인용은 필요한 범위에서 영어를 유지한다.
- 경로는 저장소 루트 기준으로 적는다.
- 자주 변하는 수치는 원장 파일을 링크하고 산문에 중복하지 않는 것을 우선한다.
- “구현”, “검증”, “병합”, “배포”를 서로 다른 상태로 기록한다.
- 생성 파일(`STUDIO_MANUAL.md`, `STUDIO_3D_DCC_MANUAL.md`, `THIRD_PARTY_NOTICES.md`, `docs/engines/renderer-roles.md`)은 직접 수정하지 않고 생성 원장을 수정한다.
- **저장소 루트 경계**: 루트에는 전역 계약·진입·정책 문서(`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `README.md`, `ARCHITECTURE.md`, `PRODUCT.md`, `DESIGN.md`, `DEPLOY.md`, `CONTRIBUTING.md`, `SECURITY.md`, `DIFFERENTIATION.md`, `MONETIZATION.md`, 동기화/생성 매뉴얼·고지)만 두고, 작업 백로그·티켓·에셋 인벤토리는 `docs/` 하위 해당 디렉터리나 `docs/archive/`에 둔다.
- **아카이브 이동(`docs/archive/`)**: 완료된 백로그, 퇴역 공급자 시기의 사고·릴리스·QA 기록, 새 정본으로 대체된 중기 계획서는 활성 디렉터리에서 [`docs/archive/`](archive/README.md)로 옮겨 노이즈를 줄인다.
- **즉시 삭제(Git 이력 보존)**: 일회성 작업 지시 프롬프트, 임시 브랜치 통합 체크리스트, 유휴 worktree 정리 영수증, 단일 PR/CI 실패 수정 메모, 미참조 빈 스텁·미체크 초안 목록은 저장소에 남기지 않고 삭제한다.
- **삭제·이동 전 필수 점검**: `config/documentation-authority.json` 원장 등록 여부, 코드·테스트·계약 테스트(`engineering-seminar-*.test.ts`, `deploy-docs-contract.test.mjs`, `verify:studio-manual-docs` 등) 참조 여부, SHA-256 해시로 봉인된 감사 증거(`docs/evidence/`) 여부를 먼저 확인한다.

## 검사

```sh
pnpm run validate:documentation
pnpm run validate:architecture
pnpm run check:package-scripts-catalog
pnpm run harness:check
```

검사는 현재 문서의 존재, 한국어 본문, 폐기 경로, 오래된 아키텍처 경로와 내부 링크, 그리고 `package.json`·`config/`·`scripts/` 카탈로그 무결성을 확인한다.
외부 vendor 문서, 법적 고지, 기계 생성 파일은 별도 예외로 관리한다.

