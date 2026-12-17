# 만화 집필·제작·자료실의 현재 연결과 검증 경계

상태: `migration` — 기능 연결·저장 경계 보정과 범위별 검증을 마쳤으며 최신 커밋의 정규 통합 게이트를 확인해야 한다. 운영 배포 완료 문서가 아니다.
기준일: 2026-12-09. 아래 `current`는 작업 브랜치의 소스와 실제 진입 경로의 연결을 뜻하며 운영 노출을 뜻하지 않는다.
검증 이력의 «최종»·«최신»은 각 절에 적힌 체크포인트 당시의 범위다. 이 문서의 마지막 제품 체크포인트와 남은 통합 절차는 §11을 따른다.

초기 재개에서 정상 병합 `ba190c4d26b22bcbd926de72a59caa9e611e2271`로
main `7795b6be1406f59a2a00cb79f7d9a392e6cbbcaa`를 통합했다.
`547af634e131e5d2181b7cc26ef2aec1659e4978`에는 충분한 메모리의 정규 웹 타입 검사에서 발견한 12개 진단의 수정이 들어 있다.
그 뒤 원고 템플릿·집필 삽입·페이지 버전·네이티브 페이지 인계 등을 정상 기능 커밋
`adaf1decc9dded3e665ab2d872872838c4d045b0`에 포함했다.
`adaf1decc` 시점의 웹 범위 타입은 38개 진입 파일·2,883개 전이 파일에서 진단 0, 당시 architecture 검사는 전체 통과했다.
원격 체크포인트 `2967927a73f21eb414ce64d695a232b118236364`의 정규 pre-push는 2026-12-09 18:08 KST에 exit 0으로 끝났다. 전체 웹 **35,071파일 진단 0**과 API 3종 타입 검사, 변경 단위 검사·구조·lint·시크릿 게이트를 통과했다.
API의 3종 tsconfig 전체 검사는 exit 0을 확인했다. 공유 `.mjs` 계약의 API 배포 staging 지원도 Node 32개와 ESLint를 통과했다.
실제 전체 API 빌드도 exit 0으로 완료했다. 1,672개 컴파일 파일·5,073개 import와 배포 산출물의 크레딧 계약 로딩을 확인했다.
2026-12-09 18:37 KST에는 `2967927a`에 모바일 표시·선택적 원고 codec 수정 8파일을 적용한 검증 작업본에서 실제 전체 앱 E2E, 웹 빌드, `check:studio-bundle`이 모두 exit 0이었다.
그 뒤 World의 자료 재사용·작품별 선택, 시나리오·레이어 저장 경계, 타입 검사 비용 분할을 정상 커밋으로 통합한 제품 HEAD는 `92078120ef5df2ae1331f78453a160f73877bfb2`다.
이 소스의 직접 회귀와 UI 검증 및 전체 architecture 검사는 통과했다. 전체 eager graph는 **17.48 MiB / 허용 17.53 MiB**, 모듈 **1,713개**이며 상한·기준선을 변경하지 않았다.
이 결과는 후속 HEAD의 전체 웹·API 타입, 웹 빌드·bundle, 원격 필수 CI 통과를 뜻하지 않는다. 당시 범위별 근거는 §9·§10, 이후 통합 체크포인트는 §11에 기록한다.

이전 16커밋의 bundle도 복구해 `recovered/comic-creation-workbench`와 71개 변경 경로를 대조했다.
복구 대기나 예전 Cloud 실행의 메모리 부족을 현재 작업의 유일한 차단 사유로 기록하지 않는다.
기능 브랜치 `feat/comic-creation-completion`의 원격 SHA `2967927a73f21eb414ce64d695a232b118236364` 일치를 확인하고 [PR #3414](https://github.com/blue45f/toonstudio/pull/3414)를 draft로 열었다. 기존 main CI에서 확인한 저장 경계·모바일 상태 표시 수정도 로컬에 통합했으며, 후속 커밋의 원격 SHA와 필수 CI는 별도로 확인해야 한다.
로컬 커밋·범위 테스트는 원격 SHA 일치, PR 병합, 필수 CI 또는 운영 배포 확인을 대신하지 않는다.

## 1. 공개 비교의 범위

공개 [Comistitch 홈페이지](https://comistitch.com/), [집필 도구](https://comistitch.com/tools/),
[업데이트 내역](https://comistitch.com/whats-new/), [공개 문서](https://comistitch.com/docs/)에서
이야기 기반 제작, 집필 보조, 캐릭터·장소 재사용, 표지·회차, 공개 작품과 외부 도구 연결을 관찰했다.
로그인 뒤 모든 화면, 비공개 구현, 유료 추론 품질을 확인한 것으로 해석하지 않는다.

공개 화면의 화풍 안내는 20종·21종처럼 서로 달라 경쟁사 정본 수를 확정하지 않았다.
이번 **23종은 ToonStudio가 독립 작성한 작화 지침**이다. 경쟁사의 모델·프롬프트·화풍을 그대로 복제했다는 뜻이 아니다.
65종은 공개 집필 목적을 참고해 도구별 입력과 지시문을 독립 구현했다. 복구한 옛 묶음과 현재 계약을 대조하되 동일 기능을 두 번 합산하지 않는다.

## 2. 실제 진입 경로와 코드 소유권

| 사용 흐름 | 실제 진입 | 이번 변경과 주요 소스 |
| --- | --- | --- |
| 집필 보조 | `/studio/story-tools`, `/studio/ai-lab`의 집필 링크 | 신규 [집필 화면](../../apps/web/src/domains/creator/story-tools/StudioStoryToolsPage.tsx), [lazy route](../../apps/web/src/app/routes/groups/creator.routes.tsx) |
| 현재 원고에 집필 결과 넣기 | compose 작업대의 집필 도구 패널 | [내장 집필 패널](../../apps/web/src/domains/creator/story-tools/StudioStoryToolsPanel.tsx)에서 미리보기 후 교체·뒤에 추가·취소 |
| 원고·화풍·언어·컷 검토 | `/studio/compose/new`, `/studio/compose/:sessionId` | 기존 director route에 [원고 작업대](../../apps/web/src/domains/creator/ai/StudioComicDraftWorkbench.tsx) 연결 |
| 원고·빈 컷 템플릿 | compose 원고 입력의 템플릿·파일 저장 | [원고 편집](../../apps/web/src/domains/creator/ai/StudioComicScriptEditor.tsx), 지연 로딩하는 [빈 컷 PNG/PDF](../../apps/web/src/domains/creator/ai/StudioComicBlankTemplates.tsx) |
| 페이지 버전·재제작 검토 | compose 제작 단계의 페이지 버전 패널 | [완성 버전 비교·복귀](../../apps/web/src/domains/creator/ai/StudioComicPageVersions.tsx), 선택 페이지의 컷만 기존 편집기로 인계 |
| 작품·리믹스 제작 | `/studio/work/:id/compose/:sessionId`, `/studio/remix/:id/compose/:sessionId` | 기존 작품 범위와 [실제 route](../../apps/web/src/domains/creator/studio-router/routes/StudioAiComicDirectorRoute.tsx) 재사용 |
| World 장소·공통 규칙 | compose의 자료실 및 각 컷의 장소 선택 | 신규 [자료실](../../apps/web/src/domains/creator/ai/world/StudioComicWorldPanel.tsx), [컷 목록 연결](../../apps/web/src/domains/creator/ai/world/StudioComicWorldSceneList.tsx) |
| 캐릭터 자료실 | director의 캐릭터 기준 → 자료실 → 유형에서 시작 | [계정 동기화](../../apps/web/src/domains/creator/ai/canon/studio-character-canon-sync.ts)와 [유형 선택](../../apps/web/src/domains/creator/ai/canon/StudioCharacterArchetypePicker.tsx) 연결 |
| 다음 회차·표지 | compose의 파생 세션 패널, 작품 표지 설정의 제작 버튼 | 신규 [파생 세션 패널](../../apps/web/src/domains/creator/ai/StudioComicDerivedSessionPanel.tsx), [표지 설정 연결](../../apps/web/src/domains/creator/production-hub/ProductionProjectCoverSettings.tsx) |
| 회차 기획 도입부 | `/studio/p/:projectId/story?view=episodes`에서 회차 선택 | 기존 [회차 기획 화면](../../apps/web/src/domains/creator/planning/StudioEpisodeStoryPage.tsx)에 이전 도입부 가져오기 추가 |
| 원고 편집·이미지 생성 | 기존 Studio 편집기와 시나리오 후보 UI | 기존 엔진에 [실제 이미지 executor](../../apps/web/src/domains/creator/ai/studio-scenario-image-generation.ts) 권한·World 연결 보강 |

URL 등록의 정본은 [Studio 등록부](../../apps/web/src/domains/creator/workspace/route-registry.ts)와
[런타임 route manifest](../../apps/web/src/domains/creator/studio-router/studio-route-manifest.ts)다.
새 화면을 만들었다는 사실만으로 메뉴·실행·저장 연결까지 완료했다고 판정하지 않는다.

## 3. 집필 65종·출력 언어 17종

`current`: 웹과 MCP는 같은 [카탈로그](../../packages/contracts/src/studio-story-tool-catalog.mjs),
[입력 계약](../../packages/contracts/src/studio-story-tool-input.mjs),
[프롬프트 컴파일러](../../packages/contracts/src/studio-story-tool-prompts.mjs)를 사용한다.
8분류 65종의 목적별 지시문·필수 항목·선택값을 제공하며, 출력 언어는 17개다.
앱 전체 UI의 번역 범위와 AI 출력 언어 옵션은 별개다.

- 알 수 없는 도구·언어·항목, 잘못된 타입, 필수값 누락, 필드 초과를 명시적으로 거절한다.
- 최종 컴파일한 system 6,000자·user 12,000자 한도를 다시 검사한다. JSON 이스케이프 확장도 길이에 포함한다.
- 기존 `completeAutomaticFreeText`로 실행하며 현재 공급자·인증·비용·대체 경로 정책을 재사용한다.
- 실제 응답의 provider·model·requestId를 표시하고, 취소·중복 클릭·인증 세대 변경 뒤의 응답은 반영하지 않는다.
- 생성 원본과 편집본을 분리한다. 원본을 기록에 보관하고 편집본을 복사·다운로드하거나 제작으로 넘긴다.
- 최근 10개는 **계정별 기기 기록**이다. 서버 계정 동기화나 편집본 자동 저장으로 표시하지 않는다.
- 최근 기록을 고르면 도구·입력·출력 언어·결과를 함께 복원한다. 다른 도구에 작성 중인 입력은 보존한다.
- 기기 기록 저장 실패에도 결과를 유지한다. 재시도는 저장만 수행하며 모델을 다시 호출하지 않는다.
- 제작 인계는 새 UUID와 actor별 기기 CAS 저장을 완료한 뒤 이동한다. 원문과 출력 언어를 보존한다.
- 12,000자를 넘는 제작 인계는 절삭하지 않고 안내한다. 저장 재시도에는 같은 ID와 JSON을 사용한다.

compose에 내장한 [집필 패널](../../apps/web/src/domains/creator/story-tools/StudioStoryToolsPanel.tsx)은 같은 카탈로그와 실행기를 재사용한다.
결과를 현재 대본에 넣기 전에 원문을 미리 보고 **교체·뒤에 추가·취소**를 고른다.
검토한 세션·인증 세대와 현재 상태가 달라졌거나 생성·저장 중이면 적용하지 않는다. 12,000자 초과도 절삭하지 않는다.
내장 모드의 도구 선택과 기록 복원은 compose URL과 문서 제목을 바꾸지 않는다.

상세 동작과 옛 묶음 호환 주의는 [집필 README](../../apps/web/src/domains/creator/story-tools/README.md),
[실행 상태기](../../apps/web/src/domains/creator/story-tools/story-tool-runner.ts),
[제작 인계](../../apps/web/src/domains/creator/story-tools/story-tool-compose-handoff.ts)를 따른다.

## 4. 자체 작화 지침·구조화 원고·컷 검토

`current`: [자체 작화 지침 23종](../../packages/contracts/src/studio-comic-art-styles.mjs)과 출력 언어를
세션 `creationSettings`에 저장하고 파생 세션·편집기 인계·실제 생성 프롬프트에 전달한다.
개별 모델이 모든 지침을 같은 품질로 구현한다는 보장은 아니다.

[원고 파서](../../apps/web/src/domains/creator/ai/studio-comic-script-import.ts)는 명시적인 Page/Panel 원고를
최대 24컷까지 **AI 호출 없이** 가져온다. 원문 대사, 원래 페이지·컷 번호, 컷 원문을 `sourceScript`로 보존한다.
페이지·컷의 한글·일본어·베트남어 별칭과 전각 번호를 지원하되 대사 자체를 정규화·번역하지 않는다.
`1페이지`·`1쪽`·`1コマ` 같은 뒤붙임 번호, `Cut`·`장면`, 굵게 표시한 헤더와 연출·대사 별칭도 같은 검증 경로로 읽는다.
Background/배경 등은 그림 문맥으로 읽고, Location/Time은 이미지 문맥에서만 메타데이터로 해석한다.
명시적 대사 안에서 같은 단어를 화자 이름으로 사용하면 대사를 유지한다.

중복 컷, 잘못된 번호, 컷 밖의 미배정 내용, 빈 컷, 24컷 초과, 원고 초과는 부분 가져오기 대신 오류로 알린다.
일반 이야기에는 기존 텍스트 엔진이 컷 후보를 만든다. 후보는 검토 후 적용하며 현재 원문을 자동으로 바꾸지 않는다.
원문·설정이 바뀐 뒤 도착한 후보는 현재 초안에 적용하지 않는다.
일반 이야기의 AI 컷 수는 자동 또는 2~10컷이며, 요청한 수와 다른 모델 결과는 현재 원고·컷을 보존한 채 거절한다.
대사 언어의 `auto`는 원문의 언어·말투를 유지하는 지시다. 기존 한국어와 공유 17개 명시 언어 선택도 유지한다.

[계획 실행](../../apps/web/src/domains/creator/ai/studio-comic-draft-planning.ts)과
[작업대](../../apps/web/src/domains/creator/ai/StudioComicDraftWorkbench.tsx)는 준비·실행·검토·적용을 구분한다.
[레이아웃](../../apps/web/src/domains/creator/workspace/scenario-layout.ts)과
[실제 재배치 helper](../../apps/web/src/domains/creator/cuttoon-edit/studio-host-canvas-element-helpers.ts)는
원문 컷의 긴 대사를 프레임 안에 유지하고 다음 컷과 겹치지 않도록 출처·화풍·장소 문맥을 전달한다.

### 원고 예시와 빈 컷 파일

[원고 예시 3종](../../apps/web/src/domains/creator/ai/studio-comic-script-templates.ts)은 페이지 원고·세로 웹툰·네 컷 원고다.
[원고 편집기](../../apps/web/src/domains/creator/ai/StudioComicScriptEditor.tsx)에서 내용을 검토하고 복사하거나 `.txt`로 내려받는다.
빈 원고에는 예시를 넣을 수 있으며 이미 쓴 원고를 템플릿 선택만으로 덮지 않는다. 캐릭터 `@이름` 삽입도 같은 입력에 연결된다.
장소는 별도 World 컷 선택기의 대본 내용 제안과 명시적 적용으로 연결한다.

[빈 컷 내보내기](../../apps/web/src/domains/creator/ai/studio-comic-blank-templates.ts)는 **4칸 가로·2×2·3칸 가로·3×2**를
같은 좌표로 SVG와 3300×2550 Canvas에 그린다. 흰 종이·검은 프레임의 색은 앱 테마와 독립적이다.
기존 `canvasToBlob`·`downloadBlob`·`exportPagesToPdf`를 클릭 후 로드하고, 파일 검증을 마친 뒤 다운로드를 시작한다.
PNG는 시그니처·IHDR 크기를 검사한다. PDF는 기존 96dpi 좌표 규칙으로 내장 이미지 3300×2550,
MediaBox 2475×1912.5pt의 한 페이지를 만든다. 300dpi 인쇄 규격으로 표시하지 않는다.
중복 클릭 잠금·준비·취소·오류와 재시도·완료 파일명 표시가 있으며, 취소나 패널 닫기 뒤 늦게 완성된 파일은 내려받지 않는다.

### 검토한 컷 추가와 원래 페이지 경계

[검토 적용 계약](../../apps/web/src/domains/creator/ai/studio-comic-draft-review.ts)은 컷 교체와 뒤에 추가를 구분한다.
추가는 24컷·저장 크기·ID 충돌을 확인하고 기존 컷의 후보·승인·`sourceScript`를 유지한다.

편집기의 실제 `onImportScenarioProductionPlan`은 장면을 네이티브 720px 폭에 재배치한다.
`onApplyScenarioPreview`의 새 페이지 분기는 [네이티브 삽입 계획](../../apps/web/src/domains/creator/ai/studio-comic-native-pages.ts)을 사용한다.
연속한 원래 페이지 번호별로 프레임·이미지·말풍선을 만들고, 현재 페이지 뒤에 전체 묶음을 **한 번의 `commitPages`**로 추가한다.
다른 원고를 이어 붙여 같은 번호가 다시 나타나도 멀리 떨어진 묶음을 합치지 않는다.
기존 앞뒤 페이지는 유지하며, 저장 경계가 거절하면 검토 원고와 preview를 비우지 않는다.
이 경로의 실제 함수·렌더러·파일 왕복 검증과 전체 앱 E2E의 구분은 §9를 따른다.

### 페이지 단위 제작 버전

[페이지 버전 계약](../../apps/web/src/domains/creator/ai/studio-comic-page-versions.ts)은 각 컷 후보의 `generationBatchId`를 이용한다.
페이지의 모든 컷에 같은 실행·변형의 유효한 후보가 있어야 완성 버전으로 표시한다. 일부 컷 성공을 페이지 성공으로 합치지 않는다.
입력 fingerprint·참조 signature·후보 ID·이미지 형식·시각을 검증하고 중복·부족·오래된 후보를 제외한다.
복귀는 검토한 세션이 그대로일 때만 한 번에 적용하며, 다른 페이지·원문·대사는 유지한다. 기존 승인은 해제하고 다시 검토한다.
재제작 버튼은 그 페이지의 컷 색인을 기존 편집기로 전달해 비용과 참조를 검토하도록 한다. 버튼만으로 추론을 자동 실행하지 않는다.
후보 기록의 보존 범위 안에서 동작하며, 임의의 과거 세션 전체를 영구 복원하는 기능으로 표시하지 않는다.

## 5. World 장소·공통 규칙과 계정 저장

`current` (브랜치 소스): 공용·API 계약, 자료실 UI·컷 선택·실제 생성 연결을 통합했고 범위별 회귀를 확인했다.
정본은 [공용 계약](../../packages/contracts/src/studio-comic-world.ts)과
[World HTTP·DB 설계](comic-world-library.md)다. 캐릭터 자료실, 프로젝트 로어, 회차 Visual Bible과 별도 정본이다.

| 항목 | 현재 계약 |
| --- | --- |
| 자료실 | 장소 최대 **64개**, 공통 규칙 최대 **32개**. 장소별 이름·별칭·설명·시각 고정 요소·선택 참조 이미지를 저장 |
| 권리 | 권리 상태·외부 전송 동의·활성·잠금을 분리. 잠금은 전송 허가가 아니며 잠긴 장소도 권리 철회 가능 |
| 크기 | 문서 UTF-8 JSON 8 MiB, 이미지 참조 문자열 2 MiB. 임시 `blob:` 등 비영속 참조는 성공으로 저장하지 않음 |
| 서버 읽기 | `GET /api/me/comic-world` → 인증 계정의 ownerId·revision·document·updatedAt. 빈 조회는 행을 만들지 않음 |
| 서버 쓰기 | `PUT`의 expectedOwnerId와 실제 계정 대조, baseRevision CAS. 충돌은 409와 본인의 최신 문서 |
| 장소 식별 | 서버가 instanceId·revision·시각을 관리. 삭제 후 같은 placeId 재사용 시 새 instanceId로 구분 |
| 기기 | guest·계정별 저장키, 탭 간 CAS, 저장 실패 시 입력 보존·재시도. 미동기화 초안을 서버 저장 완료로 표시하지 않음 |
| 충돌 UI | 기기·계정 저장본 및 다른 탭의 저장본을 비교하고 명시적으로 선택. 자동 덮어쓰기·자동 재전송 없음 |

추가형 `0160_comic_world_library.sql`과 운영 manifest·bootstrap·readiness·runtime ACL이 연결돼 있다.
병합 당시 main `7795b6b`의 기존 `0157_custom_voice.sql`과 `0158_community_participation.sql`을 보존하도록 미배포 자료실 migration의 번호를 정렬했다.
역할 분리 배치의 런타임은 소유자·생성시각 변경, 직접 DELETE/TRUNCATE, 권한 재부여를 할 수 없다.
현재 onpod의 명시적 `single-owner` 배치는 이 분리 ACL의 적용 증거가 아니다. API 계정·owner·CAS 경계는 배치 방식과 관계없이 검사한다.
운영 적용 완료 주장은 별개다.

### 컷별 고정 내용과 현재 권한

[컷 장소 선택](../../apps/web/src/domains/creator/ai/world/StudioComicScenePlacePicker.tsx)은
ownerId·placeId·instanceId·장소/자료실 버전·이름·별칭·묘사·시각 요소·참조 이미지 digest를 snapshot으로 남긴다.
자료실을 편집해도 기존 컷의 묘사를 자동으로 바꾸지 않는다. 사용자가 최신 장소로 갱신하거나 연결을 해제한다.
snapshot의 내용 변경과 참조 digest 변경은 기존 이미지 후보의 fingerprint·승인 유효성에 반영한다.

[생성 준비](../../apps/web/src/domains/creator/ai/world/studio-comic-world-generation.ts)는 요청마다 계정 자료를 조회한다.
같은 소유자·인스턴스가 남아 있는지, 현재 활성·권리·외부 전송 동의가 유효한지 확인한다.
본문이 달라진 장소는 고정된 컷 묘사를 유지할 수 있지만 삭제·재생성·권리 철회는 차단한다.
선택한 참조 이미지가 바뀌거나 해제되면 digest를 대조해 이전 이미지 전송을 거절한다.
기기 초안의 철회도 확인하며 공통 규칙의 기기·서버 동시 수정은 조용히 합치지 않는다.

[이미지 요청 연결](../../apps/web/src/domains/creator/ai/world/studio-comic-world-image-request.ts)은
현재 규칙과 장소 참조를 기존 이미지 executor에 전달한다. 인물·장소 합계 참조 한도를 넘으면 생략하지 않고 오류를 낸다.
일괄 생성은 각 컷에서 다시 준비한다. 중간 권한 거절 때 이후 컷을 보내지 않고 기존 후보를 보존한다.
userId·authGeneration·sessionToken 변경은 요청을 취소하고 늦은 응답과 상태 updater의 반영을 차단한다.
토큰은 원고·snapshot·URL·실행 기록에 저장하지 않는다.
[공용 API](../../apps/web/src/platform/api.ts)도 요청 당시 인증 revision을 비교한다.
이전 로그인 요청의 늦은 401로 새 계정이나 같은 계정의 새 로그인 세션을 종료하지 않는다.

### 기존 세계관 자료 재사용

[가져오기 UI](../../apps/web/src/domains/creator/ai/world/StudioComicWorldImports.tsx)는
기기 자료와 기존 장르별 로어 예시에서 선택한 장소·규칙의 사본을 만든다. 원본은 유지한다.
새 장소 사본은 권리 확인부터 다시 받고, 가져온 규칙은 비활성 상태에서 검토한다.
[기기 프로젝트 선택](../../apps/web/src/domains/creator/ai/world/StudioComicWorldProjectPicker.tsx)은
compose에 기획 프로젝트 ID가 없어도 실제 기기 목록에서 프로젝트를 명시적으로 고르고 미리 본 뒤 가져온다.
작품 ID를 기획 프로젝트 ID로 추정하지 않으며, 휴지통 프로젝트를 제외한다.
복사 직전에 원본의 삭제·변경과 인증 세대를 다시 확인하고 실패 시 선택을 보존한다.

완성 컷의 선택 이미지·원문, 판타지 장소 집필 결과, 선택한 배경 이미지, 기존 이미지 설명 결과는
[장소 초안 검토](../../apps/web/src/domains/creator/ai/world/StudioComicWorldDraftReview.tsx)로 연결했다.
명시적으로 권리를 확인하고 저장 ACK를 받은 뒤 자료실에 사본을 만들며 원본 컷·후보·집필 결과는 보존한다.
이 재사용 경로에서 새 AI 요청을 만들지 않는다. 저장 실패는 입력과 같은 초안 ID를 유지하고 저장만 재시도한다.

[작품별 선택](../../apps/web/src/domains/creator/ai/world/studio-comic-world-selection.ts)은 ownerId와 장소 id/instanceId·ruleIds를 보존한다.
선택한 자료만 원고 문맥·이미지 요청에 적용하며 세션 API·기기 hydrate·다음 회차·표지·네이티브 편집기 인계·복귀에 전달한다.
선택 필드가 없는 기존 세션은 컷 snapshot을 유지하고 계정 전체 규칙을 자동으로 선택하지 않는다.
삭제·재생성·비활성·권리 철회 항목과 계정·인증 세대·작품 선택이 달라진 늦은 응답을 거절한다.
실제 임시 PostgreSQL과 서명 인증 HTTP의 세션/바이블 스위트 14개에서 선택 payload 왕복,
잘못된 입력의 400, 다른 계정의 404, revision 충돌의 409를 확인했다. 운영 DB나 유료 모델 호출 검증은 아니다.

## 6. 캐릭터 자료실·회차·표지·Visual Bible

### 캐릭터 자료실

기존 캐릭터 편집·사진 등록·참조 생성 UI에 계정 동기화 상태와 복구를 추가했다.
`GET /api/me/canon-characters`, `PUT {expectedOwnerId, baseRevision, document}`가 계정 소유권과 CAS를 검사한다.
캐릭터 최대 1,000개·사용 기록 200개·전체 문서 8 MiB·참조 문자열 2 MiB가 공용 계약이다.
GET 응답의 owner도 대조하며 계정 전환·같은 계정 재로그인 뒤의 응답/쓰기 큐를 반영하지 않는다.
IndexedDB 실패 사본은 새 값의 재저장과 readback 확인 뒤에만 정리한다.
구 전역 기기 자료는 명시적 가져오기로 새 ID에 복사하며 다른 계정으로 자동 업로드하지 않는다.
생성 갤러리는 actor별 기기 초안을 읽는다. 다른 기기에만 있는 이미지는 불러온 것처럼 표시하지 않는다.

브랜치에 통합한 [유형 선택 UI](../../apps/web/src/domains/creator/ai/canon/StudioCharacterArchetypePicker.tsx)는 기존 50종 데이터를 읽어
말끝·예시 대사·금지 대사·행동 연출 지침을 검토한 뒤 새 캐릭터 초안으로 만든다. 등록 전 자료실은 바꾸지 않는다.
선택한 `writingGuide`는 캐논 저장·계정 CAS·snapshot·실제 프롬프트·승인 hash에 연결된다.
[쓰기 지침](../../apps/web/src/domains/creator/ai/canon/StudioCharacterWritingGuide.tsx)은 외모·의상과 구분해 원문을 보존한다.

- [공용 계약](../../packages/contracts/src/studio-character-canon.ts), [컨트롤러](../../apps/api/src/modules/me/me-character-canon.controller.ts), [CAS 저장소](../../apps/api/src/modules/me/me-character-canon.repository.ts)
- [로컬 실패 복구](../../apps/web/src/domains/creator/ai/canon/studio-character-canon-local-store.ts), [동기화](../../apps/web/src/domains/creator/ai/canon/studio-character-canon-sync.ts)
- 추가형 `0159_character_canon_library.sql`은 운영 등록·권한·readiness 검사에 포함된다. 기존 자료 일괄 이관 SQL은 없다.

### 다음 회차·표지·도입부

[파생 세션](../../apps/web/src/domains/creator/ai/studio-comic-derived-session.ts)은 새 ID를 사용한다.
이전 원고·후보를 유지하고 요약·마지막 상태·다음 오프닝, 허용된 바이블·참조, 화풍·언어를 새 세션에 전달한다.
계정별 기기 저장을 완료한 뒤 이동하며 저장 실패 재시도로 모델을 다시 실행하지 않는다.

표지는 별도 1컷으로 기존 이미지 후보 생성·검토·승인을 사용한다.
[표지 동작](../../apps/web/src/domains/creator/ai/StudioComicCoverActions.tsx)은 소재 저장과 800×1200 대표 이미지,
기존 production CAS `set-project-cover`를 연결한다. 제목·부제는 이미지 모델에 굽지 않고 네이티브 텍스트로 편집한다.

[이전 도입부 가져오기](../../apps/web/src/domains/creator/planning/studio-episode-opening-handoff.ts)는
같은 프로젝트·시즌 순서의 이전 회차를 찾고 다음 도입부 계획 또는 마지막 훅을 제안한다.
작가가 이미 입력한 도입부·다른 미저장 필드는 덮지 않는다. 검토 후 기존 저장 버튼으로 저장한다.

### 바이블 게시와 세션 정본

기존 Visual Bible에 [공용 게시 계약](../../packages/contracts/src/studio-ai-comic-director-publication.ts)과
[원자 저장](../../apps/api/src/modules/studio-ai/studio-ai-comic-director.repository.ts)을 연결했다.
게시 이력·session.payload.visualBible·세션 revision·기존 승인 무효화가 같은 트랜잭션에 속한다.
expectedSessionRevision CAS를 사용하고 실패 시 모두 롤백한다. 옛 게시/일반 저장이 권리 철회를 되돌리지 못하게 한다.

## 7. 기존 ToonStudio 기능과 남은 연결

| 영역 | 기존 코드·실제 진입 | 이번 변경과 구분할 사항 |
| --- | --- | --- |
| 제작·편집 | 기존 Studio 프로젝트·회차·문서·말풍선·후보 생성 | 새 모델이나 전체 편집기를 다시 만든 성과로 합산하지 않음 |
| 캐릭터·참조 | [starter 카탈로그](../../apps/web/src/domains/creator/ai/studio-ai-starter-pack-catalog.ts), 기존 자료실·참조 생성 | 기존 50종 데이터를 재사용한 선택→새 초안→등록 및 쓰기 지침 전달을 정상 커밋에 통합. 범위 회귀와 실제 UI 증거를 확보했으며 전체 게이트는 별도 확인 |
| 커뮤니티 | [실제 routes](../../apps/web/src/app/routes/groups/community.routes.tsx): `/community`, `/community/post/:id`, `/community/cafes/:slug` | 게시·댓글·반응·검색·신고·자산 첨부는 기존 기능. 이번 집필 구현의 신규 성과로 표시하지 않음 |
| 개인 커뮤니티 차단 | 기존 계정 메시지 차단 관계 재사용, 글·댓글의 작성자 차단과 메시지 설정의 해제 UI | 신규 [서버 가시성](../../apps/api/src/modules/community/community-member-visibility.ts)·[접근 검사](../../apps/api/src/modules/community/community-member-access.ts)와 [화면 반영](../../apps/web/src/domains/community/member-block-visibility.ts). 목록·상세·댓글·반응·검색에 적용하고 계정별 초안을 보존한다. 기존 카페 제재와 구분하며 전체 통합 게이트는 별도 확인 |
| 내보내기 | [PNG/JPG/WebP](../../apps/web/src/domains/creator/export/studio-export.ts), [PDF](../../apps/web/src/domains/creator/export/studio-pdf-export.ts), [검증 ZIP](../../apps/web/src/domains/creator/export/studio-download-package.ts) | Page 2·4의 실제 네이티브 렌더·PNG·2쪽 PDF·앞뒤 원고를 포함한 4쪽 ZIP과 기존 ZIP 이미지 가져오기를 확인. JPG/WebP·모든 납품 형식·전체 앱 E2E로 일반화하지 않음 |
| 계정·경제 | 기존 계정 설정, `/pricing`, `/asset-points`, `/creator/revenue`, `/memberships` | 계정·결제·포인트·수익 정책은 기존 기능. 경쟁사의 보상 수치·요금제를 복제한 변경이 아님 |
| 언어 | 기존 UI i18n과 이번 출력 언어 17개 | 17개 언어의 모든 화면 번역·모델 품질 검증을 완료한 것으로 표시하지 않음 |

개인 차단은 기존 `member_message_block`의 양방향 관계를 검증된 로그인 사용자 조회에 적용한다.
목록·검색은 SQL pagination 전에 필터링하며, 댓글·리뷰 집계와 직접 상호작용에도 같은 정책을 적용한다.
비로그인 공개 열람 전체를 막는 기능이나 카페 운영 제재로 표시하지 않는다.
창 복귀·차단 변경 시 이전 목록과 늦은 응답을 무효화한다. [댓글 초안](../../apps/web/src/domains/community/components/use-community-reply-drafts.ts)은
계정·네이티브 인증 세대·대화별 메모리로 보존해 목록 재마운트 뒤 복원하며, 새 인증 세대에는 이전 초안을 노출하지 않는다.
[게시글 기기 초안](../../apps/web/src/domains/community/components/use-fan-cafe-composer-draft.ts)은 계정·게시판별로 저장하고,
같은 계정의 인증 갱신이 800ms 저장 대기 안에 일어나도 최신 입력을 명시적으로 복원한다. 늦은 저장 성공이 새 원고를 비우지 않는다.

### 이야기 제작 동작 기준

2026-12-11 · 기준 코드 `694fcec24f` 확인

| 기능 | 근거와 결정 | 확인할 동작 |
|---|---|---|
| 컷 검토·승인·인계 | 2026-09-17과 2026-09-21에 병합한 #1536, #1921의 제작 흐름을 유지한다. | 컷 순서 변경 후 원래 이미지·대사·소재의 연결을 확인한다. |
| 이미지와 대본 | 2026-09-24의 #2036 병합 시점에 이미 역할별 참조, 채색, 시나리오 생성 기반이 있었다. 현재 생성 코드는 툰스튜디오 클라이언트를 호출한다. | 원고와 지시문을 구분하고 작품 ID와 요청 시점의 입력이 다르면 적용하지 않는다. |
| 소재 가져오기 | 종류와 정규화한 이름은 충돌을 찾는 데만 사용한다. 기존 소재의 빈칸 보완은 사용자가 대상과 내용을 확인한 경우에만 허용한다. | 번호를 붙인 복사, 확인 취소, 중복, 원본 변경, 참조와 삭제 복구를 시험한다. |
| 입력과 대기열 | 선택한 컷과 소재의 실제 수를 표시한다. 그림을 해독할 때 원본과 렌더 버퍼가 겹친다. 기존 최대 3개 요청을 유지하되 브라우저가 보고하는 메모리가 2 GiB 이하면 1개, 4 GiB 이하면 2개로 제한한다. | 이 값은 예방적 상한이다. 공급자별 사용량·요금 및 서버 제한은 별도다. 중단 뒤 대기 요청이 시작되지 않아야 한다. |
| 복구 | 외형 스냅샷 보관함은 이미지 휴지통과 같은 30일 복구 기간을 유지한다. 원고 안에 남은 원본 사본은 보관함과 구분한다. | 이전 저장 키에서 읽고 수정·저장한 뒤 다시 열어 기존 제목, 컷과 원본을 비교한다. |
| 예문·프리셋 | 장르 예시 4개는 `23e27cfe73`에 추가되고 `4f708b7882`에서 변경됐다. 작성 이력만으로 원자료 권리까지 확인되지는 않는다. | 기존 문서를 유지하고 외부 학습·신규 홍보 재사용을 보류한다. 새 예문은 작성자와 출처를 함께 기록한다. |
| 이미지·대본 지시문 | `7929ce9741`에서 추가된 생성 경로는 원고, 인물 설명, 컷 순서와 반환 형식을 조합한다. 원시 외부 자료와의 동일성은 확인할 수 없다. | 새로운 요청은 자체 계약과 합성 원고로 검증한다. |

소재를 보완할 때 가져온 내용이 없으면 출처와 성공 건수를 바꾸지 않는다. 여러 컷을 선택하면 화면과 생성 요청에서 공통 소재를 한 번만 센다. 계정이 바뀐 뒤 대기 요청을 거절하는 검증과 기기에 이미 저장된 모든 원고의 계정 분리 검증은 범위가 다르다.

#### 예문·생성 지시문의 권리 상태

2026-12-11에 Git에 기록된 작성 계정과 파일을 확인했다. 작성 계정만으로 실제 원저작자나 외부 자료 사용 권한을 확정할 수 없으므로 아래 항목은 미확인으로 둔다. 이미 저장된 원고와 소재는 그대로 유지한다. 파일 이름은 2026-12-17 현재 이름이다(당시 `plotr-` 접두에서 바뀜).

| 대상 | 작성 계정과 버전 | 저장소에서 확인한 출처 | 권리 확인 상태 |
|---|---|---|---|
| 로판·회귀 헌터·캠퍼스 로맨스·스릴러 | `codex` [23e27cfe73](https://github.com/blue45f/toonstudio/commit/23e27cfe733595d35093b27432f1e0628240ab98) | `story-beat-genre-template-presets.ts`, `story-beat-genre-template-presets-extra.ts` | 원저작자·외부 권리 미확인 |
| 로판 예문 수정 | `claude` [4f708b7882](https://github.com/blue45f/toonstudio/commit/4f708b7882d731874cc7d41238bd114039cce51a) | `story-beat-genre-template-presets.ts` | 원저작자·외부 권리 미확인 |
| 대본과 이미지 생성 경로 | `blue45f` [7929ce9741](https://github.com/blue45f/toonstudio/commit/7929ce974184fe8710e5db56259dfd9e040f1942) | `story-beat-genre-templates.ts`, `story-image-generation.ts` | 원저작자·외부 권리 미확인 |

## 8. MCP 조회·준비와 명시적 로컬·계정 실행

[집필 MCP 연결](../../tools/toonstudio-mcp/tools-story-writing.mjs)은 웹과 같은 계약을 사용한다.
기본 추가 도구 3개는 `studio.story.list_presets`, `studio.story.prepare_prompt`, `studio.comic.list_styles`다.
조회·프롬프트 준비는 `prepared / aiExecuted:false`이며 모델 호출이나 계정 저장을 하지 않는다.
준비 전 공용 입력 검증과 민감값 마스킹, 최종 프롬프트 한도를 적용한다.
도구 디렉터리만 복사해 공용 계약이 없으면 기존 로컬 점검과 목록은 유지하지만,
새 집필·작화 도구는 `writing_contract_unavailable / aiExecuted:false`로 거절한다.
카탈로그나 준비 프롬프트를 대신 만들어 성공으로 표시하지 않는다.

독립 CLI/STDIO에서 `--local-ai`를 명시하면 일반 `studio.ai.generate_text`와 프리셋용
`studio.story.generate_text`가 같은 [로컬 호스트](../../tools/toonstudio-mcp/local-text-host.mjs)를 사용한다.
기본 47개·로컬 49개와 기본 플러그인 권한을 유지한다. 계정 도구는 별도 `--account`로 켠다.

| 실행 결과 | 의미 |
| --- | --- |
| dryRun / prepared / aiExecuted:false | 모델에 보내지 않은 준비 결과 |
| completed / aiExecuted:true | 검증 가능한 로컬 모델 응답을 받은 결과 |
| unknown / aiExecuted:null | 실행 결과를 확정하지 못함. 자동 재전송 금지 |
| persistence.saved / scope:device | 기기 실행 원장에 저장. 계정 동기화가 아님 |
| retry:save_only | 결과를 유지한 채 같은 프로세스에서 저장만 복구 |
| retry:do_not_resend | 실행 여부가 불명확하므로 모델을 다시 호출하지 않음 |

[원장](../../tools/toonstudio-mcp/local-text-ledger.mjs)은 operationId·입력 digest 충돌과 동시/재시작 중복을 검사한다.
루프백 브리지 `/v1/bridge/ollama/local-chat`만 사용하고 실제 로컬 모델 메타데이터를 먼저 검사한다.
클라우드 alias·원격 모델·불명확한 응답을 거절하며 일반 chat 경로로 자동 전환하지 않는다.
페어링 값은 환경변수로 받고 출력·원장에 저장하지 않는다. [실행·복구 안내](../../tools/toonstudio-mcp/local-writing.md)를 따른다.

[계정 호스트](../../tools/toonstudio-mcp/account-host.mjs)와 [계정 도구](../../tools/toonstudio-mcp/account-tools.mjs)는 정상 커밋에 통합됐다.
계정 상태·프로젝트 목록·세션 목록/상세·World 읽기/쓰기·원고 저장·집필 실행 8종으로, 계정만 켜면 55개·로컬과 함께면 57개다.
기존 서명 세션을 환경으로만 받고 고정 HTTPS·redirect 거부·owner 확인·인증 변경 fence를 적용한다. 새 로그인/OAuth 발급 흐름은 없다.
World는 owner/baseRevision CAS, 원고는 director expectedRevision CAS를 사용하며 기존 장면·Bible·표지 문맥을 보존한다.
집필의 필수 `maxCredits`는 [서버 최종 예약](../../apps/api/src/modules/membership-wallet/studio-credit-reservation-limit.ts)과 기존 예약액에 집행한다. 기존 chat API에서는 선택형이다.
상한 초과는 추론·차감 없이 거절하고 capture는 예약액을 넘지 않는다. 기존 유료 운영 게이트·무료 풀 동의를 유지한다.
비용 상한 승인은 원고 외부 전송 동의가 아니다. 서버는 요청으로 들어온 `dataClass`·`openRouterPolicyVersion`의
[기존 조건부 idempotency hash](../../apps/api/src/modules/studio-ai/studio-ai-idempotency.ts)와 명시된 `maxCredits`의 조건부 hash를 함께 유지한다.
[자동 공급자 선택](../../apps/api/src/modules/studio-ai/studio-ai-exchange.ts)에서 별도 전송 동의가 없으면 OpenRouter를 제외하며, 비용 승인만으로 전송 동의를 자동 부여하거나 승격하지 않는다.
생성·청구·계정 저장·기기 영수증을 구분하고 정산 실패는 원고 보존과 `unknown/reconciliation_required`, 영수증 실패는 `save_only`로 처리한다.
실행·원격 쓰기를 다시 보내지 않는 원장과 단독 복사본의 계약 부재 거절은 [계정 실행 안내](../../tools/toonstudio-mcp/account-writing.md)를 따른다. 실제 계정·유료 제공자·배포는 미검증이다.

## 9. 범위별 검증의 근거와 재검증 방법

아래 결과는 각 변경 시점의 범위별 증거다. 서로 중복되는 테스트 실행을 전체 통합 통과 수로 합산하지 않는다.
아래 표의 제품 체크포인트는 `92078120ef5df2ae1331f78453a160f73877bfb2`다. 당시 전체 웹·API 타입·빌드·bundle·원격 CI·운영 검증은 후속 확인 대상이었으며, 이후 통합 상태는 §11과 구분한다.
앞선 `fc17ad86` 계열 검사와 이번 `ba190c4d` 이후 검사를 구분해 기록한다. 예전 검사 수치가 새 변경 전체를 포함한다는 뜻은 아니다.

### 2026-12-09 `92078120` 시점의 직접 검증

파일 수는 각 담당 범위의 제품 소스와 직접 테스트를 합친 수다. 고유 테스트 수는 해당 체크포인트의 배치별 실행에서 중복을 제외한 범위이며 단일 합본 실행이나 아래 전체 행의 합계를 뜻하지 않는다.

| 범위 | 당시 확인 결과 | 근거와 실행 경계 |
| --- | --- | --- |
| World 연결·작품별 선택 | **37파일, 14 suites / 고유 112 tests**, 최종 ESLint·diff 통과 | `world-completion-verify/world-source-files.json`, `direct-tests.log`, `consumer-tests.log`, `final-direct-tests.log`. 검토·사본 저장 ACK·실패 재시도·현재 원고 보존·인증 전환·API/파생 세션/편집기 왕복 |
| 시나리오 저장 | **26파일, 10 suites / 고유 92 tests**, 최종 ESLint·diff 통과 | `comic-integration-verify/motion-storage-files.txt`, `motion-storage-final.log`, `motion-binding-bar-final.log`, `motion-storage-final-lint.log`. 실제 SQLite WASM의 CAS/readback과 소비자의 비동기 ACK, 계정·인증 세대·마운트 fence, A→B→A의 미저장 원고 보존 |
| 레이어·레시피 저장 | **23파일, 12 suites / 고유 90 tests**, 최종 ESLint·diff 통과 | `comic-integration-verify/generative-owned-files.json`, `generative-all-direct.log`, `generative-recipe-final.log`, `generative-collab-ui-final.log`. 실제 SQLite WASM·제품 OPFS 자산 API, RGBA·provenance 복원, CAS 충돌·결과 불명확 ACK·명시적 legacy 읽기·실제 비동기 소비자 |
| World 선택의 서버 왕복 | **실제 disposable PostgreSQL + 서명 인증 HTTP 14 / 14**, API 계약 **12 tests** 통과 | [세션·바이블 통합 검사](../../apps/api/src/modules/studio-ai/studio-ai-visual-bible-publication.integration.test.ts), `comic-integration-verify/world-selection-postgres-verified.log`, `world-selection-api-contract.log`. 잘못된 선택을 HTTP 400으로 변환하는 경계를 수정하고 payload 왕복·다른 계정 404·CAS 409·롤백을 확인. 이전 바이블 10개를 포함하므로 합산하지 않음 |
| 선택적 원고 codec | **3 suites / 123 tests** 통과 | `comic-integration-verify/comic-codec-lazy-tests.log`. 이전 8파일 preview 검증과 같은 직접 회귀이며 중복 합산하지 않음. 순수 모듈 로드의 한 번 재시도이고 공급자 재호출이 아님 |
| 공용 SQLite 원자 CAS | **5 suites / 86 tests**, 8개 진입·319개 전이 파일 타입·ESLint 통과 | [조건부 쓰기 계약](../../apps/web/src/domains/creator/storage/studio-local-conditional-writes.ts). 실제 WASM의 두 연결 경쟁·롤백·재개방 및 Worker 응답 유실을 확인. 위 저장 도메인의 테스트 수와 별도 합산하지 않음 |
| 저장 권한 경계·구조 | 저장 경계 **22 tests**, 동결된 전체 소스의 architecture 게이트 exit 0 | 새 browser KV 쓰기 허용 0. 고정 DB의 명시적 readonly 읽기만 검토. eager graph **17.48 MiB / 17.53 MiB**, 정적 모듈 **1,713개**. 상한·기준선 불변 |
| CI 타입 검사 비용 분할 | **4파일**, Node **35 tests**·CI 계약 **고유 21 tests**, ESLint·diff 통과 | `comic-integration-verify/typecheck-partition-regression.log`, `typecheck-partition-ci-contracts.log`, `typecheck-partition-ci-checkout-recheck.log`, `typecheck-partition-eslint.log`. 초기 CI 계약의 환경 오류 1개는 의존성 복구 뒤 해당 파일의 7개 테스트를 재실행해 통과. 검사 범위·완료 조건은 그대로이며 실제 전체 CI 110분 내 완료 여부는 아직 미확인 |

해당 시점의 UI 근거는 실제 제품 컴포넌트와 13개 제품 CSS 레이어를 사용하는 브라우저 fixture다.

| 범위 | 조합·화면 상태 | 결과·근거 |
| --- | --- | --- |
| World | 한국어/영어 × light/dark/contrast × 375·768·1440px, **18조건·72상태** | 넘침·잘림·깨진 이미지 0, 최소 대비 **6.3847:1**, 터치 **44px**. `world-completion-verify/results.json`, `browser-check.log`, `verification-notes.md` |
| 시나리오 저장 | light/dark/contrast × 375×812·1440×900, **6조건·24상태** | 넘침·잘림·겹침 0, 최소 대비 **4.553:1**, 터치 **44px**. `motion-storage-ui-verify/results.json`, `comic-integration-verify/motion-storage-browser.log` |
| 레이어·레시피 가져오기 | light/dark/contrast × 375×812·1440×900, **6조건·24상태** | 대기·이전 원고 검토·저장 오류·128개 레시피 검토. 넘침·잘림·화면 경계 위반·콘솔/네트워크 오류 0, 최소 대비 **7.651:1**, 터치 **44px**. `comic-legacy-import-ui-verify/results.json`, `browser-check.log` |

World 브라우저의 저장·AI는 fixture이며 전체 라우터·실제 로그인·API 저장 E2E가 아니다.
배경/이미지 설명은 공용 검토 UI에 같은 source 계약을 전달했으며, 실제 배경 팝오버·설명 dialog의 전체 브라우저 여정까지 실행한 것으로 표시하지 않는다. 설명 dialog의 인증·결과 연결은 직접 테스트로 확인했다.
시나리오 UI의 I/O 오류는 fixture이며 실제 SQLite 저장·ACK는 직접 검사로 별도 확인했다.
레이어 가져오기 UI는 실제 브라우저 IndexedDB의 readonly 읽기를 실행했지만 저장 오류 callback은 fixture다.
레이어의 직접 검사는 실제 SQLite WASM과 제품 OPFS 자산 API를 사용하되 OPFS 파일 시스템 포트는 메모리 fixture이므로 브라우저 종료 후 네이티브 OPFS 내구성까지 확인했다는 뜻은 아니다.
이 브라우저 검사들의 외부 네트워크·유료 공급자·결제 호출은 0이며 운영 DB·배포 검증을 대신하지 않는다.

### 앞선 기능별 검증과 체크포인트

| 범위 | 확보한 증거와 한계 |
| --- | --- |
| 집필 계약·실행 | [65×17 계약](../../packages/contracts/src/studio-story-tool-contract.test.ts)과 [자체 지침](../../packages/contracts/src/studio-comic-art-styles.test.ts) 2 suites / 13 tests 재검증. 취소·인증 전환·기록 저장·실제 route는 별도 범위 회귀 |
| 내장 집필·컷 추가 | [집필 패널](../../apps/web/src/domains/creator/story-tools/StudioStoryToolsPanel.test.tsx)·[작업대](../../apps/web/src/domains/creator/ai/StudioComicDraftWorkbench.test.tsx)·[검토 계약](../../apps/web/src/domains/creator/ai/studio-comic-draft-review.test.ts) 3 suites / **28 tests**, 8파일 ESLint 통과. auth 전달 정리 후 패널 12개를 재확인했으며 중복 합산하지 않음. 세션·인증 fence, 교체/추가/취소, 12,000자 무절삭, 24컷·2 MiB·ID 충돌·기존 후보 보존 |
| 원고 헤더·기록·자동 언어 | 파서 **59 tests**, [집필 화면](../../apps/web/src/domains/creator/story-tools/StudioStoryToolsPage.test.tsx) **11 tests**, 설정 **9 tests**, 장면 계약 **26 tests**, 기획 **16 tests** 각각 통과. 기록의 도구/입력/언어/결과 복원, 다른 도구 입력 보존, suffix·Cut·굵은 헤더, `auto` 및 원문 AI 0회 경로 확인. 서로 다른 실행의 개수를 통합 게이트 수로 합산하지 않음 |
| 빈 컷 템플릿 | 직접 2 suites / **29 tests**, 4파일 ESLint 경고 0. 실제 Chromium **8개 다운로드**에서 4종 PNG의 시그니처·3300×2550·프레임 픽셀, 4종 PDF의 헤더/EOF/xref·1쪽·내장 크기 확인. light/dark/contrast × 1440×900·375×812 **6조건**, 최소 대비 **15.35:1**, 버튼 최소 44px, 넘침·잘림·브라우저 오류 0 |
| 당시 compose 화면 | 실제 Workbench·내장 집필·페이지 버전과 13개 CSS 레이어를 light/dark × 375×812·768×1024·1440×900 **6조건**에서 확인. 템플릿·캐릭터 삽입·원문 언어·컷 수·집필 교체/추가/취소·컷 append·실제 PNG 페이지 미리보기/복귀 통과. 최소 대비 **5.6717:1**, 터치 44px, 넘침·잘림·깨진 이미지·콘솔/네트워크 오류 0. AI는 명시적인 고정 응답 fixture. 정상 적용 직후 잘못된 stale 안내를 제거한 뒤 패널 12개와 light 375px 실제 흐름을 재확인 |
| 페이지 버전 | 페이지 버전 계약 13·UI 7·후보 계약 7·실제 이미지 executor 20의 **47 tests** 통과. 기존 세션/기기 보관 7개 추가 통과. 동일 생성 묶음의 완성성·복귀·stale/auth guard·batch ID hydrate 확인. 담당 변경 18파일 ESLint 통과. 실제 공급자 재생성·전체 앱 브라우저 검증은 포함하지 않음 |
| 네이티브 페이지·파일 왕복 | helper **4 tests** 통과. 실제 host 가져오기·적용 함수와 실제 Konva 프레임/말풍선/텍스트 노드, 제품 raster orchestration을 실행해 원문 Page 2·4를 2개 네이티브 페이지로 추가. PNG 2개·2쪽 PDF·4쪽 ZIP 생성 및 기존 ZIP 이미지 importer의 4개 PNG 바이트 완전 일치 확인. 아래 실행 경계 참고 |
| 원문·재배치 | [파서](../../apps/web/src/domains/creator/ai/studio-comic-script-import.test.ts), [실제 재배치](../../apps/web/src/domains/creator/cuttoon-edit/studio-host-canvas-element-helpers.test.ts)의 배경 오분류·긴 대사 회귀 |
| 이미지·World 실행 | [실제 executor 회귀 25개](../../apps/web/src/domains/creator/ai/studio-comic-image-world-runtime.test.ts): 인증 세대, 컷별 준비, 권리 거절, 참조 전달, snapshot/digest stale. 아래 병합 후 34개 실행에 포함되므로 합산하지 않음 |
| World 네이티브 통합 | 8 suites / 60 tests: metadata 왕복·컷 snapshot·인물/장소 참조 전달·인증 변경 취소 확인. 위 범위와 합산하지 않음 |
| 기획 세계관 가져오기 | `fb549c051`의 [실제 기기 프로젝트 선택](../../apps/web/src/domains/creator/ai/world/StudioComicWorldProjectPicker.test.tsx) 8 tests: 명시 선택·미리보기·복사·원본 변경·계정 전환·저장 재시도 |
| 캐논 DB | [실제 임시 PostgreSQL 7개](../../apps/api/src/modules/me/me-character-canon.integration.test.ts): 추가형 migration·CAS·계정 격리·쿠키/CSRF·복원 |
| 캐릭터 유형·지침 | 13 suites / 고유 **135 tests**, 25파일 ESLint. 실제 JSON→선택→캐논/CAS·snapshot·프롬프트 연결. 아래 UI와 중복 합산하지 않음 |
| 병합 후 클라이언트·전송 동의·캐논 | 3 suites / **34 tests** 통과. 로컬 실행 증거: `comic-archetype-ui-check/merged-transmission-canon-tests.log`. 유형·지침 검사와 별도 합산하지 않음 |
| Visual Bible DB | [실제 임시 PostgreSQL 10개](../../apps/api/src/modules/studio-ai/studio-ai-visual-bible-publication.integration.test.ts): 게시·세션·승인 원자성, 경합, 권리 철회, 실패 롤백 |
| World DB | [실제 임시 PostgreSQL 12개](../../apps/api/src/modules/me/me-comic-world.integration.test.ts): migration 재적용·ACL·CAS·계정별 복원·인스턴스·저장 실패 |
| 개인 차단 서버 | 실제 disposable PostgreSQL 2 suites / **12 tests**, unit 4 suites / **15 tests**, 14파일 ESLint. 인증·양방향 차단·pagination·집계·읽기 실패 후 재시도 확인 |
| 커뮤니티·메시지 화면 회귀 | Community 7 suites / **50 tests**, MessagesPage 관련 2 suites / **10 tests** 통과. 아래 초안 회귀와 중복 합산하지 않음 |
| 게시글·댓글 초안과 프로필 | 8 suites / **57 tests** 통과. 이후 동일 계정 인증 갱신의 800ms 경계를 보강한 제출 suite **11 tests**도 통과. 후자는 기존 7개와 추가 4개를 포함하므로 57+11로 합산하지 않음. 기록: `bible-publication-verify/community-drafts-final-privacy.log`, `bible-publication-verify/community-draft-same-actor.log` |
| MCP | [프리셋](../../tools/toonstudio-mcp/tools-story-writing.test.mjs)·[로컬](../../tools/toonstudio-mcp/local-text-host.test.mjs)·서버·창작 보조·[계정 host](../../tools/toonstudio-mcp/account-host.test.mjs)·[계정 tools](../../tools/toonstudio-mcp/account-tools.test.mjs) 6파일 Node **85 tests**. 기존 56개를 포함하므로 합산하지 않음. 실제 계정 API는 fetch 대역 |
| 서버 비용 상한 | 병합 후 [실제 chat 서비스](../../apps/api/src/modules/studio-ai/studio-ai-credit-limit.test.ts)·기존 service·charge·idempotency·[지갑 경계](../../apps/api/src/modules/membership-wallet/studio-credit-reservation-limit.test.ts) 5 suites / **109 tests** 통과. 최종 견적·예약 재사용·capture·정산 실패·송신 전 사용량 해제·외부 전송 동의 경계. 실제 유료 호출·운영 DB 정산 아님 |
| DB 실행 등록·병합 정합성 | main `7795b6b` 재통합 후 migration manifest **160개**, PostgreSQL 실행 등록 **46 suites**. 이전 병합 관련 scripts 2 suites / **46 tests** 통과 기록과 새 번호 정렬 검증은 구분. 등록 수는 전체 DB 스위트 실행 통과 수가 아님 |
| 변경 범위 정규 단위 게이트 | `run-changed-unit-tests.mjs --base=origin/main` 별도 실행에서 Node **63 tests**, Vitest **10 suites / 89 tests** 통과. 게이트 정책상 대형·상한 초과 100파일은 원격 CI 대상이며 전체 실행 통과로 합산하지 않음 |
| 이전 전체 변경 lint·시크릿 | 변경 소스 **280파일**을 같은 공식 ESLint 설정으로 순차 검사한 뒤 전체 변경 명령 재실행 통과, 시크릿 **294파일** 통과. 이번 추가 파일까지 포함한 최신 정규 게이트 완료와 구분 |
| 마지막 API 공통 코드 정리 | JSON 쓰기 3개 경로의 중복만 제거. [API 계약](../../apps/web/src/platform/api.test.ts)·[오류 문구](../../apps/web/src/platform/api-error-copy.test.ts)·[인증 세대](../../apps/web/src/domains/auth/public/session/auth-session-api-scope.test.ts) **3 suites / 49 tests** 통과. 요청 시점 문구·본문·취소·시간 제한·재시도·401 처리 유지 |
| API 공유 계약 staging | [실행 자산 준비](../../scripts/stage-api-workspace-runtime.mjs)·[직접 회귀](../../scripts/stage-api-workspace-runtime.test.mjs) **Node 32 tests**와 ESLint 통과. 원본 `.mjs`를 CJS로 출력하고 독립 plain Node `require`·크레딧 상한을 확인했다. 자산 누락 시 verify와 runtime 모두 거절한다. 뒤이어 실제 API 전체 빌드 exit 0, 1,672개 컴파일 파일·5,073개 import·native 모듈 로딩·legal-policy 7개 및 실제 dist의 크레딧 상한 검증을 확인 |
| 이전 구조·진입 크기 게이트 | 앞선 정규 pre-push에서 architecture·문서·배치·도메인 경계·파일 크기·eager graph·유래 코드 격리·workspace links 통과. 당시 앱 셸 **1,101,060B / 한도 1,101,080B**, 전체 정적 모듈 1,713개. 기준선·한도 수정 없이 HTTP 쓰기 중복 314B 제거. 새 lazy 연결을 포함한 현재 수치는 최신 게이트로 확정 |
| 모바일 저장 상태·선택적 codec | `2967927a` + 검증 patch SHA-256 `79ee6a3beb80c2c5b427a4c59b7a573432a02dd5e31556c4daaf22efb7f4e136`에서 원래 `studio-manuscript-offline-chrome.spec.ts`의 `1440·1280·390` 실제 전체 앱 검사, `build:bundle`, `check:studio-bundle` 모두 exit 0. Mac의 실제 제품 폰트를 사용했으며 기대값·시간 제한·번들 기준선을 완화하지 않았다. 별도 UI fixture 24조건·72상태의 최소 대비 6.3095:1, 잘림·넘침·겹침 0도 확인. codec 직접 회귀는 3 suites / 123 tests이며 공급자 호출 재시도 없이 순수 모듈 로드만 한 번 재시도 |
| UI | 1440×900·375×812 × light/dark/contrast의 **6조건**. 캐논·집필·도입부·기획 세계관 가져오기 등 범위별 컴포넌트 fixture 증거에 한정 |

UI 기준은 가로 넘침 0, 잘림·깨진 이미지·콘솔/네트워크 오류 0, 본문 대비 4.5:1 이상, 44px 터치 영역이다.
6조건은 화면 검증 조합이며 전체 사용자 여정 6개나 실제 공급자 추론 6회를 뜻하지 않는다.
기획 세계관 가져오기의 6조건도 확인했다. 해당 World 컴포넌트의 18조건은 위 표에 기록했으며 표지·compose의 로그인부터 영속 저장까지 이어지는 전체 여정은 별도다.
캐릭터 유형 선택·등록·IndexedDB 복원은 실제 13개 CSS 레이어로 6조건을 확인했다. 최소 대비 dark 6.396:1·light 5.577:1·contrast 12.627:1, 넘침·잘림·오류 0, 터치 44px 이상이다.
개인 차단 확인·메시지 설정의 해제는 실제 클라이언트 연결로 같은 6조건을 통과했다.
최소 대비 dark **6.781:1**·light **6.156:1**·contrast **15.603:1**, 넘침·잘림·깨진 이미지·오류 0, 터치 44px 이상이다.
기록은 `community-block-verify/results.json`과 `community-block-verify/browser-domain-final.log`다.
제공자 fixture와 로컬 HTTP fixture는 실제 AI 생성 품질·유료 청구·운영 계정 왕복의 증거가 아니다.

### 네이티브 페이지·파일 검증에서 실제로 실행한 경계

검증 디렉터리는 `/workspace/scratch/639138d21458/comic-native-export-verify`다.
`extract-host-handlers.mjs`가 현재 `StudioCuttoonEditorHost.tsx`에서 `onImportScenarioProductionPlan`과
`onApplyScenarioPreview`를 AST로 추출한다. 함수별 SHA-256은 `host-source-evidence.json`에 기록했다.
새로 작성한 대체 렌더러가 아니라 제품의 `StudioFramePanel`·`StudioKonvaBubbleNode`·`StudioKonvaTextNode`,
실제 Konva Stage, `waitForStudioCaptureReady`와 `createStudioRasterExportOrchestration`을 사용했다.
이미지가 있는 frame은 제품 Skia의 지원 범위 밖이므로 정본인 `konva-compatibility` 경로로 캡처된 것을 확인했다.

- 원문 페이지 `[2, 2, 4]`를 `[기존 앞, 2페이지 원고, 4페이지 원고, 기존 뒤]`로 적용했다. 현재 페이지는 첫 삽입 페이지다.
- `commitPages` 호출은 **1회**, 현재 페이지의 요소 `commit`은 **0회**다. 앞뒤 페이지의 객체·값과 원문·씬·handoff를 보존했다.
- 저장 거절 시 실제 적용 함수는 오류만 알리고 원고·preview·현재 페이지를 정리하지 않았다.
- PNG 2개는 각 **720×1080**이며 “기다렸어.”·“편지를 가져왔어.”·“출발하자.” 대사를 실제 출력 이미지에서 확인했다. 3컷의 시험 이미지 색도 픽셀로 대조했다.
- PDF는 **2쪽**, 각 MediaBox **540×810pt**다. 실제 헤더·EOF·xref와 페이지 수를 확인했다.
- 검증 ZIP은 앞뒤 원고까지 **4쪽**이다. 제품 `importStudioCbz`로 다시 읽은 PNG 네 장은 인코딩 원본과 바이트가 모두 같다. 레이블·순서·크기도 보존했다.
- PDF/ZIP 범위 캡처 뒤 현재 페이지·선택·마스터 모드와 busy 상태가 복원됐다. 모델 호출과 브라우저 오류는 0이었다.

ZIP 이미지 importer는 이 파일에 `ComicInfo.xml`이 없고 `manifest.json`·`README.txt`가 이미지가 아니라는 안내를 반환한다.
이는 확인한 ZIP 형식의 차이이며 페이지 이미지 손실을 뜻하지 않는다. 래스터 파일의 재가져오기가 편집 가능한 대사 레이어의 복원이라는 뜻도 아니다.
이 실행은 **실제 제품 함수·노드·코덱의 통합 fixture**다. 전체 앱의 로그인·라우팅·저장 UI,
실제 `commitPages` 내부의 영속 저장·Undo 엔진, 원격 협업이나 운영 계정 왕복까지 실행한 E2E로 표시하지 않는다.
결과는 `results.json`, 파일은 `downloads/`, 화면은 `screenshots/`에 남겼다.
빈 컷의 별도 근거는 `/workspace/scratch/639138d21458/comic-blank-template-verify/results.json`과 같은 디렉터리의 다운로드·화면 자료다.

`2967927a`·`92078120` 체크포인트 당시의 타입 검증 기록은 다음과 같다. 범위 검사나 실행 환경 복구를 후속 HEAD의 전체 게이트 통과로 바꾸어 표시하지 않는다.

| 검사 | 당시 결과 | 당시 필요한 후속 확인 |
| --- | --- | --- |
| 공식 전체 웹 | 최초 12개 진단을 수정한 뒤 `2967927a`의 정상 pre-push에서 **35,071 / 35,071파일, 진단 0**, 전체 훅 exit 0 | 후속 World·저장·codec·CI 실행 변경을 통합한 `92078120`의 정규 전체 타입은 별도 확인한다. 이전 체크포인트의 통과가 새 HEAD·원격 CI·배포를 대신하지 않음 |
| 공식 전체 API | 공유 `.mjs` 계약의 선언 경로를 보강한 뒤 **3종 tsconfig 모두 exit 0** 확인. 별도 staging Node 32개·ESLint 통과 | 해당 체크포인트의 실제 전체 API 빌드도 exit 0. dist의 런타임 의존성과 크레딧 상한을 확인했다. 후속 World HTTP 입력 수정까지 포함한 새 HEAD의 정규 게이트는 별도 확인 |
| 이전 웹 범위 타입·구조 | `adaf1decc`의 기능 통합 전 **38개 진입 파일·2,883개 전이 파일, 진단 0**. 당시 architecture 전체 통과 | 실제 검사한 범위의 타입 증거다. 위 최신 architecture 통과와도 구분하며 새 HEAD의 전체 웹 타입·빌드·원격 CI 통과로 바꾸어 표시하지 않음 |
| 이전 Cloud 전체 검사 | 웹 heap 3,072 MiB·worker 1의 프로그램 로드에서 SIGKILL/exit 2, API 2 GiB 실행에서 exit 137, 1.5 GiB에서 heap OOM/exit 134 | 당시 자원 제약 기록을 보존한다. 현재 충분한 환경의 실행 결과를 대신하지 않음. `comic-integration-verify/final-full-web-typecheck.log`, `final-normal-pre-push.log`, `full-api-typecheck-merged.log` |
| 이전 새 모듈 범위 타입 | 공식 changed-only 검사: 새 소스 6개와 전이 의존성 **894파일, 진단 0**. `comic-integration-verify/final-leaf-typecheck.json` | 지정한 소스 범위의 통과이며 전체 웹 타입 검사와 구분 |
| 이전 UI 범위 타입 | 공식 changed-only 검사: UI 소스 4개와 전이 의존성 **934파일, 진단 0**. `comic-integration-verify/final-ui-leaf-typecheck.json` | 앞선 모듈 범위와 의존성이 겹치므로 파일 수를 합산하지 않음 |
| 이전 API 클라이언트 범위 타입 | 공식 changed-only 검사: `platform/api.ts`와 전이 의존성 **313파일, 진단 0**. `comic-integration-verify/final-api-client-typecheck.json` | 공통 쓰기 정리의 타입 증거이며 전체 웹 통과와 구분 |
| 이전 World 범위 타입 | World 2,376파일 검사에서 발견한 location null·storage removeItem·dotAll 3진단은 `06f94cb55`에서 수정. 해당 과거 검사와 최신 범위 검사는 별도 증거 | 이전 수정 커밋이나 좁은 검사 결과를 최신 전체 웹 통과로 표시하지 않음 |

### CI 타입 검사 분할의 변경과 미확인 성능

이전 main의 전체 타입 job은 110분 제한까지 실행했으나 34,879개 중 24,805개를 검사한 상태에서 끝났으므로 전체 통과가 아니다.
프로세스 재활용 때 같은 전체 AST를 다시 읽는 비용을 줄이기 위해 [비용 분할 helper](../../scripts/lib/typecheck-shard-partition.mjs)를 분리했다.
기존 비용 정의를 그대로 사용해 실패 그룹을 비용 기준으로 나누고, 아직 실행하지 않은 그룹만 감소한 바이트 예산으로 다시 묶는다.
`skipLibCheck`가 켜져 비용이 0인 선언 파일도 checked coverage에 남는다. `skipLibCheck:false`의 일반 선언 파일은 비용에서 제외하지 않으며 기존 `skipDefaultLibCheck`의 기본 라이브러리 비용 정의도 유지한다.
비용 0 그룹도 실제 OOM이면 파일 수로 나누고, 끝내 단일 파일에서 실패하면 미완료로 종료한다.
진단 수집·입력 fingerprint·전체 coverage·완료 조건·메모리 재활용 임계치·110분 시간 제한은 바꾸지 않았다.

[직접 회귀](../../scripts/typecheck-shard-partition.test.mjs)는 실제 TypeScript의 단일 실행과 진단·fingerprint 일치를 비교한다.
실제 2,593파일 identity에서 첫 그룹 OOM을 가정한 분할 계산은 동일한 2,593개 고유 coverage를 유지하며 재실행 그룹 수를 38개에서 14개로 줄였다.
이는 `comic-integration-verify/typecheck-partition-analysis.json`의 **실행 계획 비교**이며 전체 앱 타입 검사 시간의 실측이 아니다.
GC 변경이나 검사를 건너뛰는 대체 경로는 추가하지 않았다. 새 helper의 회귀를 기존 CI Node 검사 줄에 추가했고 기존 검사도 모두 유지했다.
새 HEAD가 실제 전체 CI에서 110분 안에 끝나는지는 아직 확인해야 한다.

대표 재검증 명령은 다음과 같다. 기존 의존성과 로컬 PostgreSQL 실행 환경을 준비한 뒤 사용한다.

```sh
pnpm exec vitest run packages/contracts/src/studio-story-tool-contract.test.ts packages/contracts/src/studio-comic-art-styles.test.ts apps/web/src/domains/creator/story-tools --maxWorkers=1
pnpm exec vitest run apps/web/src/domains/creator/ai/studio-comic-image-world-runtime.test.ts --maxWorkers=1
node --test --test-concurrency=1 tools/toonstudio-mcp/tools-story-writing.test.mjs tools/toonstudio-mcp/local-text-host.test.mjs tools/toonstudio-mcp/server.test.mjs tools/toonstudio-mcp/creative-assist.test.mjs tools/toonstudio-mcp/account-host.test.mjs tools/toonstudio-mcp/account-tools.test.mjs
node scripts/run-local-exhaustive-suite.mjs --postgres-only --suites apps/api/src/modules/me/me-comic-world.integration.test.ts
```

DB 스위트는 운영 DB가 아닌 disposable PostgreSQL에서 실행한다. 환경에 따라 POSTGRES_BIN_DIR를 지정한다.
검증·운영 적용의 정본은 테스트 소스, 최종 CI 결과, migration manifest, 배포 원장이다.

## 10. 앞선 원격 인계 이력과 검증 경계

이 절의 원격 관찰과 후속 과제는 명시된 체크포인트 당시의 기록이다. 이후 제품 HEAD와 현재 남은 통합 단계는 §11을 따른다.

이전 Cloud의 정상 push는 Git 인증 정보를 읽지 못해 훅 진입 전 exit 128로 종료됐다.
`comic-integration-verify/normal-push.log`와 이후 메모리 부족으로 중단된 pre-push 로그는 당시 기록으로 보존한다.
이번 재개에서는 32 GiB Mac의 GitHub 인증·정규 검증 경로를 확보해 실제 전체 타입 진단을 수정했다.
`2967927a`의 일반 push는 2026-12-09 18:08 KST에 exit 0으로 끝났고 원격 SHA 일치를 확인했다.
[PR #3414](https://github.com/blue45f/toonstudio/pull/3414)를 열었으며 해당 체크포인트의 [PR CI](https://github.com/blue45f/toonstudio/actions/runs/48268162103)는 조회 당시 진행 중이었다. 이 과거 관찰을 현재 원격 상태로 간주하지 않는다.
당시 후속 제품 커밋은 로컬 `92078120ef5df2ae1331f78453a160f73877bfb2`까지 통합했다. 해당 HEAD의 정규 pre-push·원격 SHA·필수 CI는 당시 후속 확인 대상이었다.
실제 웹 빌드·bundle 검사는 §9의 명시된 8파일 patch 범위에서 통과했다. 병합·새 main 필수 CI·운영 반영은 아직 완료하지 않았다.

2026-12-09 **17:30 KST**에 GitHub를 읽기 전용으로 확인한 상태는 다음과 같다.

| 원격 대상 | 관찰한 상태 |
| --- | --- |
| main | `7795b6be1406f59a2a00cb79f7d9a392e6cbbcaa`. 작업 브랜치에는 `ba190c4d`로 통합되어 있음 |
| 해당 main push CI | [run 48251768498](https://github.com/blue45f/toonstudio/actions/runs/48251768498), 16:24:43 KST 생성 뒤 `pending`, 조회한 job 목록은 0개. `core`·`verify` 완료 증거 없음 |
| 최근 운영 배포 실행 | [run 48253093651](https://github.com/blue45f/toonstudio/actions/runs/48253093651), `Verify main SHA & required CI gates` 실패. GHCR 생성·API·정적 웹·후속 smoke는 모두 `skipped` |
| 기능 브랜치 | 17:30 조회 당시에는 push 전이었다. 이후 `2967927a` push와 PR #3414 생성은 별도로 확인했으며 위 main 실행들을 이번 기능의 원격 검증으로 표시하지 않음 |

`pending`은 성공이나 취소가 아니며 runner 부족으로 원인을 단정하지 않는다.
CI·배포 실행을 취소하거나 재실행하지 않았고 필수 게이트를 우회하지 않았다.

- **실제 공급자·모델:** 17언어·23지침·인물/장소 일관성, 실제 참조 이미지 품질, 인증·한도·비용의 운영 호출 검증.
- **당시 통합 게이트:** `2967927a`의 전체 웹·API 타입과 정상 pre-push, 모바일·codec 8파일 patch의 실제 앱 E2E·웹 빌드·bundle 검사는 통과했다. World·저장·비용 분할을 포함한 `92078120`의 직접 회귀·UI·전체 architecture도 통과했으나, 이 HEAD의 전체 타입·정규 pre-push·빌드 및 원격 `core`·`verify` 결과는 당시 별도 확인 대상이었다. 타입 job의 실제 110분 내 완료도 해당 기록에서 확정하지 않았다.
- **전체 앱 여정:** §9의 실제 함수·렌더러·코덱 통합은 확보했다. 로그인·라우팅·영속 저장·Undo·협업까지 포함하는 전체 앱 E2E는 별도다.
- **운영 배포:** 최신 main 40자리 SHA의 필수 CI, 운영 DB migration/권한 적용, 배포 후 스모크·복구 대상 확인.
- **최근 세 영역의 전체 검증:** 캐릭터 50종 선택·쓰기 지침, 개인 커뮤니티 차단, 계정 MCP·서버 비용 상한은 정상 커밋·브랜치 통합과 범위별 회귀를 확보했다. 이 증거로 최신 전체 타입·pre-push 게이트·실제 공급자와 운영 계정 왕복을 완료로 표시하지 않는다.
- **계정 MCP 운영 연결:** 실제 서명 세션 공급·권한·provider·정산 왕복은 미검증이다. 새 OAuth 발급, 전체 기기 캔버스 업로드, 이미지 생성·게시·충전까지 구현했다고 표시하지 않는다.
- **원격 인계:** `2967927a`의 원격 SHA 일치와 PR #3414 생성은 확인했다. 후속 수정의 push·필수 CI·병합 결과를 확인하기 전 최종 인계 완료로 표시하지 않는다.
- **비교 한계:** 공개 사이트 관찰만으로 비공개 기능까지 모두 역공학했다거나 경쟁사와 동일한 결과를 보장하지 않는다.

### main `7795b6b`와 당시 PR CI의 저장·표시 계약 보정

이전 main CI에서 발견한 오류는 해당 소스가 main `7795b6b`와 동일함을 먼저 대조했다.
표시 수치·접근성 이름·초점 복귀 타입·사전 키·크롤러 UA의 낡은 테스트 가정을 실제 계약에 맞춰 보정했다.
관련 5 suites / 61 tests와 제품 2 suites / 58 tests가 통과했으며 기존 동작 assertion을 삭제하거나 완화하지 않았다.

이후 원격 PR CI의 남은 경로 수집 실패를 `997b9e379`에서 보완했다.
학습 콘텐츠의 `const`·별칭 import·중첩 spread를 실행 없이 정적으로 해석하고 실제 선언 파일의 출처를 유지한다.
알 수 없는 값·가변 배열·함수 실행·순환·외부 또는 저장소 밖 import는 계속 거절한다.
집필 도구와 커뮤니티 참여 경로를 각각 atelier·gallery의 명시 분류에 연결했다.
실제 정본 재집계는 앱 선언 **365**, 확장 URL **509**, 학습 URL **77**, Studio 등록·별칭 **58**, wildcard 위임 **5**다.
기존 491 URL에서 늘어난 18개는 앱 경로 2개, 연출 수업 14개, 연출 실습·학습 과정 각 1개다.
원래 전체 경로 고유성·존재 assertion을 유지하고 14개 수업의 원본 출처와 새 경로의 민감 query 보호를 추가 확인했다.
직접 Node **9 tests**, 관련 Vitest **3 suites / 47 tests**, 수정 5파일 ESLint와 diff 검사가 통과했다.
이 보정의 직접 검증은 새 HEAD의 정규 pre-push·원격 CI·배포 검증과 구분한다.

원고·레시피·시나리오의 신규 browser KV 쓰기를 제거하고 SQLite 정본과 OPFS 자산 경계로 옮겼다.
공용 `kvCompareAndSet`은 단일 `BEGIN IMMEDIATE` 안에서 원문을 비교하고 쓰거나 삭제한다.
실제 SQLite WASM의 두 연결 경쟁·롤백·재개방 및 Worker 응답 유실을 포함한 5 suites / 86 tests,
8개 진입 파일·319개 전이 파일 타입 검사와 ESLint를 통과했다.

레이어 저장은 계정·문서 범위, 최대 128레이어 provenance와 RGBA typed array를 보존한다.
호출 시점의 원고를 먼저 복사하고 이미지 길이·digest를 검증한다. 이전·현재·새 OPFS 참조를 합친 뒤 SQLite manifest를 CAS로 저장하며 ACK 뒤에만 참조를 줄인다.
결과 불명확 ACK에서는 가능한 두 결과의 참조를 모두 보존하고 자동 저장을 멈춘다. ACK 뒤 참조 축소 실패는 안전한 여분 참조를 남기며 이미 확인된 저장 성공을 실패로 뒤집지 않는다.
레시피 저장·실제 소비자는 비동기 ACK를 기다린다. 빈 layer ID·잘못된 레시피는 성공처럼 현재 값을 반환하지 않고 오류로 거절한다.

시나리오의 원고·노드 설정·실행 수율 기록도 SQLite의 조건부 쓰기를 사용한다.
손상 원문과 복구 기록은 같은 원장 값의 CAS로 보존하며 저장 충돌을 무시하거나 메모리 대체 저장을 성공으로 표시하지 않는다.
실제 소비자의 저장 성공은 ACK 뒤에만 표시하고 계정·authGeneration·마운트 경계가 달라진 응답을 반영하지 않는다.
A→B→A 또는 같은 계정의 새 인증 세대에서도 현재 편집·미저장 원고를 지키는 직접 회귀를 통과했다.

이전 기기 자료는 제품 부팅에서 자동 이관하지 않고 명시적 가져오기로만 읽는다.
`legacy exception`: [전용 reader](../../apps/web/src/domains/creator/generative/layered-stage-legacy-reader.ts)는 고정 DB의 정확한 계정·문서 한 건을 readonly로 읽는다.
DB 존재 여부를 먼저 검사하고 생성/upgrade를 중단한다. 목록 조회부터 적용되는 전체 timeout, blocked·손상·동기 open 실패를 빈 자료와 구분한다.
DB 생성·원본 쓰기·삭제를 하지 않으며 명시 가져오기 UI의 검토·취소·승인과 새 SQLite 저장 ACK를 거쳐야 완료를 표시한다.
저장 경계의 파일·DB 이름·호출 수 허용은 이 읽기 한 건에만 한정했고 신규 browser KV 쓰기는 허용하지 않았다.
원본 유지·없는 DB 미생성·부팅 시 legacy open 0·손상/timeout/blocked·인증 전환·사용자 편집 보호는 직접 테스트로 확인했다.
명시 가져오기 UI의 6조건·24상태도 통과했으며 fixture와 실제 저장 엔진의 범위는 §9에 구분했다.
저장 경계 22 tests와 해당 체크포인트의 전체 architecture 검사는 통과했다. 당시 후속 과제는 새 HEAD의 정규 전체 검증·원격 필수 CI·배포 확인이었다.

## 11. 2026-12-09 마지막 통합 체크포인트와 남은 검증

상태: `migration`. main `a842ae5f5e6c82a4ef299fe4e81cebd2128057ac`를 정상 병합
`19ff0a0f18b6a4b6941d56b7d91ed7f2c5ad66be`로 통합했다. 그 뒤 **50개 경로**의 보정을
정규 커밋 **6개**로 보관한 제품 체크포인트는 `2500ec549a3d6dd06445ed90dd1e8c4b16b9df92`다.
경로 수는 이동 전·후 경로를 각각 포함하며 이 문서의 후속 수정은 포함하지 않는다.

| 범위 | 확인한 결과와 근거 |
| --- | --- |
| 통합 소비자 회귀 | 합본 실행 **25개 테스트 파일 / 143 tests** 통과. `comic-integration-verify/session-goals-repaired-combined.log`. 위의 범위별 실행 수와 중복 합산하지 않는다. |
| 전체 구조 | 전체 architecture 게이트 통과. source-layout **2,507 / 2,507**, eager graph **17.48 MiB ≤ 17.53 MiB**, 정적 모듈 **1,713개**. 파일 크기·eager 기준선과 허용 상한을 유지했다. `comic-integration-verify/session-goals-final-architecture.log`. |
| 미디어 출처 계약 | `d0ef4c5cf2`에서 본체·직접 테스트 **2파일**을 `media-provenance/`로 내용 변경 없이 이동하고 **19개 소비부**의 import를 연결했다. 기능 폴더 배치와 기존 번들 경계를 함께 검사했다. |
| 개인정보·저장·현재 UI 계약 | 기존 개인정보 설정 확인과 요청별 전송 동의를 실제 설정 UI·합성 키 fixture로 검사한다. 시나리오 소비자는 실제 SQLite/CAS fixture로 ACK·재읽기·취소·원고 보존을 확인한다. 현재 native `details` 동선, 작품 관리의 썸네일 fallback, 화면·문서 종료 뒤 개인 클라우드 지연 성공/실패의 미처리 오류 방지도 회귀에 포함했다. 실제 계정·공급자 호출을 뜻하지 않는다. |
| 타입 검사 재시도 | 후속 `a74f2d394e`는 실패한 그룹만 비용 기준으로 이분하고 나머지 대기 그룹과 원래 예산을 유지한다. 직접 Node **34/34**, 공식 하네스와 독립 리뷰가 통과했다. 전체 Program·진단·fingerprint·coverage·최종 snapshot·메모리 상한·재활용·110분 제한은 그대로다. 실제 Linux 전체 CI의 완료 시간은 아직 확인 대상이다. |
| 참여 화면 발견 가능성 | 별도 hiring CI에서 누락된 `/community/participate`를 기존 참여·피드백 디렉터리에 한·영 이름과 설명으로 연결했다. 기존 SitemapPage 및 실제 참여 route 검사 **2 suites / 20 tests**와 ESLint가 통과했다. 제외 목록과 기존 기대값을 변경하지 않았다. |

홍보 영상의 이전 [CI run 48296010963](https://github.com/blue45f/toonstudio/actions/runs/48296010963/job/148275473537)는
`2f04c921`과 main `a842ae5`의 합성 병합 `b63c2f95122762c669494939f8b355fdfa677bc8`을 검사했다.
promo Vitest **37 suites / 518 tests**와 ESLint는 통과했으나, 브라우저 **6개 중 1개 실패·5개 통과**였다.
실패는 개인정보 확인이 없는 옛 fixture에서 AI 성공 문구를 기대한 `studio-promo.spec.ts:58`이며 앞선 CI와 동일하다.
현재 보완한 [합성 키 설정](../../apps/web/tools/browser-harnesses/promo-e2e.html)과
[매 요청 확인·취소 검사](../../e2e/studio-promo.spec.ts)는 이 이전 실행에 포함되지 않았다.
수정본의 Cloud E2E 두 실행은 Vite 강제 종료로 편집·전송·내보내기 단언에 도달하지 못했다.
`comic-integration-verify/promo-privacy-e2e-retry.log`와 `promo-privacy-e2e-resources.jsonl`을 보존한다.
이후 `2500ec54`의 실제 Mac Chrome 실행은 **5개 통과·1개 실패**였다. 전송 검토 대화상자는 표시됐지만, 본문을 찾는 `getByLabel(..., exact: true)`가 실패했다.
실제 브라우저 접근성 트리에서 두 본문의 정확한 textbox 이름을 확인하고 `8c99fe3bce`에서 그 이름을 사용하는 role 선택자로 정합화했다.
본문 전체·readonly·동의 전 요청 0·취소·재확인·실제 전송 payload 일치의 모든 단언을 유지했다.
`93a0863b1be15c11b7679163fcaa87504a0e34cf`의 실제 Mac Chrome 재실행은 **2026-12-09 21:33:32 KST에 6개 모두 통과**했다. 영상·자막·프로젝트 내보내기, 취소, 읽기 전용 전송 내용과 실제 payload 일치를 포함한다.

이어 같은 후보의 정규 pre-push는 전체 **35,214 / 35,214파일**을 검사하고 테스트 선언의 진단 2개로 중단됐다.
DOM·Worker global overload가 겹친 spy 대상을 실제 `Window` 타입으로 명시하고, Testing Library role 조회의 지원되지 않는 `exact` 옵션은 동일한 전체 이름을 요구하는 정규식으로 바꿨다.
기존 두 테스트 파일의 **21개·12개** 회귀와 ESLint는 통과했다.
선언 보정 `3a7a68fdf771351f7bef88768c392d1d9398f9da`의 정규 pre-push·push는
**2026-12-09 21:50:23–22:20:45 KST**에 exit 0으로 끝났다. 전체 웹 **35,214/35,214파일·진단 0**,
API 3종 tsconfig, 전체 구조·명명·시크릿 검사, Node **136개**와 Vitest **10파일·90개**가 통과했다.
원격 SHA 일치와 clean worktree를 확인했다. 기존 하네스가 원격 CI로 인계한 대형 연관 185파일은 로컬 전체 회귀 통과로 세지 않는다.

### 후속 원격 회귀의 문서·모바일·GPU 보정

- 문서 안내는 실제 `summary`를 열어 현재 한·영 대표 이미지와 기존 경로를 확인한다.
  `d35cb770c9`의 관련 **2파일·42 tests**와 ESLint가 통과했다.
- 320px·24px 글꼴의 영문 저장 안내가 위로 잘리던 배치를 바로잡았다. 모달의 portal이 돌아오기 전
  숨겨진 버튼으로 초점 복귀를 시도하던 경로는 현재 화면·요청·초점 소유자를 다시 확인한 뒤 다음 프레임에서 복귀한다.
  `e3bd7e24ad`의 **35 tests**와 실제 Chromium 158 화면 **7개**가 통과했다.
  기존 정상 경로, 새 초점 선택, 다시 열기·unmount 보호와 기존 크기·넘침·초점 단언을 유지했다.
- GPU committed parity의 유색 반투명 잉크 차이는 원래 CI의 Chromium 159와 별도 Chromium 158에서
  **3개 case의 9개 PNG까지 동일하게** 재현했다. 원본 배율의 자동 RCAS가 coverage를 바꾸는 원인을 확인했다.
  실제 backing 크기와 잘린 타일의 content 크기가 양축 모두 같은 경우에만 타일 단위 `flat` 값으로 자동 선예화를 멈춘다.
  실제 확대·축소의 선예화, 명시적 compute·CPU RCAS, 분수 pan의 bilinear 보간은 유지한다.
  제품 수정본의 원래 **3개 case·5개 subpixel** 검증은 통과했고 유색 잉크의 tolerance-2 차이는
  **400→336개 / 기존 허용 380개**다. 검정·단일 dab·CPU 기준 이미지와 모든 subpixel 결과는 유지됐다.
  직접 **4 suites·110 tests**, 변경 6개 진입점의 전이 타입 **2,335/2,335·진단 0**, ESLint가 통과했다.
  전체 소스 크기 **19,047파일**, creator root **2,507/2,507** 기준선을 유지하고 엔진은 **2,539→2,537줄**로 줄였다.
  `comic-gpu-parity-verify/native-policy-*` 및 `product-native-158*`에 원본·변경·실행 환경 근거를 보존했다.
  이 Chromium 158 결과를 원격 Chromium 159 CI의 통과로 표시하지 않는다.

위 후속 보정을 포함한 **새 HEAD의 정규 pre-push·push, 필수 CI, PR 병합, 병합된 main CI, 운영 배포·스모크**는 아직 확인 대상이다.
이전 커밋의 타입·CI 통과나 위 범위별 회귀를 새 HEAD의 전체 게이트·운영 완료로 바꾸어 기록하지 않는다.

## 부록. 복구한 이전 16커밋과 현재 구현의 대조

재개 당시 찾지 못했던 이전 묶음을 **복구했다**. 현재 로컬 ref `recovered/comic-creation-workbench`는
`7b9a3414d4f28f23d98b0fa7a5d29c445d4c3aa4`를 가리키며 기반은 `dc323399e868a35a566d6e73d336593a708726e9`다.
이 범위의 16커밋과 71개 변경 경로를 확인했다. 대조 목록은
`/workspace/scratch/639138d21458/comic-integration-verify/recovered-workbench-files.txt`다.
원본 보관명은 `toonstudio-comic-workbench-final-ready.bundle.b64`, 디코딩한 bundle은 **142,659 bytes**이며 SHA-256은 다음과 같다.

`e3815a18170ab93bd0e36742c2054627a5dad9813c3e2ef21e9861587bcc4e54`

65종·17언어·자체 23지침·집필 인계·구조화 원고·World·MCP 조회/준비는 현재의 인증·저장 계약으로 독립 구현되어 있다.
복구한 기능 지도와 명시 경로를 대조해 빈 컷 다운로드·원고 예시·현재 원고에 집필 결과 넣기·컷 추가·페이지 버전·네이티브 다중페이지 인계를 보완했다.
옛 묶음 전체를 cherry-pick하거나 현재 계정 저장·바이블 원자성 보강을 되돌리지 않았다.
같은 기능을 옛 구현과 이번 구현의 성과로 두 번 합산하지 않는다.

[집필 README](../../apps/web/src/domains/creator/story-tools/README.md)는 현재 catalog ID·입력·최근 기록 계약을 설명한다.
옛 catalog ID·프롬프트·기기 schema와의 완전한 바이트 호환을 보장하는 문서는 아니며, 현재 딥링크/MCP ID를 확인 없이 재명명하지 않는다.
복구 완료와 일부 테스트의 통과를 최신 전체 게이트·원격 CI·운영 배포 완료로 바꾸어 기록하지 않는다.
