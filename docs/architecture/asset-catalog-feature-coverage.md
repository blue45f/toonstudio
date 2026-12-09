# 3D 소재 카탈로그 기능 대응과 검증 범위

- 문서 상태: `migration`
- 확인일: 2026-12-10
- 요청 대상: <https://toonsquare.imweb.me/>
- 기능 감사 기준: `bcb151ffe778eeb3aaa8ff4a31957dea566fb4c4`
- 변경 작업본에서 확인한 기반 HEAD: `870b574896c296ad09012ff099d083c00e500c72`
- 작업 브랜치: `feat/asset-catalog-workflow`
- 원격 체크포인트: [`5b82978898dff77e24f9b558e166c783204c7e93`](https://github.com/blue45f/toonstudio/commit/5b82978898dff77e24f9b558e166c783204c7e93), [초안 PR #3430](https://github.com/blue45f/toonstudio/pull/3430)
- 반영 구분: 위 체크포인트 이후 추가한 가격·후기 정렬은 문서 갱신 시점에 로컬 변경이다. PR 게시·병합·운영 반영과 구분한다.
- 이 문서는 공개 기능 조사, 기존 소스의 연결 상태, 이번 변경 범위와 남은 검증을 구분한다. 전체 서비스의 기능 동등성이나 운영 반영 완료를 선언하는 문서가 아니다.

## 1. 근거와 판정 기준

| 구분 | 의미 | 완료 판정에 사용할 수 있는 범위 |
| --- | --- | --- |
| 공개 화면 관찰 | 공식 공개 페이지의 텍스트, 링크, 선택지와 렌더링 결과를 읽음 | 해당 UI와 진입점이 공개되어 있다는 사실 |
| 공식 설명 | 제품 소개·도움말에 기능이 기재됨 | 공급자가 설명하는 기능 범위. 로그인 후 동작·성능 보장은 별도 |
| 소스 연결 확인 | 라우트, 실제 호출자, 상태·저장·전달 코드를 읽음 | 해당 코드 경로가 존재하고 연결되어 있다는 사실 |
| 실행 검증 | 관련 테스트·브라우저·실제 API에서 성공 결과를 확인함 | 실행한 환경·입력·커밋으로 한정한 동작 증거 |

공개 조사에는 웹 검색과 Firecrawl의 공개 페이지 렌더링을 사용했다. 이 작업에서 REA MCP 호출 성공은 확인하지 못했다. 로그인, 가입, 결제, 리뷰·문의 전송, 타사 에셋의 복제·게시와 비공개 API 호출은 수행하지 않았다. 비공개 모델·학습 데이터·추천 알고리즘은 관찰 범위에 포함하지 않는다.

홈은 일부 웹 조회 환경에서 영어 스토어로 이동했지만, 한국어 렌더링에서는 한국 도메인에 머물렀다. 이를 사이트 전체 이전으로 해석하지 않는다. 한국어 첫 목록에서 고유 상품 링크 96개와 `더보기 (1/2)`를 확인했으므로 96개를 전체 상품 수로 기록하지 않는다. [한국어 스토어](https://toonsquare.imweb.me/3DAsset_krtooningio), [영어 스토어](https://tooning-studio-en.imweb.me/)

## 2. 직접 요청된 스토어의 공개 기능

| 영역 | 확인된 공개 내용 | 확인하지 않은 동작 |
| --- | --- | --- |
| 분류 | 기타·씬·공간·요소·포즈의 5개 분류 | 모든 상품의 분류 적합성 |
| 검색과 추가 목록 | 검색 입력, 카드 목록, 더보기와 페이지 표시 | 검색 랭킹 규칙, 추가 페이지 전수 수집 |
| 정렬 | 등록순·AI 추천순·인기순·낮은가격순·높은가격순·상품평 많은순·이름순·이름역순 | AI 추천 모델과 실제 점수 계산 |
| 상품 카드 | 썸네일·제목·무료/가격·요약, 상세 링크 | 모든 가격의 결제 단계 일치 |
| 상품 구성 | 단일 요소, 포즈 묶음, 공간, 인물과 배경을 결합한 씬 | 편집 가능한 실제 파일·씬 구조 |
| 상세 미리보기 | 여러 이미지와 이전/다음, 현재 이미지 번호. 사무실 예시는 13장 | 3D 상호작용 미리보기 제공 여부 |
| 상세 정보와 사회적 기능 | 상세정보·구매평·Q&A, 별점·포토 구매평 필터, 구매자 작성 안내, 상품·1:1 문의 | 작성·수정·신고 권한, 구매 검증과 운영 처리 |
| 획득·구매 | 장바구니·구매하기·이 상품만 구매·계속 쇼핑에 해당하는 UI | 실제 주문 생성, 결제 승인, 다중 상품 장바구니 영속성 |
| 에셋 인계 | 상품 상세가 공개 3D 작업 링크를 제공 | 로그인 후 내 작업 복제·저장·재편집 |
| 계정과 공통 UI | 로그인·가입·비밀번호 찾기·비회원 주문 조회·알림 설정 | 실제 계정 복구·알림 전달 |
| 언어 | KR/EN 진입점 | 양쪽 카탈로그의 상품·기능 일치 |

분류·목록은 [스토어](https://toonsquare.imweb.me/3DAsset_krtooningio), 상세·구매 UI는 [사무실 상품](https://toonsquare.imweb.me/3DAsset_krtooningio/?idx=134)에서 확인했다. 인계 링크는 공개 페이지가 제공하는 `3d-studio/shareWork` 형태다. 익명 조회는 로그인·제작 진입점까지만 확인했으므로, 공유 링크 존재와 편집 가능한 씬 복제 성공을 구분한다.

카테고리 경로는 [기타](https://toonsquare.imweb.me/227), [씬](https://toonsquare.imweb.me/699583683), [공간](https://toonsquare.imweb.me/244301454), [요소](https://toonsquare.imweb.me/228), [포즈](https://toonsquare.imweb.me/229)다.

## 3. ToonStudio 마켓의 기존 구현과 이번 보완

아래 기존 구현 판정은 기능 감사 기준 SHA의 소스 읽기에 근거한다. 관련 파일은 변경 브랜치에서 다시 대조해야 하며, 소스 존재를 운영 동작 검증으로 대체하지 않는다.

| 사용자 흐름 | 기존 구현 근거 | 판정과 이번 보완 |
| --- | --- | --- |
| 소재 탐색 | [마켓 라우트](../../apps/web/src/app/routes/groups/market.routes.tsx), [목록 화면](../../apps/web/src/domains/market/pages/MarketBrowsePage.tsx) | `/market/browse`에 검색·필터·목록과 페이지 추가가 연결되어 있음 |
| 분류 | [작업군·하위 분류](../../apps/web/src/domains/market/models/market-resource-taxonomy.ts) | 3D 소재와 3D 프리셋이 있음. 포즈·공간·씬을 동일한 마켓 자산 유형으로 지원한다고 보지 않음 |
| 전체 목록 정렬 | [정렬 계약](../../packages/contracts/src/creator-marketplace-resource-sorting.ts), [저장소](../../apps/api/src/modules/creator-marketplace/creator-marketplace.repository.ts) | 기준 소스의 `newest`·`relevance`에 `nameAsc`·`nameDesc`·`priceAsc`·`priceDesc`·`reviewCount`를 추가. DB 키셋 조회와 공식 스타터 병합에 같은 정렬값·경계를 적용 |
| 불러온 목록 정렬 | [화면 정렬](../../apps/web/src/domains/market/models/market-similar-resources.ts) | 기존 `displaySort=nameAsc`는 현재 로드한 결과만 정렬함. 이를 전체 카탈로그 이름 정렬로 설명하지 않음 |
| 상품 상세 | [상세 본문](../../apps/web/src/domains/market/components/MarketResourceDetailArticle.tsx) | 미리보기, 패키지 항목 선택, 사용권, 3D 뷰어, 획득과 Studio 인계가 연결됨 |
| 보관·비교·구매 | [마켓 라우트](../../apps/web/src/app/routes/groups/market.routes.tsx) | `/market/library`·`/market/wishlist`·`/market/compare`·`/market/checkout/:id`·`/market/orders` 존재. 다중 상품 장바구니까지 동일하다는 판정은 하지 않음 |
| 후기·문의 | [상세 본문](../../apps/web/src/domains/market/components/MarketResourceDetailArticle.tsx) | 리뷰와 댓글 진입점이 있음. 판매자 전용 Q&A, 비공개 1:1 문의, 구매자 전용 포토 후기까지 동등한지는 별도 검증 필요 |
| 가격 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts), [가격 표시 정책](../../apps/web/src/domains/market/models/market-price.ts) | 무료 운영 모드는 0원. 유료 모드는 활성 개별 상품 가격을 우선하고 없으면 기본 마켓 가격을 사용. 목록 정렬 시점의 공개 가격이며 결제 확정 금액은 결제 견적으로 다시 확인 |
| 후기 수 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts) | 배급자·패키지 정본 키에 대응하는 `hidden=false` 공개 리뷰 전체를 집계. 릴리스 UUID나 현재 페이지의 후기 표본으로 순위를 만들지 않음 |
| 카드의 정렬 근거 표시 | [선택적 목록 요약 계약](../../packages/contracts/src/creator-marketplace-resource-sorting.ts) | 응답의 선택적 `catalog.priceKrw`·`catalog.reviewCount`를 카드와 행에 표시하도록 연결했다. 상품별 가격에는 표준 가격 캡션을 붙이지 않고 0원·후기 0개를 보존한다. 값이 없는 응답을 0원·후기 0개로 단정하지 않음 |
| 창작 도구 진입 | `/studio/poser`·`/studio/bg3d`·`/studio/templates` | 이번 변경에서 3D 작업군에 실제 포즈·배경·장면 템플릿 도구 링크를 연결. 도구 이동과 현재 상품 자동 삽입은 다른 동작 |

### 서버 카탈로그 정렬의 검증 대상

전체 카탈로그 정렬은 화면 배열을 다시 정렬하는 것만으로 충족되지 않는다. 다음 경로가 같은 정렬·커서 의미를 공유해야 한다.

1. URL 파싱과 API 입력 검증: `market-query.ts`, 마켓 클라이언트, 공유 정렬 enum.
2. DB 조회: 공개 목록과 판매자 소유 목록의 정렬 및 키셋 경계.
3. 공식 스타터 병합: `creator-marketplace-list-helpers.ts`의 후보 비교와 커서 필터.
4. 커서 전달: 정렬 방향·검색·필터가 달라지면 이전 커서를 거부하거나 요청을 새로 시작. 가격 정렬은 무료/유료 모드와 기본 마켓 가격을 조건 해시에 포함해 정책 변경 뒤 기존 커서를 재사용하지 않음.
5. 화면 상태: 서버 정렬 선택이 기존 로드 목록 정렬에 덮이지 않으며, 브라우저 뒤로 가기와 진행 중인 다음 페이지 요청을 처리.

관련 정본은 [서비스](../../apps/api/src/modules/creator-marketplace/creator-marketplace.service.ts), [목록 병합](../../apps/api/src/modules/creator-marketplace/creator-marketplace-list-helpers.ts), [리소스 훅](../../apps/web/src/domains/market/hooks/use-market-resources.ts)이다.

가격순은 오름차순·내림차순을 제공하고, 후기순은 공개 후기 수가 많은 순서다. 동일한 정렬값은 기존 생성 시각·UUID 경계로 결정한다. [정렬 조건](../../apps/api/src/modules/creator-marketplace/creator-marketplace-list-order.ts)과 [커서](../../apps/api/src/modules/creator-marketplace/creator-marketplace-cursor.ts)의 테스트는 고정된 데이터에서 DB·스타터를 여러 페이지에 걸쳐 병합하는 경우를 검증한다.

**정책 해시는 전체 조회 결과를 고정한 스냅샷이 아니다.** 무료/유료 모드·기본 가격 변경은 감지하지만, 개별 상품 가격 또는 공개 후기 수가 페이지 사이에 바뀌면 정렬 위치도 바뀔 수 있다. 실시간 변경 중에도 모든 페이지가 첫 조회 시점과 완전히 같다고 보장하지 않는다. 해당 보장이 필요한 경우에는 별도 스냅샷·만료 계약과 동시 변경 통합 검증이 필요하다.

인기도순은 아직 제공하지 않는다. 개인 보관함·획득 관계를 공개 인기 지표로 사용하지 않으며, 공개 집계의 정의와 수집·노출 계약이 먼저 필요하다. 기존 `relevance`는 검색어와의 관련도 정렬이며, 외부 서비스의 비공개 AI 추천 알고리즘을 재현했다는 뜻이 아니다.

## 4. 연결된 창작 제품군과 ToonStudio 대응

Tooning Plus의 Stories·3D Studio·Editor는 스토어와 연결된 별도 창작 제품군이다. 다음 항목은 [공식 교육 소개](https://toonsquare.imweb.me/Webtoon_lecture)와 현재 [Stories](https://plus.tooning.io/stories), [3D Studio](https://plus.tooning.io/3d-studio), [Editor](https://plus.tooning.io/editor)의 공개 설명을 소스와 대조한 결과다. 로그인 후 편집 UI의 실측 결과는 아니다.

아래 경로의 `creator/`는 `apps/web/src/domains/creator/`를 뜻한다.

| 기능 | ToonStudio의 실제 연결 근거 | 현재 판정과 한계 |
| --- | --- | --- |
| 대화형 집필·세계관·캐릭터 | `packages/contracts/src/studio-story-tool-catalog.mjs`, `creator/story-tools/story-tool-runtime.ts`, `creator/ai/StudioComicDraftWorkbench.tsx` | 텍스트 생성 클라이언트와 결과 검토 후 대본 교체/추가가 연결됨. 모델의 품질 동등성은 미검증 |
| 세계관·연속성 관리 | `creator/storyworld/StudioStoryworldLabPage.tsx`, `creator/studio-story-bible.ts` | 설정 편집, 공유 세계관, 정사·의상·장소·지식 연속성 분석이 있음. 결정적 분석을 AI 생성으로 집계하지 않음 |
| 이야기→콘티 | `creator/studio-storyboard-planner.ts`의 `planStudioStoryboard()` | 비트·대사를 샷·구도·여백 계획으로 바꾸는 규칙 기반 경로. 실제 3D 씬 자동 배치와 구분 |
| 문맥 기반 포즈 추천 | `creator/scene-3d/studio-pose-suggestion.ts`, `StudioCutPoseRecommendationPanel.tsx` | 대사·감정·인원에 따른 카탈로그 점수화와 적용 콜백. 공급자 추천 모델 재현은 아님 |
| 카메라·표정·의상 | `creator/scene-3d/StudioMannequinCameraSection.tsx`, `creator/vrm/StudioVrmCameraDirector.tsx`, `studio-vrm-expression-apply.ts`, `studio-vrm-wardrobe.ts` | 카메라와 VRM 상태·의상 부착·직렬화가 실제 런타임에 연결됨 |
| 3D 구도→이미지 생성 | `creator/ai/StudioCompositionImageAssistPanel.tsx`, `studio-composition-reference-generation.ts`, `studio-composition-reference-runtime.ts` | 3D/OpenPose 참조 캡처→공급자 생성→이미지 검증→삽입·상태 보존 경로가 있음. 이번 감사에서는 실제 공급자를 실행하지 않음 |
| 장면→프롬프트·태그 | `creator/ai/studio-composition-generation-brief.ts`, `creator/asset-workspace/studio-asset-smart-autotag.ts` | 카메라·포즈·표정·외형 등의 브리프와 로컬 파일 메타데이터 태깅. 비전 모델의 모든 장면 의미 인식으로 설명하지 않음 |
| 컷·프레임·템플릿 편집 | `creator/StudioCuttoonEditorHost.tsx` | 컷 분할, 템플릿, 빠른 만화, 통합 히스토리 경로가 실제 Host에서 호출됨 |
| 장면 저장·재사용 | `creator/studio-scene-snapshot-library.ts` | 페이지·테마 정본 저장, 검색·복제·삭제. 익명 공개 씬 링크와 동일한 기능은 아님 |
| 포즈 공유 | `creator/vrm/useStudioVrmPoserShare.ts`의 `handleSharePoseToServer()` | PNG와 재편집 포즈 메타데이터를 서버에 게시하는 호출 경로 확인. 공개 링크 수신자의 복원은 추가 검증 |
| 공동 편집 | `creator/studio-cuttoon-editor/StudioCuttoonEditorView.tsx`, `creator/live/StudioLiveCollaborationProvider.tsx`, `studio-live-socket-transport.ts` | 편집기 Host·Socket.IO·CRDT 경로가 연결됨. 다계정 운영 수렴·단절 복구는 미실행 |
| 공유 3D 씬 | `creator/studio-shared-3d-scene-bridge.ts` | BG3D·VRM 정본과 변형을 잇는 브리지. 정본 보존과 모든 외형·물리의 동일한 시각 재현은 구분 |

위 경로는 [고정 SHA의 창작 도메인](https://github.com/blue45f/toonstudio/tree/bcb151ffe778eeb3aaa8ff4a31957dea566fb4c4/apps/web/src/domains/creator)과 [집필 계약 정본](https://github.com/blue45f/toonstudio/blob/bcb151ffe778eeb3aaa8ff4a31957dea566fb4c4/packages/contracts/src/studio-story-tool-catalog.mjs)에서 확인했다.

### 소개·데모와 실제 구현을 구분할 항목

- 현재 외부 Editor 소개의 AI 씬 자동 배치는 **준비 중**으로 표시된다. 이전 홍보 문구만으로 이미 제공되는 기능으로 집계하지 않는다.
- `creator/ai-assist/AiAssistDock.tsx`의 별도 모델러 패널은 생성 콜백 없이 mount되는 경로가 있다. `onGenerateCutImage?.()` 뒤 이력 수를 올리는 동작은 실제 이미지 생성 성공의 증거가 아니다. 위 표의 별도 composition 생성 경로와 혼동하지 않는다.
- 마네킹 composition 어댑터는 카메라·신장·포즈·재질을 읽는다. 공통 브리프 계약이 의상·표정·환경을 담을 수 있다는 사실만으로 모든 VRM·공유 stage 상태가 자동 반영된다고 보지 않는다.
- `inspectStudioShared3dCharacterCompatibility()`는 일부 조형, 의상 조립, 마네킹 재질, 물리, 손 소품, IK 고정점, 장면 소품, 옷장 레이어의 미리보기 생략을 명시한다. 원본 정본이 보존되어도 미리보기 동등성은 별도다.
- `createVirtualPeerPair()`로 두 피어를 시연하는 협업 워크벤치는 운영 협업 증거가 아니다. 실제 편집기의 인증 전송·저장 ACK·재접속 경로를 검증해야 한다.
- [이전 Studio 소개](https://toonsquare.imweb.me/studio-index-kr)는 2025-06-15 신청 종료 안내를 포함한다. 화풍 학습·영상·연재 등 모든 과거 홍보 기능을 현재 제공 범위로 확정하지 않는다.

## 5. 별도 제품군의 조사 범위

일반·교육용 Tooning은 같은 회사의 별도 제품군이다. 이번 마켓 변경으로 다음 영역까지 완료했다고 보고하지 않는다.

| 제품군 | 공개 소개·도움말에서 확인한 범위 | 후속 판정에 필요한 근거 |
| --- | --- | --- |
| [Editor](https://tooning.io/editor-information) | 웹툰·포스터·발표·카드뉴스, 캐릭터·템플릿·AI 제작 | 편집·출력 형식별 실제 동작과 ToonStudio 대응 |
| [Character/GPT](https://tooning.io/gpt-information) | 캐릭터 대화·요약·음성·캐릭터 설정·교사 대화 모니터링 | 교사·학생 권한과 대화 공개 범위를 포함한 실제 흐름 |
| [Magic](https://tooning.io/magic-information) | 텍스트·스타일·스케치·실시간 드로잉 생성·콘텐츠 필터 | 생성 공급자 지원과 지연·취소·저장 동작 |
| [Board](https://tooning.io/board-information) | 이미지·텍스트·영상 수집, 제작 도구에서 직접 전달, 댓글·반응·공유·PDF | 업로드 권한·게시 범위·도구 간 전달·PDF 결과 |
| Beta 메뉴 | Editor2·Chat·Writing·Typing·Reading·Quiz | 메뉴 존재만 확인. 상세 소개 읽기가 실패하여 기능 전수 확인으로 집계하지 않음 |

[공식 대화 공유 도움말](https://tooning.io/help-detail/gpt/328?from=1)은 링크 공유와 Board 전달을 구분한다. 공유된 대화가 이후 변경도 보여 주는지, 고정 스냅샷인지와 수신자의 열람 범위를 제품별로 확인해야 한다.

## 6. 남은 격차와 완료 조건

| 우선순위 | 남은 항목 | 구체적인 완료 조건 |
| --- | --- | --- |
| 1 | 전체 정렬의 통합·운영 검증 | 이름·가격 양방향 및 공개 후기 수 정렬의 로컬 회귀 테스트를 통과함. 실제 DB와 프론트엔드에서도 고정 데이터의 전체 페이지 중복·누락, 필터·정렬·가격 정책 변경과 이전 커서 차단을 검증 |
| 1 | 3D 탐색→실제 도구 이동 | 3D 목록에서 포즈·배경·장면 템플릿 링크가 올바른 라우트를 열고 키보드·모바일에서 조작 가능. 자동 삽입으로 오인시키는 문구 없음 |
| 1 | 소재 획득·장면 인계 | 승인된 자체/허용 소재로 상세→보관→Studio 삽입→저장→재열기. 단일 모델·포즈 묶음·완성 씬의 정본과 카메라·조명 보존 범위 기록 |
| 1 | 미연결 모델러의 성공 표시 | 생성 핸들러가 없으면 생성 성공으로 이력을 늘리지 않음. 실제 composition 생성 경로를 재사용할 경우 오류·취소·결과 검증과 삽입을 연결 |
| 2 | 가격·후기의 실시간 변경 | 개별 가격·후기 변경 중의 페이지 결과는 고정 스냅샷이 아님. 동시 변경에서 기대하는 갱신·재탐색 동작을 정하고 실제 DB로 검증. 첫 조회 시점의 고정 결과가 필요하면 별도 스냅샷 계약 추가 |
| 2 | 인기도순 | 공개 인기 지표의 정의·집계·노출 계약을 마련한 뒤 서버 정렬·커서·테스트 추가. 개인 보관함·획득 관계를 인기 점수로 대체하지 않음 |
| 2 | 포즈·공간·씬 카탈로그 분류 | 실제 수신 가능한 자산 형식·분류 메타데이터·전달 어댑터를 정의하고 존재하는 소재로 검증. 비어 있거나 지원하지 않는 태그를 기능으로 광고하지 않음 |
| 2 | 공유 씬 복원 | 권한·유효기간·링크 철회·누락 에셋·권리 표시를 확인하고, 새 작업으로 복제한 뒤 재열기에서 원본 의미 보존 |
| 2 | 3D 자동 브리프 범위 | 실제 VRM·공유 stage 정본의 표정·의상·환경과 브리프 일치. 지원하지 않는 속성을 명시하며 사용자 편집을 덮지 않음 |
| 2 | 공동 편집·미리보기 동등성 | 두 실제 계정으로 컷·획·3D 수정, 저장 ACK, 단절·재접속·재열기를 확인. 공유 stage의 생략 속성은 캡처 비교로 별도 판정 |
| 3 | 장바구니·판매자 Q&A·교육 기능 | 현재 주문·문의·권한 경로와 정확히 대조한 뒤 필요한 독립 계약·테스트를 추가. 기존 단일 구매·댓글을 동일 기능으로 간주하지 않음 |

## 7. 검증 및 반영 기록

2026-12-10 문서 갱신 시점의 결과다. 최초 원격 체크포인트 이후 가격·후기 변경을 포함하며, 정확한 반영 커밋과 CI 결과는 [PR #3430](https://github.com/blue45f/toonstudio/pull/3430)의 최신 head에서 확인한다.

| 항목 | 문서 갱신 시점 상태 |
| --- | --- |
| 외부 공개 기능 조사 | 완료: 공식 공개 페이지와 렌더링 결과 확인. 로그인 후 실행 미검증 |
| 고정 SHA 소스 대조 | 완료: 마켓·창작 호출 경로 읽기 |
| 서버 이름·가격·후기 정렬 | 코드와 DB 키셋·스타터 병합 회귀 검증 반영. 이 PR의 후속 커밋에 가격·후기 추가분 포함 |
| 화면 이름 정렬·3D 도구 링크 | 위 원격 체크포인트에 포함. 실제 브라우저 검증은 미완료 |
| 카드 가격·후기 요약 | 카드·행에 상품 가격과 공개 후기 수 연결 완료. jsdom 표시·선택·페이지 이동 테스트 통과 |
| API 관련 단위·회귀 테스트 | 수정 후 테스트 4개 파일, **84개 통과**. 앞선 실행과 중복 합산하지 않음 |
| 화면 관련 단위·회귀 테스트 | 정렬 선택·카드·가격 모델·목록 훅·브라우즈·내보내기·쿼리 7개 파일, **94개 통과**. jsdom 동작 검사이며 실제 CSS·브라우저 검증을 대체하지 않음 |
| 추가 정책 경계 검사 | 공통 키·커서 추출에 맞춰 기존 검사를 실제 커서 호환성 검증으로 보강. 후속 4파일 실행은 자원 부족으로 exit 137, 완료 근거로 사용하지 않음 |
| 원격 검토·CI | 초안 PR #3430 생성. 문서 갱신 시점 CI 대기열 상태이며 성공으로 판정하지 않음 |
| `pnpm harness:check`·Secretlint·`pnpm harness:verify` | 통합 담당자의 최종 실행 결과 기록 필요 |
| 전체 타입·번들·브라우저 | 미검증. 1440×900·375×812, 오버플로·대비·터치 영역·콘솔 오류 확인 필요 |
| main 병합·운영 반영 | 이 문서 작업에서 수행하지 않음 |
| 배포와 롤백 | 대상 main SHA, 필수 `core`·`verify` 성공, 직전 정상 버전과 배포 후 스모크가 확보된 뒤 기존 배포 절차 적용 |

84개 결과는 작업 검증 로그 `asset-catalog-metric-tests.log`의 `Test Files 4 passed (4)`·`Tests 84 passed (84)`와 종료 코드 0을 확인했다. 대상은 [가격·후기 집계 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.test.ts), [목록 정렬 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-list-order.test.ts), [커서 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-cursor.test.ts), [DB·스타터 병합 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace.service.list-starters.test.ts)다. SQL 구성과 저장소 대역을 사용하는 검증을 실제 PostgreSQL·운영 결제·브라우저 실행 성공으로 확대하지 않는다.

운영 절차와 상시 승인 범위는 [AGENTS.md](../../AGENTS.md), [배포 빠른 시작](../operations/ai-deployment-quickstart.md)을 따른다. 이번 문서와 기능 대응표는 필수 CI나 운영 검증을 대신하지 않는다.
