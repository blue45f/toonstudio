# 명명과 호환 정책

- 상태: `current`
- 기준일: 2026-12-14
- 정책 정본: [AGENTS.md](../../AGENTS.md)
- 적용 범위: 앱, 패키지, 스크립트, 하네스, 현재 개발 문서

## 출시 단계와 현재 형식

ToonStudio는 **정식 오픈 전**이다. 현재 제품의 기능·성능·안정성을 갖추는 데 집중하며, 과거 사용자나 옛 저장 형식이 있을 것이라는 가정으로 호환 코드를 유지하지 않는다. 명시적인 지원 요구가 없다면 현재 생산자와 소비자가 공유하는 형식 하나를 정본으로 삼는다.

형식을 바꿀 때는 저장하는 코드, 읽는 코드, 검증 schema, 테스트를 같은 변경에서 맞춘다. 이중 쓰기, 옛 포맷 자동 변환, 구 경로 재수출, 예전 환경변수 별칭, 테스트에서만 쓰는 어댑터를 새로 남기지 않는다. 지원하지 않는 입력은 현재 기본값으로 정규화할 수 있는 설정인지, 오류로 거절해야 하는 문서·가져오기 파일인지 경계에서 결정한다.

현재 문서의 저장·복원, 권한·소유권, 동시 편집 보호, 손상 입력 거부는 계속 검증한다. 코드의 과거 호환 지원을 없애는 작업은 사용자의 원고·백업·DB를 삭제하거나 덮어쓰는 작업과 구별한다.

## 책임이 드러나는 이름

| 대상 | 기준 | 예시 |
| --- | --- | --- |
| 기능 폴더 | 업무 도메인 또는 실행 책임 | `studio-music`, `input-settings`, `persistence` |
| 동작·모델 모듈 | 다루는 대상과 책임 | `music-composition.ts`, `project-revision-graph.ts` |
| React 컴포넌트 | 사용자가 만나는 화면 역할 | `ExperimentalFeatureSettingsSection.tsx` |
| React 훅 | 구독하거나 수행하는 동작 | `use-experimental-feature-settings.ts` |
| 스타일 | 적용 범위와 역할 | `workspace-appearance.css` |
| 실행·검증 도구 | 수행하는 작업 | `verify-core-api-origin.mjs` |
| 테스트 | 검증 대상 이름과 테스트 종류 | `music-composition.test.ts`, `workspace-appearance.contract.test.ts` |

기존 영역의 casing과 확장자 관례를 따른다. React 컴포넌트는 PascalCase, 일반 모듈과 폴더는 kebab-case를 기본으로 하고, 외부 도구가 요구하는 이름은 그 규약을 따른다.

작업 순서·개발자를 이름에 넣지 않는다. `wave12`, `phase2`, `track7`, `nextgen`, 날짜, 구현 세대 `v1`·`v2`·`v10`을 현재 코드의 정체성으로 사용하지 않는다. 같은 책임의 새 구현은 기존 역할명을 이어받고 이전 구현을 제거한다. 실제로 함께 필요한 구현은 `canvas`·`webgpu`, `local`·`remote`처럼 동작 차이로 구분한다.

`new`, `old`, `final`, `copy`, `backup`으로 임시 구현이나 사본을 구별하지 않는다. `LibraryBackupImport`처럼 백업을 가져오는 제품 기능, `track-copy`처럼 복제 동작, `final-submission`처럼 최종 제출 상태는 역할을 설명하므로 허용한다. `file.ts.bak`, `Panel (1).tsx`, `Panel copy.tsx` 같은 편집기 사본은 Git에 넣지 않는다.

## 숫자·버전이 필요한 계약

다음 표기는 실제 의미가 있을 때 유지한다.

- 외부 API와 교환 파일 규격, 표준·알고리즘·모델 이름
- 저장 데이터 안의 `schemaVersion`과 파일 envelope의 형식 식별자
- 적용 이력과 checksum으로 관리하는 DB migration 순서
- Android의 `drawable-v24` 같은 도구 체인 리소스 qualifier
- 기술의 차원·비트 수와 브러시의 실제 규격: `2d`, `3d`, `wasm64`, `4B`

내부 구현의 개선 횟수는 계약 버전이 아니다. schema 숫자가 달라져도 현재 구현 파일은 역할명을 유지한다. 이미 적용한 migration이나 현재 배포 자산 주소를 단순 미관 때문에 바꾸지 않으며, 실제 계약을 바꿀 때는 생산자와 소비자, 배포 경로를 함께 검증한다.

## 폴더와 모듈 경계

- 앱은 다른 앱의 소스를 직접 import하지 않는다. 비즈니스 기능은 해당 앱의 도메인 또는 모듈이 소유한다.
- `shared`는 도메인을 모르는 공통 코드에 사용한다. 한 기능만 쓰는 구현을 `shared`·`common`·`utils`에 모으지 않는다.
- 실제 두 번째 소비자가 생긴 좁고 안정적인 계약·순수 모델만 공유 패키지로 승격한다.
- 기능을 옮겼으면 기존 `server` 경유 import와 호환 barrel을 함께 없앤다. 새 계층은 소유권이나 실행 경계를 설명할 때만 만든다.
- DB schema 생성·변경·백필은 migration과 빈 DB bootstrap이 담당한다. API 요청 경로는 현재 schema의 준비 상태만 읽고, 미준비 상태를 명확하게 보고한다.

## 정리 절차와 하네스

1. 실제 import, 동적 경로, 설정, 테스트·CI 소비자를 확인한다. `legacy`라는 이름만으로 현역 기능을 삭제하지 않는다.
2. 정본 구현을 결정하고 생산자·소비자·테스트를 함께 변경한다. 과거 동작을 유지하려고 만든 별칭·옵션·변환기는 제거한다.
3. 파일 이동 시 문자열 경로, 빌드·테스트 목록, 현재 문서와 생성 원장을 함께 갱신한다. 과거 감사 기록은 현재 구현인 것처럼 고쳐 쓰지 않는다.
4. 현재 계약의 왕복 저장·불변성·잘못된 입력·권한·오류 경로를 검증한다. 폐기한 어댑터만을 위한 테스트는 현재 계약을 검증하도록 바꾼다.
5. 아래 게이트로 신규 부채를 막고 제거한 기존 부채만 기준선에서 내린다.

```bash
node scripts/check-naming-hygiene.mjs --all --base origin/main
node scripts/check-naming-hygiene.mjs --tighten
pnpm harness:verify --base origin/main
pnpm run validate:architecture
```

`--staged`는 커밋할 인덱스만 검사한다. `--all`은 추적 파일의 미스테이징 변경, 스테이징 변경, 신규 파일을 검사하고 `--base`를 주면 그 이후 커밋도 검사한다. 신규·이름 변경 경로에는 모든 자리수의 구현 버전과 명백한 편집기 사본 규칙을 적용한다.

기존 `config/naming-hygiene-ratchet.json`은 정리 대상의 기록이며 예전 이름을 계속 쓰라는 허가가 아니다. 기준선은 확대·재초기화하지 않는다. 검사 대상 소스에는 외부 규격·플랫폼 규약 예외를 적용하며, 정리한 이름은 `--tighten`으로 다시 들어오지 못하게 고정한다. `docs/`, 공개 정적 자산, 적용 이력이 있는 migration 등 기존 자동 검사 제외 경로도 이 정책의 수동 검토 대상이다. 이 경로까지 자동 차단한다고 간주하지 않는다.
