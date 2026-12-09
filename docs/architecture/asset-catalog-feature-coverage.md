# 3D 소재 카탈로그 기능 대응과 검증 범위

- 문서 상태: `migration`
- 확인일: 2026-12-10
- 요청 대상: <https://toonsquare.imweb.me/>
- 기능 감사 기준: `bcb151ffe778eeb3aaa8ff4a31957dea566fb4c4`
- 최초 변경 기반: `870b574896c296ad09012ff099d083c00e500c72`
- 이름 전체 정렬·3D 제작 연결: [PR #3430](https://github.com/blue45f/toonstudio/pull/3430), main 병합 `4323fb7df95d0238e868a3251c8fd90166b4012a`
- 가격·공개 후기 전체 정렬: [PR #3439](https://github.com/blue45f/toonstudio/pull/3439), 구현 `380a940f3fa417344c60ca38845f1263cbb7f481`, main 병합 `4596f547e1ee274157fc4fd13dd341eac98d73a9`
- 상품별 진행 장바구니·공개 리뷰 도움 반응 정렬·비공개 고객지원 연결·숫자 커서 범위 검증: [PR #3448](https://github.com/blue45f/toonstudio/pull/3448), main 병합 `ec12295ef8aae69dcc8ff35f738ee0561efdc3be`.
- 실제 브라우저 검증 보강: [PR #3456](https://github.com/blue45f/toonstudio/pull/3456). #3449의 실행·증거 수집 방식을 적용해 로컬 Chromium의 필수 21개 검사와 18개 화면 증거를 확인했다. 원격 CI 성공·main 병합·운영 반영은 별도다.
- 반영 구분: #3430·#3439·#3448의 main 병합과 #3456의 검증 보강을 구분한다. 필수 CI·전체 검증·운영 배포 성공과는 별개다.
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
| 전체 목록 정렬 | [정렬 계약](../../packages/contracts/src/creator-marketplace-resource-sorting.ts), [저장소](../../apps/api/src/modules/creator-marketplace/creator-marketplace.repository.ts) | 기준 소스의 `newest`·`relevance`에 `nameAsc`·`nameDesc`·`priceAsc`·`priceDesc`·`reviewCount`·`helpfulCount`를 추가. 새 정렬은 DB 키셋 조회와 공식 스타터 병합에 같은 정렬값·경계를 적용 |
| 불러온 목록 정렬 | [화면 정렬](../../apps/web/src/domains/market/models/market-similar-resources.ts) | 기존 `displaySort=nameAsc`는 현재 로드한 결과만 정렬함. 이를 전체 카탈로그 이름 정렬로 설명하지 않음 |
| 상품 상세 | [상세 본문](../../apps/web/src/domains/market/components/MarketResourceDetailArticle.tsx) | 미리보기, 패키지 항목 선택, 사용권, 3D 뷰어, 획득과 Studio 인계가 연결됨 |
| 보관·비교·구매 | [마켓 라우트](../../apps/web/src/app/routes/groups/market.routes.tsx) | `/market/library`·`/market/wishlist`·`/market/compare`·`/market/checkout/:id`·`/market/orders` 존재. 이번 보강으로 `/market/cart`와 상세·내비 진입을 추가. 장바구니는 여러 소재를 보관하고 각각 진행하며 주문·결제 계약은 기존 단일 상품 단위 유지 |
| 후기·문의 | [공개 질문·답변](../../apps/web/src/domains/market/components/MarketCommentsSection.tsx), [소셜 권한 검증](../../apps/api/src/modules/creator-marketplace/creator-marketplace-social.service.ts) | 공개 질문·1단계 답글·배급자 답변 완료/대기 필터와 검색이 있음. 후기 작성은 서버에서 소장·지원 종류의 Studio 설치 근거를 확인함. 유료 주문 구매 인증·사진 첨부·비공개 판매자 문의는 별도 구현이 필요 |
| 가격 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts), [가격 표시 정책](../../apps/web/src/domains/market/models/market-price.ts) | 무료 운영 모드는 0원. 유료 모드는 활성 개별 상품 가격을 우선하고 없으면 기본 마켓 가격을 사용. 목록 정렬 시점의 공개 가격이며 결제 확정 금액은 결제 견적으로 다시 확인 |
| 후기 수 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts) | 배급자·패키지 정본 키에 대응하는 `hidden=false` 공개 리뷰 전체를 집계. 릴리스 UUID나 현재 페이지의 후기 표본으로 순위를 만들지 않음 |
| 공개 반응 정렬 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts) | 같은 패키지의 공개 리뷰에 연결된 `reviewLikes` 행수 합계를 `helpfulCount`로 제공. 리뷰와 조인해 댓글 반응·삭제된 리뷰의 잔여 반응·숨긴 리뷰를 제외하며 사용자·소장 정보를 조회하지 않음 |
| 카드의 정렬 근거 표시 | [선택적 목록 요약 계약](../../packages/contracts/src/creator-marketplace-resource-sorting.ts) | 응답의 선택적 `catalog.priceKrw`·`catalog.reviewCount`·`catalog.helpfulCount`를 카드와 행에 표시. 상품별 가격에는 표준 가격 캡션을 붙이지 않고 0원·후기 0개·반응 0개를 보존. 필드 없는 응답을 0으로 단정하지 않음 |
| 비공개 고객지원 | [상세 본문](../../apps/web/src/domains/market/components/MarketResourceDetailArticle.tsx), [지원 화면](../../apps/web/src/domains/legal/SupportPage.tsx) | 기존 `/support#support-chat`의 계정↔운영자 상담을 상세에서 연결. 서버는 문의 소유자와 운영자 권한을 구분한다. 판매자별 개인 수신함과는 별개이며 화면 이동으로 상담·메시지를 자동 생성하지 않음 |
| 창작 도구 진입 | `/studio/poser`·`/studio/bg3d`·`/studio/templates` | 이번 변경에서 3D 작업군에 실제 포즈·배경·장면 템플릿 도구 링크를 연결. 도구 이동과 현재 상품 자동 삽입은 다른 동작 |

### 서버 카탈로그 정렬의 검증 대상

전체 카탈로그 정렬은 화면 배열을 다시 정렬하는 것만으로 충족되지 않는다. 다음 경로가 같은 정렬·커서 의미를 공유해야 한다.

1. URL 파싱과 API 입력 검증: `market-query.ts`, 마켓 클라이언트, 공유 정렬 enum.
2. DB 조회: 공개 목록과 판매자 소유 목록의 정렬 및 키셋 경계.
3. 공식 스타터 병합: `creator-marketplace-list-helpers.ts`의 후보 비교와 커서 필터.
4. 커서 전달: 정렬 방향·검색·필터가 달라지면 이전 커서를 거부하거나 요청을 새로 시작. 가격 정렬은 무료/유료 모드와 기본 마켓 가격을 조건 해시에 포함해 정책 변경 뒤 기존 커서를 재사용하지 않음.
5. 화면 상태: 서버 정렬 선택이 기존 로드 목록 정렬에 덮이지 않으며, 브라우저 뒤로 가기와 진행 중인 다음 페이지 요청을 처리.

관련 정본은 [서비스](../../apps/api/src/modules/creator-marketplace/creator-marketplace.service.ts), [목록 병합](../../apps/api/src/modules/creator-marketplace/creator-marketplace-list-helpers.ts), [리소스 훅](../../apps/web/src/domains/market/hooks/use-market-resources.ts)이다.

가격순은 오름차순·내림차순을 제공하고, 후기순은 공개 후기 수가 많은 순서다. 도움 반응순은 공개 리뷰에 누적된 `도움돼요` 반응 합계의 내림차순이다. 동일한 정렬값은 기존 생성 시각·UUID 경계로 결정한다. [정렬 조건](../../apps/api/src/modules/creator-marketplace/creator-marketplace-list-order.ts)과 [커서](../../apps/api/src/modules/creator-marketplace/creator-marketplace-cursor.ts)의 테스트는 고정된 데이터에서 DB·스타터를 여러 페이지에 걸쳐 병합하는 경우를 검증한다.

**정책 해시는 전체 조회 결과를 고정한 스냅샷이 아니다.** 무료/유료 모드·기본 가격 변경은 감지하지만, 개별 상품 가격 또는 공개 후기·도움 반응 수가 페이지 사이에 바뀌면 정렬 위치도 바뀔 수 있다. 실시간 변경 중에도 모든 페이지가 첫 조회 시점과 완전히 같다고 보장하지 않는다. 해당 보장이 필요한 경우에는 별도 스냅샷·만료 계약과 동시 변경 통합 검증이 필요하다.

공개 반응은 기존 소셜 응답의 `reviews[].helpfulCount`와 같은 공개 데이터로 정의한다. 한 사람이 여러 리뷰에 반응하면 여러 건이므로 고유 이용자 수·판매량으로 설명하지 않는다. 화면 명칭은 `리뷰 도움 반응순`이며 외부 서비스의 비공개 인기 알고리즘을 재현했다는 뜻이 아니다. 기존 `relevance`도 검색어와의 관련도 정렬로, 외부 AI 추천과 구분한다.

숫자 커서에는 실제 저장·비교 범위를 적용했다. 가격은 계약 상한 10,000,000원, 공개 후기·도움 반응 수는 안전 정수 범위다. 기존 관련도 커서는 SQL integer 범위까지만 허용하며 v3 형식과 조건 해시는 유지한다. 값이 범위를 넘는 요청은 DB 정수 오류로 넘어가기 전에 잘못된 커서로 거부한다.

### 상품별 진행 장바구니

[장바구니 훅](../../apps/web/src/domains/market/hooks/use-market-cart.ts)은 계정·게스트별로 최대 50개의 정규화된 릴리스 ID만 저장한다. 계정 전환 시 이전 목록과 오래된 응답을 숨기고, 저장 실패 시 성공 표시나 항목 삭제를 하지 않는다. 게스트 목록을 로그인 계정으로 자동 병합하지 않으며 브라우저 간 동기화를 약속하지 않는다.

[장바구니 화면](../../apps/web/src/domains/market/pages/MarketCartPage.tsx)은 처음 12개만 조회하고 더 보기로 다음 항목을 연다. [각 소재 행](../../apps/web/src/domains/market/components/MarketCartResource.tsx)은 최신 상세·현재 공개 릴리스·서버 견적을 확인한 뒤 진행한다. 조회 오류·과거 캐시·비공개 상태·맞지 않는 상품 ID·잘못된 가격이면 진행을 막고 재시도와 제거를 제공한다.

무료 또는 기존 권한이 있는 소재는 기존 동의 모달에서 획득하고, 유료 소재는 해당 상품의 기존 결제 화면으로 이동한다. 담기·모달 열기·결제 페이지 이동만으로 구매나 획득 성공을 기록하지 않으며 항목도 자동 삭제하지 않는다. 다중 상품 합계·한 번 결제 기능은 포함하지 않는다.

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
| 1 | 전체 정렬의 통합·운영 검증 | 이름·가격 양방향 및 공개 후기·도움 반응 수 정렬의 로컬 회귀 테스트를 통과함. 실제 DB와 프론트엔드에서도 고정 데이터의 전체 페이지 중복·누락, 필터·정렬·가격 정책 변경과 이전 커서 차단을 검증 |
| 1 | 3D 탐색→실제 도구 이동 | 3D 목록에서 포즈·배경·장면 템플릿 링크가 올바른 라우트를 열고 키보드·모바일에서 조작 가능. 자동 삽입으로 오인시키는 문구 없음 |
| 1 | 소재 획득·장면 인계 | 승인된 자체/허용 소재로 상세→보관→Studio 삽입→저장→재열기. 단일 모델·포즈 묶음·완성 씬의 정본과 카메라·조명 보존 범위 기록 |
| 1 | 미연결 모델러의 성공 표시 | 생성 핸들러가 없으면 생성 성공으로 이력을 늘리지 않음. 실제 composition 생성 경로를 재사용할 경우 오류·취소·결과 검증과 삽입을 연결 |
| 2 | 가격·후기·반응의 실시간 변경 | 개별 가격·공개 후기·반응 변경 중의 페이지 결과는 고정 스냅샷이 아님. 동시 변경에서 기대하는 갱신·재탐색 동작을 정하고 실제 DB로 검증. 첫 조회 시점의 고정 결과가 필요하면 별도 스냅샷 계약 추가 |
| 2 | 추천·인기 알고리즘 동등성 | 검색 관련도와 공개 리뷰 도움 반응순은 구현됨. 외부 AI 추천·인기 알고리즘은 비공개여서 동일성 미확인. 내부 추천을 추가할 때 실제 공개 근거·순위 설명·검증 데이터 정의 필요 |
| 2 | 포즈·공간·씬 카탈로그 분류 | 실제 수신 가능한 자산 형식·분류 메타데이터·전달 어댑터를 정의하고 존재하는 소재로 검증. 비어 있거나 지원하지 않는 태그를 기능으로 광고하지 않음 |
| 2 | 공유 씬 복원 | 권한·유효기간·링크 철회·누락 에셋·권리 표시를 확인하고, 새 작업으로 복제한 뒤 재열기에서 원본 의미 보존 |
| 2 | 3D 자동 브리프 범위 | 실제 VRM·공유 stage 정본의 표정·의상·환경과 브리프 일치. 지원하지 않는 속성을 명시하며 사용자 편집을 덮지 않음 |
| 2 | 공동 편집·미리보기 동등성 | 두 실제 계정으로 컷·획·3D 수정, 저장 ACK, 단절·재접속·재열기를 확인. 공유 stage의 생략 속성은 캡처 비교로 별도 판정 |
| 2 | 장바구니의 결제·기기 범위 | 계정별 브라우저 장바구니와 상품별 견적·획득·결제 연결은 구현됨. 다른 기기 동기화·다중 상품 일괄 결제·공유 합계는 미구현이며 주문·정산·환불의 독립 계약과 검증 필요 |
| 3 | 판매자 비공개 문의·포토 구매평 | 공개 Q&A, 소장/설치 근거 검증 후기, 비공개 운영자 상담 진입은 존재함. 판매자별 비공개 수신함, 유료 주문 구매 인증, 사진 첨부·필터는 각각 독립 계약·참여자 권한·테스트 필요 |
| 3 | 교육 제품군 | 일반·교육용 Tooning의 교사·학생·학급 권한과 게시·공유 정책은 별도 제품 감사 범위. 이번 3D 소재 스토어 정렬 변경으로 완료 판정하지 않음 |

## 7. 검증 및 반영 기록

2026-12-10 확인 기록이다. §7.1은 #3448 구현 당시의 검증 이력이며 §7.2는 #3456의 실제 브라우저 검증 보강 상태다. 실행한 테스트를 반복 횟수로 합산하지 않으며, 이전 변경의 성공 결과를 최신 소스·CI·운영 검증으로 이월하지 않는다.

### 7.1 #3448 구현 당시 검증 이력

아래 수치와 제약은 #3430·#3439 및 #3448의 장바구니·공개 반응·커서 구현을 검증했던 당시 환경의 기록으로 보존한다. 특히 웹 전이 참조 누락과 Chromium 다운로드 차단은 당시 검증 환경의 상태이며, 현재 #3456 실행 결과는 다음 절에서 별도로 판정한다.

| 항목 | #3448 구현 검증 당시 상태 |
| --- | --- |
| 외부 공개 기능 조사 | 완료: 공식 공개 페이지와 렌더링 결과 확인. 로그인 후 실행 미검증 |
| 고정 SHA 소스 대조 | 완료: 마켓·창작 호출 경로 읽기 |
| 서버 이름·가격·후기 정렬 | 코드와 DB 키셋·스타터 병합 회귀 검증 반영. #3430·#3439에서 main 병합 확인 |
| 화면 이름 정렬·3D 도구 링크 | #3430에서 main 병합 확인. 실제 브라우저 검증은 미완료 |
| 카드 가격·후기·반응 요약 | 카드·행에 상품 가격과 공개 후기·도움 반응 수 연결 완료. jsdom 표시·선택·페이지 이동 테스트 통과 |
| API 정렬·커서 회귀 | 집계·커서·목록 정렬·DB/스타터 병합의 4개 파일, **105개 통과** |
| API 정책 경계 | 공개 소셜·생명주기·검색 관련도·배급자 권한의 별도 4개 파일, **19개 통과** |
| 기존 탐색 화면 회귀 | 정렬 선택·카드·가격·목록 훅·브라우즈·내보내기·쿼리 7개 파일, **101개 통과** |
| 새 장바구니 회귀 | 계정별 저장 훅·담기 버튼·소재 행·페이지 4개 파일, **24개 통과**. 계정 전환·저장 실패·오류 재시도·오래된 응답·견적 검증 포함 |
| 기존 상세·내비 회귀 | 상세 본문 **25개**, 내비 헤더 **13개** 통과. 장바구니와 고객지원 진입 추가 후 기존 동작 확인 |
| API 부분 strict 타입 검사 | 실제 API tsconfig를 상속한 5개 진입 파일과 전이 참조 검사 통과. 누락 원본 소스 복구 후 진단 0개·종료 코드 0. 전체 저장소 타입 검사와 구분 |
| 웹 부분 strict 타입 검사 | 미통과. 누락 원본 214개를 SHA 대조해 복구했으나 StudioAsset의 브러시·AI·CRDT 전이 참조가 계속 누락됨. 메모리 부족 재시도 후 실제 진단에는 TS2307 164건과 후속 타입 오류가 남음. 변경한 마켓 파일의 진단 0건만으로 전체 통과 판정하지 않음 |
| 원격 검토·CI | #3430·#3439 병합 확인. 확인 시점 main CI 대기열 상태이며 성공으로 판정하지 않음 |
| 하네스 정책·lockfile·소스 제한 | 하네스 check, lockfile importer 무결성, 네이밍, 파일 크기, diff 공백 검사 통과 |
| ESLint·Secretlint | 공식 설정으로 JS/TS 46개 파일 ESLint, 텍스트 48개 파일 Secretlint 통과. 규칙 완화·ignore 추가 없음. 후속 변경만을 대상으로 한 canonical harness의 lint·secrets 단계도 통과 |
| 전체 harness | 미통과. 하네스 자체 11개 테스트와 lockfile·lint·secrets 후 architecture 단계에서 누락된 원본 경로 관련 31건으로 중단. 모바일·데스크톱·공통 앱 원본 부재를 구현 오류 해결 또는 전체 통과로 기록하지 않음 |
| 실제 CSS | 원본 CSS 14개, 폰트 CSS·사용 서체를 복구하고 Vite·정식 PostCSS를 거쳐 13개 스타일 진입의 HTTP 200·CSS 모듈 생성을 확인. 화면 렌더링 검증과 구분 |
| 실제 브라우저 | 미검증. Chromium 실행 파일이 없고 공식 Playwright headless shell 다운로드가 네트워크 정책의 403으로 차단되어 중단. 준비한 컴포넌트 화면의 1440×900·375×812·3개 테마 렌더링, 오버플로·터치 영역·콘솔 검사는 통과로 기록하지 않음 |
| 전체 타입·빌드·번들·PostgreSQL | 미검증. 전체 게이트와 실제 DB 페이지 조회 결과를 별도로 확인해야 함 |
| main 병합·운영 반영 | 두 기능 PR의 main 병합 확인. 운영 배포 완료·배포 SHA 일치는 미확인 |
| 배포와 롤백 | 대상 main SHA, 필수 `core`·`verify` 성공, 직전 정상 버전과 배포 후 스모크가 확보된 뒤 기존 배포 절차 적용 |

당시 최종 기능 테스트는 서로 다른 **21개 파일·287개 테스트**다. API 124개, 기존 탐색 화면 101개, 새 장바구니 24개, 상세·내비 38개로 구성된다. 하네스 자체 11개는 이 합계에 포함하지 않는다. Vitest의 실제 설정·alias·변환기를 상속해 native config loader와 단일 worker로 실행했고 종료 코드 0을 확인했다. jsdom 검사는 CSS를 생략하므로 실제 화면 검증을 대체하지 않는다. 이 287개를 #3456에서 모두 재실행했다고 기록하지 않는다.

API 대상은 [집계 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.test.ts), [목록 정렬 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-list-order.test.ts), [커서 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-cursor.test.ts), [DB·스타터 병합 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace.service.list-starters.test.ts)와 공개 소셜·생명주기·관련도·배급자 권한 경계다. SQL 구성과 저장소 대역을 사용하는 검증을 실제 PostgreSQL·운영 결제 성공으로 확대하지 않는다.

장바구니 대상은 `use-market-cart.test.ts`, `MarketCartButton.test.tsx`, `MarketCartResource.test.tsx`, `MarketCartPage.test.tsx`다. 가격·최신 공개 head 검증 실패와 계정 전환 뒤 오래된 응답을 막는 경우를 포함한다. 운영 결제·실제 장면 저장은 실행하지 않았다.

API 부분 타입 검사는 실제 `apps/api/tsconfig.json`의 규칙을 상속하고 커서·목록·정렬·집계·서비스 5개 진입 파일과 전이 참조를 검사했다. `asset-catalog-final-api-types.log`에서 진단 0개·종료 코드 0을 확인했다. 복원 원본은 구현 커밋과 Git blob SHA가 같은 파일만 사용했으며 stub·진단 억제·제품 설정 완화를 추가하지 않았다.

독립 읽기 검토에서 계정 분리·공개 집계·DB/스타터 키셋·가격 커서 경계의 추가 차단 문제는 발견하지 못했다. 이 검토도 전체 타입 검사·실제 DB·운영 검증을 대체하지 않는다.

### 7.2 #3456 실제 브라우저 검증 보강 — 로컬 전체 통과·원격 CI 대기

[실행 스크립트](../../scripts/market-cart-browser.mjs), [Playwright 설정](../../config/playwright/playwright.market-cart.config.ts), [기능 검사](../../e2e/market-cart.spec.ts), [시각 검사](../../e2e/market-cart.visual.spec.ts), [API fixture](../../e2e/fixtures/market-cart-api.ts), [브라우저 fixture](../../e2e/fixtures/market-cart-browser.ts), [독립 대비 증명](../../e2e/fixtures/market-cart-contrast-proof.ts), [전용 CI](../../.github/workflows/market-cart-browser.yml)를 추가했다. 실제 Chromium이 원본 Vite 앱의 `/market/cart`·`/market/browse`·`/market/resource/:id`와 CSS·폰트·클라이언트 코드를 실행한다. 별도 컴포넌트 데모를 렌더링한 결과로 실제 라우트 통과를 대신하지 않는다.

참고한 [PR #3449](https://github.com/blue45f/toonstudio/pull/3449)의 [성공 실행 48411195499](https://github.com/blue45f/toonstudio/actions/runs/48411195499)과 그 이후 확인한 [실패 실행 48415348629](https://github.com/blue45f/toonstudio/actions/runs/48415348629)는 별개다. 앞선 성공은 실행 방식과 증거 구조의 참고 사례이며, 최신 실행이나 #3456 CI의 성공 근거가 아니다. #3449의 원본 검사는 `[data-testid="creative-workspace"]` 기능 영역에서 터치 영역·word-break·axe를 검사하고, 문서 오버플로와 이미지는 페이지 전체에서 관찰한다. [성공 사례의 스크립트](https://github.com/blue45f/toonstudio/blob/7b17f399510d64976bc75b083ebebc446fb645a4/scripts/creative-workspace-browser.mjs)

| 검증 구분 | 2026-12-10 보강 작업의 확인 상태 | 근거와 범위 |
| --- | --- | --- |
| 기존 마켓 회귀 재실행 | **12개 파일·157개 테스트 통과** | `market-vitest.log`. 장바구니 훅·버튼·행·페이지, 상세·내비, 정렬 선택·카드·목록 훅·쿼리·브라우즈. 실제 측정 후 수정한 `MarketCartResource`의 12개도 다시 통과했으며 157개에 중복 합산하지 않음. #3448의 287개 전체 재실행과 구분 |
| 브라우저 보고서 판정 회귀 | **39개 통과** | [판정 테스트](../../scripts/market-cart-browser.test.mjs). 필수 검사 누락·중복·다른 제목/파일/프로젝트·건너뛰기·예상 실패·재시도 성공·손상된 JSON·집계 불일치와 18개 화면 증거 누락·중복·손상을 거절. UI 39개 통과라는 뜻이 아님 |
| 독립 대비 증명 회귀 | **46개 통과** | [대비 증명 테스트](../../scripts/market-cart-contrast-proof.test.mjs). 누락·투명도·가림·다른 행별 스택·배경 이미지·효과·부족한 대비·손상된 값 등을 거절. 원본 axe 미판정을 변경하는 검사가 아님 |
| 부분 strict TypeScript | **5개 진입 파일과 전이 소스 543개, 진단 0개** | 원본 `tsconfig.json` 옵션에 Node·Vite 타입을 적용한 `noEmit` 검사. API/browser fixture, 기능/시각 spec, Playwright 설정과 독립 대비 모듈을 포함하며 저장소 전체 타입 검사와 구분 |
| ESLint·Secretlint | **검사한 변경 파일의 개별 실행 통과·종료 코드 0** | 공식 설정으로 변경 코드·설정·문서를 검사. 기본 ignore 대상인 Playwright 설정도 `--no-ignore`로 확인하고 import 간격을 수정해 경고 0개. 신규 대비 모듈·테스트와 최종 문서도 별도 검사 |
| 전체 harness | **미완료** | 이번 환경의 전체 실행은 lint 단계에서 pnpm의 의존성 자동 설치가 저장 공간 부족(`ENOSPC`)을 만나 중단됨. 하네스 무결성 검사·하네스 자체 11개·lockfile 검사 성공을 전체 통과로 확대하지 않음 |
| 실제 Chromium 기능·시각 검사 | **21개 전부 통과, 재시도·건너뛰기 0** | source/checkout `4ddd60f11b48deed6c824e5ec6670f7564e2afa2`, clean tree `8e016cd60fad2060d28a2bfe00f424e892aa63df`. `run-GOfVLb`에 기능 15개·시각 6개, 18 PNG/facts, 21 diagnostics. 비예상 오류 0, 종료 코드 0 |
| #3456 원격 CI | **확인 시점 queued/pending** | [검증 코드의 전용 CI 실행](https://github.com/blue45f/toonstudio/actions/runs/48431429412). 대기열 상태는 성공이 아니다. 최종 PR head의 실행 결과와 artifact는 별도 확인 필요 |
| 실제 API·PostgreSQL·결제·배포 | **이번 브라우저 검사의 범위 밖** | 인증·카탈로그·견적의 fixture 성공으로 실제 DB 정렬·세션 발급·주문·획득·결제 승인·배포 성공을 판정하지 않음 |

위 157개, 보고서 판정 39개, 독립 대비 증명 46개, 타입 검사와 새 브라우저 21개는 검증 대상이 서로 다르므로 하나의 UI 성공 개수로 합산하지 않는다. 두 Node 검사 파일을 함께 실행한 결과는 85개 통과다. Vitest의 native config loader 및 Node의 TS 직접 import 모듈 유형 안내를 테스트 실패로 집계하지 않는다.

실제 렌더링에서 `MarketCartResource` 소재 제목 링크 3개의 높이가 **16px**로 측정되어 44px gate가 실패했다. 제목 링크에 최소 높이·폭 44px를 주고 재실행해 데스크톱 장바구니의 터치 영역·axe 검사가 통과했다. 목록에는 원본 `MarketNavHeader`가 없으므로 준비 조건을 실제 정렬 combobox로 수정했다. 로그인 초기의 `/api/creator/role-workspaces/draft`·`global` 읽기도 원본 계약으로 명시했다. 미등록 API 요청을 무시하는 예외는 추가하지 않았다.

이미지는 실제 스크롤로 lazy loading을 완료한 뒤 촬영하며 `src`·`loading` 속성을 바꾸지 않는다. 닫힌 `details` 내부 이미지는 bounding box가 남아 있어도 `Element.checkVisibility()`로 비표시 상태를 구분한다. 테마·저장소 초기화는 대상 origin에서만 실행해 새 탭과 axe의 `about:blank` 문서에서 발생하던 localStorage 접근 오류를 없앴다.

모바일 실패 trace에서는 키보드 focus·Tab 뒤의 `scrollY=446`을 캡처 helper가 복구했고, 문서 약 450px 위치의 설명이 sticky 헤더 뒤에 놓였다. 측정 전 실제 `scrollTo(0, 0)`과 두 animation frame을 기다리고 `scrollX/Y=0`을 facts·assertion에 포함하도록 고쳤다. 동일 장바구니 scope와 axe 규칙을 유지하며, 설명 문구를 검사에서 제외하지 않는다.

원점 보강 후 모바일 고대비는 통과했지만 밝은·어두운 테마의 설명 문구는 `elmPartiallyObscuring` 미판정이 남았다. 원본 DOM hit test에서는 두 텍스트 행의 스택이 같았고, axe 내부 스택은 불투명 `.route-stage` 뒤의 `svg.site-theme-art--constellation`만 달랐다. 장식 SVG는 첫 행 중앙점에는 있고 다음 행 중앙점에는 없었으며, axe는 불투명 표면 뒤의 차이까지 비교한 뒤 배경색 계산을 중단했다. 장식 제거·검사 범위 축소·규칙 비활성화 대신 이 한정된 경우에 독립 대비 증명을 적용한다.

증명은 단순 텍스트 문단, 같은 불투명 단색 조상까지 행별 스택 일치, 모든 텍스트 경계 포함, 실제 다중 지점 hit test에서 가림 없음, 색을 바꾸는 투명도·필터·이미지·혼합·마스크·생성 콘텐츠 없음, 실제 CSS색을 sRGB로 변환한 WCAG 대비 4.5:1 이상을 요구한다. 차이는 해당 불투명 표면 뒤 장식 SVG에만 있어야 한다. 조건이 빠지거나 모호하면 실패한다. 원본 `axeIncomplete`와 별도의 `contrastProofs`를 함께 보존하고, 증명되지 않은 노드는 `unresolved`에 남겨 실패시킨다. 원본 axe가 자동 통과한 것처럼 기록하지 않는다.

보강 PR의 최초 원격 커밋 `73273c7`과 로컬 `caad8d7246188430b52adb707bb9798da95b1445`는 동일한 tree `89e55fcbd7d1711bb7aa2f1277fa57a0d9c0e1a6`를 가지며 커밋 메타데이터가 다르다. 최종 전체 검사는 원격과 일치하는 `4ddd60f1`의 `workingTreeDirty: false` 상태에서 실행했다. 이 실행 뒤 검증 결과 문서만 갱신하며, 테스트 소스는 바꾸지 않는다.

#### 기능 15개와 시각 프로필 6개의 완료 조건

| 기능 검사 | 개수 | 확인하는 동작 |
| --- | --- | --- |
| 실제 상세→담기→내비→장바구니 | 1 | 수량, 제거, 새로고침 후 영속성 |
| 게스트·두 계정 전환과 늦은 응답 | 2 | 저장 영역 분리·자동 병합 없음·이전 계정 견적 무효화 |
| 현재 공개 head와 최신 견적 | 1 | 담은 ID를 보존하며 현재 공개 릴리스의 개별 결제로 연결 |
| 손상된 견적 | 5 | 음수 가격·다른 통화·상품·릴리스·결제 필요 여부를 거절하고 재시도 |
| 상세 HTTP 오류 | 2 | 404·503에서도 담은 ID를 유지하며 정상 응답 복구 후 진행 |
| 25개 장바구니의 추가 조회 | 1 | 12→24→25개 조회와 계정 복귀 시 조회 범위 초기화 |
| 실제 두 탭 | 1 | 브라우저 `storage` 이벤트를 통한 담기·제거 동기화 |
| 브라우저 저장 실패 | 1 | 성공으로 표시하거나 기존 항목을 제거하지 않음 |
| 도움 반응순 | 1 | URL·API 요청·응답 순서·카드 표시, 정렬 변경 시 이전 커서 폐기 |

위 15개는 `desktop-light`에서 실행한다. 시각 검사는 장바구니·도움 반응 목록·상세 및 키보드 순서를 한 시나리오로 구성하고, `1440×900`·`375×812` 각각의 `light`·`dark`·`contrast`에서 실행한다. 총 **15+6=21개 필수 검사**이며 완주 시 화면 캡처는 프로필당 3개다. 모바일은 `isMobile`·`hasTouch`, 공통으로 `ko-KR`·`Asia/Seoul`·reduced motion을 적용한다.

완료 판정에는 각 검사 제목·파일·프로젝트가 정확히 한 번 존재하고, 첫 실행에서 성공하며 재시도·건너뛰기·예상 실패·미실행·중복·최상위 오류가 없어야 한다. 6개 프로필마다 3개 화면의 PNG 경로와 JSON facts가 각각 한 쌍 있어야 하며 테마·뷰포트도 일치해야 한다. 프로세스 종료 코드 0과 Playwright 결과 집계도 함께 맞아야 한다. 일부 성공 결과나 이전 실행의 JSON으로 누락된 검사를 채울 수 없다.

전체 페이지의 표시된 이미지·폰트·가로 오버플로와 캡처는 유지한다. 터치 영역 44×44px·한국어 어절 줄바꿈·대비/axe의 완료 범위는 장바구니 본문, 목록의 정렬 선택기·도움 반응 표시, 상세의 마켓 내비·장바구니 동작이다. 영역 바깥의 작은 클릭 대상도 facts에 관찰값으로 남긴다. 목록 전체를 탐색했을 때 기존 카드의 generic ARIA label 13개와 가상 요소의 대비 판단 12개가 axe의 `incomplete`로 나왔으며, 이는 검토가 필요한 기존 영역이고 확정 위반 25건이나 페이지 전체 접근성 통과로 설명하지 않는다. 명시한 기능 영역에서는 axe 확정 위반 0개와 독립 증명 후 남은 미판정 0개를 요구한다. 원본 미판정·증명 성공·증명 실패는 각각 구분해 남긴다.

#### 실제 앱과 API fixture의 경계

실제 브라우저의 라우팅·세션 구독·장바구니 저장·두 탭 이벤트는 원본 코드를 사용한다. 테스트 계정 전환은 원본 `emitSession`으로 전달하고, 별개의 독서 서재는 빈 기존 계정 상태로 준비해 `/api/me/merge` POST가 발생하지 않도록 한다. 게스트·계정 장바구니 자체를 세션 전환 helper가 변경하지 않는다.

`BrowserContext.route`는 명시한 loopback origin에서만 인증 세션, 서비스 상태, commerce 설정·견적, 소재 목록·상세·현재 head·이력·소셜·라이브러리 및 실제 앱 시작에 필요한 읽기 응답을 제공한다. 공식 팔레트 payload를 복제한 25개 고정 소재와 별도 현재 head를 사용한다. 외부 origin·미등록 API·쓰기 요청은 실패 ledger와 503/405 응답으로 차단하며 실제 서버로 전달하지 않는다.

상세 404/503, 손상된 견적, 계정 전환 중 지연 견적 취소는 테스트가 주입한 정확한 Request에 연결해 `expectedFailures`에 기록한다. 예상 HTTP 오류는 Request·URL·상태가 일치해야 하고, 콘솔 오류도 관찰한 해당 응답의 네트워크 메시지만 허용한다. 그 밖의 콘솔·pageerror·실패 응답·요청 취소·외부 요청은 실패다. 오류 시나리오가 있다는 이유로 모든 404·503·AbortError를 무시하지 않는다.

helpfulCount 응답 순서는 fixture가 고정한 서버 순서다. 이 검사는 실제 클라이언트가 그 순서와 커서를 전달하는지 검증하지만, PostgreSQL 집계·키셋 SQL·운영 데이터의 동시 변경을 실행하지 않는다. 실제 OAuth 로그인, 획득 저장, 주문 생성, 결제 승인·환불, 배포와 운영 스모크도 포함하지 않는다.

#### 실행과 결과 증거

저장소 루트에서 잠금파일의 의존성과 Chromium headless shell을 준비한 환경으로 실행한다. 브라우저가 없다면 CI와 같은 `pnpm exec playwright install --with-deps chromium --only-shell` 준비가 필요하다. 준비 단계는 패키지·브라우저 다운로드와 로컬 캐시를 변경한다. 검증 자체는 loopback Vite와 격리된 브라우저 context를 사용하고 결과 디렉터리를 생성하며 운영 데이터를 쓰지 않는다.

```sh
node --test scripts/market-cart-browser.test.mjs scripts/market-cart-contrast-proof.test.mjs
node scripts/market-cart-browser.mjs
```

157개 기존 회귀의 재실행 명령은 다음과 같다. 의존성이 이미 준비된 상태에서 실행하며, 의존성 자동 설치가 필요한 환경에서는 설치를 먼저 완료한 뒤 검증한다.

```sh
pnpm exec vitest run \
  apps/web/src/domains/market/hooks/use-market-cart.test.ts \
  apps/web/src/domains/market/components/MarketCartButton.test.tsx \
  apps/web/src/domains/market/components/MarketCartResource.test.tsx \
  apps/web/src/domains/market/pages/MarketCartPage.test.tsx \
  apps/web/src/domains/market/components/MarketNavHeader.test.tsx \
  apps/web/src/domains/market/components/MarketResourceDetailArticle.test.tsx \
  apps/web/src/domains/market/pages/MarketResourceDetailPage.test.tsx \
  apps/web/src/domains/market/components/MarketCatalogSortSelect.test.tsx \
  apps/web/src/domains/market/components/MarketResourceCard.test.tsx \
  apps/web/src/domains/market/hooks/use-market-resources.test.tsx \
  apps/web/src/domains/market/models/market-query.test.ts \
  apps/web/src/domains/market/pages/MarketBrowsePage.test.tsx \
  --maxWorkers=1
```

| 증거 | 내용 |
| --- | --- |
| `artifacts/market-cart-browser/report.json` | 최신 호출의 `running/passed/failed`, 시작·종료 시각, source/checkout/tree SHA, dirty 상태, Node·브라우저 실행 파일 override, 실행 디렉터리, 종료 코드와 완주 판정 |
| `run-*/playwright.json` | 실행별 21개 필수 검사와 프로젝트·제목·파일·상태·재시도·오류·집계의 원본 결과. 실행마다 새 디렉터리를 사용 |
| `run-*/test-results/**` | 원본 화면 캡처, viewport·theme·scope·word-break·터치 영역·이미지·폰트·axe facts, Request/예상 오류/비예상 오류 diagnostics 및 실패 시 trace |
| `workflow-source.json` | CI의 설치 전 source/checkout/tree SHA, dirty 상태, Node 버전, run ID·attempt. 설치나 Chromium 준비가 실패한 경우에도 대상을 식별 |
| CI artifact `market-cart-browser-{run_id}-{run_attempt}` | 성공·실패와 관계없이 업로드를 시도하는 위 증거 묶음. 보존 기간 7일 |

`workingTreeStatusSha256`는 `workingTreeStatusHashScope: "paths-and-status-only"`로 명시된 파일 경로·Git 상태의 해시다. 미커밋 파일 내용 전체의 해시로 설명하지 않는다. 최종 판정에는 실제 실행 소스와 해당 실행의 증거를 대조해야 한다.

**최종 실행 결과:** 2026-12-10 08:38:49 KST, `run-GOfVLb`의 `report.status: passed`·21개 통과·18개 화면 증거·비예상 오류 0개를 확인했다. 실제 Chromium은 **158.0.8127.0**, Playwright는 **1.65.2**이며 명시한 로컬 실행 파일을 사용했다. CI가 잠금파일로 준비하는 Chromium 159 실행과 구분한다. axe 확정 위반은 0개다. 밝은·어두운 모바일 장바구니의 원본 미판정 **2개 노드**는 그대로 보존했고, 별도 증명에서 각각 **8.864469570822338:1**, **9.265267764381361:1**을 확인해 남은 미판정은 0개다.

이전 `4c84b6a06fc9e278d8dd6be6ec48c75717e103df`의 18통과·3실패 실행은 `run-uZr4Xv`에 보존하며 성공 개수에 포함하지 않는다. #3456 CI는 확인 시점 대기 중이며 main 병합·운영 배포는 수행하지 않았다. 결과 묶음에는 최종 원본 보고서·PNG/facts·diagnostics·검증 로그와 이전 실패 진단을 함께 보존한다. `report.status`가 `passed`가 아니거나 필수 결과가 빠지면 실패 근거를 보존하고 수정 후 새 실행으로 재검증하며, 이전 artifact를 재사용해 완료 처리하지 않는다.

운영 절차와 상시 승인 범위는 [AGENTS.md](../../AGENTS.md), [배포 빠른 시작](../operations/ai-deployment-quickstart.md)을 따른다. 이번 문서와 기능 대응표는 필수 CI나 운영 검증을 대신하지 않는다.
