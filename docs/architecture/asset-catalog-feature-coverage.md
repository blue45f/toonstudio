# 3D 소재 카탈로그 기능 대응과 검증 범위

- 문서 상태: `migration`
- 확인일: 2026-12-10
- 이번 문서·필수 테스트 목록의 통합 기준: `801ae3ff98fd89fa1d5757390ae161332ad9bb44`. 아래 이전 PR의 실행 이력과 이번 통합본의 검증은 구분한다.
- 이번 후속 구현: 승인된 primitive 17종의 독립 3D 장면 준비와 공개 후보 AI 추천. 구현 범위는 §3, 실행 환경별 검증과 남은 확인은 §6·§7.4에 기록한다.
- 요청 대상: <https://toonsquare.imweb.me/>
- 기능 감사 기준: `bcb151ffe778eeb3aaa8ff4a31957dea566fb4c4`
- 최초 변경 기반: `870b574896c296ad09012ff099d083c00e500c72`
- 이름 전체 정렬·3D 제작 연결: [PR #3430](https://github.com/blue45f/toonstudio/pull/3430), main 병합 `4323fb7df95d0238e868a3251c8fd90166b4012a`
- 가격·공개 후기 전체 정렬: [PR #3439](https://github.com/blue45f/toonstudio/pull/3439), 구현 `380a940f3fa417344c60ca38845f1263cbb7f481`, main 병합 `4596f547e1ee274157fc4fd13dd341eac98d73a9`
- 장바구니·공개 반응·커서 보강: [PR #3448](https://github.com/blue45f/toonstudio/pull/3448), 구현 `2ce8ab6c7fdf9db44f193eff654feeb7f794e462`, main 병합 `ec12295ef8aae69dcc8ff35f738ee0561efdc3be`
- 추가 보강: [PR #3455](https://github.com/blue45f/toonstudio/pull/3455)에 판매자 문의 초안·유료 구매 인증과 계정 전환 시 결제 화면의 소유권 경계를 반영한다. 해당 구현과 본 문서는 같은 후속 변경 범위에 포함된다.
- 사진 후기 후속: [PR #3457](https://github.com/blue45f/toonstudio/pull/3457)에 전용 저장 원장·사진 첨부·포토 필터와 운영자 배치 편집·감사 기록을 구현했다. 관련 API·DB·브라우저 검증과 별개로 전체 검증·운영 활성화는 확인 중이다.
- 통합 검증: #3457의 `a90dff7b8a76f0e369014bd3d3ac9613ae83e480`은 main `571e302`와 #3455 head `634566e`를 모두 포함한다. main 대상으로 전환한 뒤 후속 커밋의 `synchronize` 이벤트로 전체 CI를 진행하며, #3455의 변경을 별도로 중복 개발하지 않는다.
- 반영 구분: 위 세 구현의 main 병합을 확인했다. 필수 CI·전체 검증·운영 배포 성공과는 별개다.
- 실제 브라우저 검증 보강: [PR #3456](https://github.com/blue45f/toonstudio/pull/3456). 기존 21개 Chromium 검사와 18개 화면 증거를 확인했으며 [원격 CI 48432661352](https://github.com/blue45f/toonstudio/actions/runs/48432661352)도 성공했다. 최신 main 통합 이후의 추가 검사는 별도로 검증한다.
- 이 문서는 공개 기능 조사, 기존 소스의 연결 상태, 이번 변경 범위와 남은 검증을 구분한다. 전체 서비스의 기능 동등성이나 운영 반영 완료를 선언하는 문서가 아니다.

## 1. 근거와 판정 기준

| 구분 | 의미 | 완료 판정에 사용할 수 있는 범위 |
| --- | --- | --- |
| 공개 화면 관찰 | 공식 공개 페이지의 텍스트, 링크, 선택지와 렌더링 결과를 읽음 | 해당 UI와 진입점이 공개되어 있다는 사실 |
| 공식 설명 | 제품 소개·도움말에 기능이 기재됨 | 공급자가 설명하는 기능 범위. 로그인 후 동작·성능 보장은 별도 |
| 소스 연결 확인 | 라우트, 실제 호출자, 상태·저장·전달 코드를 읽음 | 해당 코드 경로가 존재하고 연결되어 있다는 사실 |
| 실행 검증 | 관련 테스트·브라우저·실제 API에서 성공 결과를 확인함 | 실행한 환경·입력·커밋으로 한정한 동작 증거 |

공개 조사에는 웹 검색과 Firecrawl의 공개 페이지 렌더링을 사용했고, Mac에 연결된 REA 6.9.0 MCP의 `inspect_web_page`를 격리된 브라우저 프로필에서 메인·한국어 목록·사무실 상세의 세 페이지에 실행하여 모두 성공 응답을 확인했다. 로그인, 가입, 결제, 리뷰·문의 전송, 타사 에셋의 복제·게시와 비공개 API 호출은 수행하지 않았다. 비공개 모델·학습 데이터·추천 알고리즘은 관찰 범위에 포함하지 않는다.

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

REA로 읽은 상세 구매평 안내에는 구매자만 작성할 수 있고 별점은 5점 만점이며, 삭제 전까지 게시 기간을 제한하지 않는다고 기재되어 있다. 운영자가 선정한 best 구매평은 배지와 상단 배치를, worst 구매평은 하단 배치를 적용한다. 이 운영자 편집 기능은 공개 도움 반응 수에 따른 정렬과 별개다. 0원 상품에 구매·장바구니 UI와 외부 공유작업 링크가 함께 존재한다는 사실만으로 결제가 필요한 상품으로 판정하지 않는다.

카테고리 경로는 [기타](https://toonsquare.imweb.me/227), [씬](https://toonsquare.imweb.me/699583683), [공간](https://toonsquare.imweb.me/244301454), [요소](https://toonsquare.imweb.me/228), [포즈](https://toonsquare.imweb.me/229)다.

## 3. ToonStudio 마켓의 기존 구현과 이번 보완

아래 기존 구현 판정은 기능 감사 기준 SHA의 소스 읽기에 근거한다. 관련 파일은 변경 브랜치에서 다시 대조해야 하며, 소스 존재를 운영 동작 검증으로 대체하지 않는다.

| 사용자 흐름 | 기존 구현 근거 | 판정과 이번 보완 |
| --- | --- | --- |
| 소재 탐색 | [마켓 라우트](../../apps/web/src/app/routes/groups/market.routes.tsx), [목록 화면](../../apps/web/src/domains/market/pages/MarketBrowsePage.tsx) | `/market/browse`에 검색·필터·목록과 페이지 추가가 연결되어 있음 |
| 분류 | [작업군·하위 분류](../../apps/web/src/domains/market/models/market-resource-taxonomy.ts) | 기존 3D 소재·프리셋에 실제 primitive 포즈 8종·공간 8종·복합 장면 1종을 추가. 승인된 자산에만 분류 태그를 부여하며 기존 `3d-preset` 계약으로 전달. rig·관절 포즈 파일이나 외부 모델 묶음의 지원으로 확대하지 않음 |
| 전체 목록 정렬 | [정렬 계약](../../packages/contracts/src/creator-marketplace-resource-sorting.ts), [저장소](../../apps/api/src/modules/creator-marketplace/creator-marketplace.repository.ts) | 기준 소스의 `newest`·`relevance`에 `nameAsc`·`nameDesc`·`priceAsc`·`priceDesc`·`reviewCount`·`helpfulCount`를 추가. 새 정렬은 DB 키셋 조회와 공식 스타터 병합에 같은 정렬값·경계를 적용 |
| 공개 후보 AI 추천 | [추천 서비스](../../apps/api/src/modules/creator-marketplace/creator-marketplace-ai-recommendation.service.ts), [명시적 요청 패널](../../apps/web/src/domains/market/components/MarketAiRecommendations.tsx) | 현재 공개 필터의 후보 최대 20개 중 최대 5개와 이유를 추천. 별도 버튼으로 요청하며 전체 카탈로그 AI 정렬·외부 모델 품질 동등성은 미검증 |
| 불러온 목록 정렬 | [화면 정렬](../../apps/web/src/domains/market/models/market-similar-resources.ts) | 기존 `displaySort=nameAsc`는 현재 로드한 결과만 정렬함. 이를 전체 카탈로그 이름 정렬로 설명하지 않음 |
| 상품 상세 | [상세 본문](../../apps/web/src/domains/market/components/MarketResourceDetailArticle.tsx) | 미리보기, 패키지 항목 선택, 사용권, 3D 뷰어, 획득과 Studio 인계가 연결됨 |
| 보관·비교·구매 | [마켓 라우트](../../apps/web/src/app/routes/groups/market.routes.tsx) | `/market/library`·`/market/wishlist`·`/market/compare`·`/market/checkout/:id`·`/market/orders` 존재. 이번 보강으로 `/market/cart`와 상세·내비 진입을 추가. 장바구니는 여러 소재를 보관하고 각각 진행하며 주문·결제 계약은 기존 단일 상품 단위 유지 |
| 후기·문의 | [공개 질문·답변](../../apps/web/src/domains/market/components/MarketCommentsSection.tsx), [소셜 권한 검증](../../apps/api/src/modules/creator-marketplace/creator-marketplace-social.service.ts) | 공개 질문·1단계 답글·배급자 답변 완료/대기 필터와 검색이 있음. 후기 작성은 서버에서 소장·지원 종류의 Studio 설치 근거를 확인함. 이번 보강으로 환불되지 않은 실제 유료 주문에 대한 구매 인증과 기존 개인 메시지를 이용하는 판매자 문의 초안을 추가. 사진 첨부·전체 포토 필터·운영자 추천/하단 배치는 #3457에서 구현하고 관련 검사를 통과했으며 전체 통합·운영 확인은 별도 |
| 가격 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts), [가격 표시 정책](../../apps/web/src/domains/market/models/market-price.ts) | 무료 운영 모드는 0원. 유료 모드는 활성 개별 상품 가격을 우선하고 없으면 기본 마켓 가격을 사용. 목록 정렬 시점의 공개 가격이며 결제 확정 금액은 결제 견적으로 다시 확인 |
| 후기 수 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts) | 배급자·패키지 정본 키에 대응하는 `hidden=false` 공개 리뷰 전체를 집계. 릴리스 UUID나 현재 페이지의 후기 표본으로 순위를 만들지 않음 |
| 공개 반응 정렬 | [서버 가격·후기 집계](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.ts) | 같은 패키지의 공개 리뷰에 연결된 `reviewLikes` 행수 합계를 `helpfulCount`로 제공. 리뷰와 조인해 댓글 반응·삭제된 리뷰의 잔여 반응·숨긴 리뷰를 제외하며 사용자·소장 정보를 조회하지 않음 |
| 카드의 정렬 근거 표시 | [선택적 목록 요약 계약](../../packages/contracts/src/creator-marketplace-resource-sorting.ts) | 응답의 선택적 `catalog.priceKrw`·`catalog.reviewCount`·`catalog.helpfulCount`를 카드와 행에 표시. 상품별 가격에는 표준 가격 캡션을 붙이지 않고 0원·후기 0개·반응 0개를 보존. 필드 없는 응답을 0으로 단정하지 않음 |
| 비공개 고객지원 | [상세 본문](../../apps/web/src/domains/market/components/MarketResourceDetailArticle.tsx), [지원 화면](../../apps/web/src/domains/legal/SupportPage.tsx) | 기존 `/support#support-chat`의 계정↔운영자 상담을 상세에서 연결. 서버는 문의 소유자와 운영자 권한을 구분한다. 판매자별 개인 수신함과는 별개이며 화면 이동으로 상담·메시지를 자동 생성하지 않음 |
| 창작 도구 진입 | `/studio/poser`·`/studio/bg3d`·`/studio/templates` | 3D 작업군의 도구 링크와 승인된 recipe의 독립 장면 준비를 연결. 준비 뒤 실제 컷 삽입은 사용자가 편집기에서 수행하며 도구 이동·장면 준비를 원고 삽입 완료로 표시하지 않음 |

### 승인된 primitive 상품과 3D 장면 인계

[승인 레지스트리](../../packages/contracts/src/creator-marketplace-procedural-recipes.ts)와 [공식 스타터 추가분](../../packages/contracts/src/creator-marketplace-procedural-starter-catalog.ts)은 기존 BG3D blueprint 자산 ID를 사용하는 무료 상품 17개를 등록한다. 고정된 인물 자세 8개, 공간 8개, 인물과 공간을 결합한 아파트 독서 장면 1개다. 모든 항목은 기존 `3d-preset`·`procedural-recipe`·`studio-bg3d-preset-v1` 계약을 사용하고, 전달 정의에는 승인된 `recipeId`만 담는다. 새로운 DB 종류나 임의 코드 실행 형식을 추가하지 않는다. 기존 공식 카탈로그 143개는 공개 값과 manifest 해시를 유지한다.

[수신 검증](../../apps/web/src/domains/creator/bg3d/studio-marketplace-procedural-reference.ts)은 상품 ID·종류·공식 발행자·manifest 해시/크기·sourceRef·provenance가 등록된 패키지와 일치하는지 확인한다. 잘못된 자산 ID, 다른 종류, 출처 바꿔치기와 임의 recipe·추가 매개변수·초과 크기는 거절한다. [장면 준비](../../apps/web/src/domains/creator/bg3d/studio-marketplace-procedural-scene.ts)는 기존 blueprint·geometry·예산 검사·scene normalizer를 사용해 독립 장면을 만든다. 현재 원고나 저장소를 준비 함수의 입력으로 받지 않으며 계정/요청 경계가 바뀌면 적용을 중단한다.

[카탈로그 열기](../../apps/web/src/domains/creator/studio-marketplace-catalog-open.ts)와 [인계 모델](../../apps/web/src/domains/market/models/market-studio-handoff.ts)의 안내는 `Studio에서 3D 장면 준비`다. 준비 성공은 `catalog-opened` 근거로 기록한다. 사용자가 장면을 확인하고 컷 삽입을 별도로 진행해야 하며, 준비 단계에서 `asset-inserted`나 원고 삽입 완료로 안내하지 않는다. [획득 안내](../../apps/web/src/domains/market/components/MarketAcquisitionModal.tsx)와 [진행 안내](../../apps/web/src/domains/market/components/MarketInstallJourney.tsx)는 각 소재의 `summary`·`completionEvidence`를 사용한다.

신규 상품의 [미리보기 분기](../../apps/web/src/domains/market/components/MarketScene3dPreview.tsx)는 다른 모델 사진이나 일반 아이콘을 해당 상품의 실제 렌더처럼 표시하지 않는다. 상품 커버와 상세에서 승인된 17종의 정적 구성도를 표시한다. 실제 도형과 색상을 카메라 시점에서 투영한 SVG이며, 지하철과 SF 복도는 벽과 천장이 시야를 가리지 않도록 초기 시점을 조정했다. 등록 정보가 맞지 않거나 이미지가 로드되지 않으면 구성도를 사용하지 않는다. 저장소 루트에서 `node --import tsx apps/web/src/domains/creator/bg3d/__fixtures__/market-procedural-preview/generate-market-preview-proof.mts`로 일치 여부를 확인하고, 변경 시에만 `--write`로 다시 생성한다. 정본 geometry·카메라 경계·직렬화 검증은 §7.4에 기록하며, 17종의 실제 앱 렌더와 복합 장면의 컷 삽입·저장·재열기는 별도 브라우저 검증 대상이다. 고정 primitive 인물은 skeleton·rig·관절 편집 포즈 팩을 대신하지 않는다.

### 공개 후보 AI 추천

[목록 화면](../../apps/web/src/domains/market/pages/MarketBrowsePage.tsx)의 AI 추천은 사용자가 직접 입력한 500자 이내 설명, `public`/`private` 분류와 전송 동의를 확인한 뒤 버튼을 누를 때만 실행한다. 현재 공개 필터에서 검색어가 있으면 관련도순, 없으면 최신순의 후보 최대 **20개**를 가져와 그중 최대 **5개**를 추천한다. 기존 `relevance`·로컬 적합도 정렬을 AI로 바꾸거나 전체 카탈로그를 AI 점수로 정렬하는 기능은 아니다. 제외어·받은 소재 숨김 등 공개 후보 조회와 맞지 않는 조건에서는 요청을 막고 해제 안내를 표시한다.

[요청 계약](../../packages/contracts/src/creator-marketplace-ai-recommendation.ts)과 [컨트롤러](../../apps/api/src/modules/creator-marketplace/creator-marketplace-ai-recommendation.controller.ts)는 `POST /api/creator/marketplace/resources/recommendations`에서 기존 세션·CSRF 정책과 UUID `Idempotency-Key`를 사용한다. 모델에 전달하는 내용은 새 설명과 공개 후보의 ID·이름·종류·최대 4개 태그다. 원고·개인 보관함·manifest 본문·파일·리뷰·서명 URL은 읽어 전송하지 않는다. 서버가 후보를 결정하며 호출자가 후보 ID·모델·제공자·크레딧 상한을 주입할 수 없다.

[좁은 텍스트 facade](../../apps/api/src/modules/studio-ai/studio-ai-text.facade.ts)는 기존 Studio AI의 제공자 선택·전송 정책·admission·멱등성·운영 예산·사용자 크레딧 원장을 재사용한다. 명시적 dataClass와 `allowTrainingProviders: false`, 사용자 크레딧 상한 `maxCredits: 0`을 전달하며 별도의 제공자 동의를 만들어 넣지 않는다. 이 상한은 운영 추론 비용이 0이라는 뜻이 아니다. 제공자 설정·전송 정책·운영 한도에서 거절되면 기존 정책대로 실패한다.

모델 응답은 중복 없는 후보 ID와 URL·HTML·코드/링크 표기를 거르는 한 줄 이유를 담은 strict JSON으로 제한한다. 추론 뒤 현재 공개 head와 manifest 해시를 다시 확인한다. 계정·입력·필터 전환은 동의를 해제하고 이전 응답을 버리며, 취소·연결 종료와 서버 30초/클라이언트 35초 상한을 적용한다. 실패 시 자동으로 새 추론을 재시도하지 않는다. 세션·CSRF·취소·후보 검증의 테스트 통과는 실제 제공자 추론·추천 품질·운영 과금의 검증과 구분한다.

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

### 계정 전환과 결제 소유권

[결제 화면](../../apps/web/src/domains/market/pages/MarketCheckoutPage.tsx)은 상품뿐 아니라 인증 계정이 바뀔 때 견적·구매 동의·준비 주문·영수증과 결제 위젯 상태를 새로 시작한다. 조회·주문·SDK 준비·승인 응답·획득 조회 사이마다 현재 계정과 화면 소유권을 다시 확인한다. React가 새 계정 화면을 그리기 전이라도 이전 계정의 결제 버튼은 새 결제창을 열지 않는다. 위젯의 DOM 식별자도 화면 인스턴스마다 달라서 늦게 완료되는 이전 SDK 호출이 새 계정의 위젯 위치를 선택할 수 없다.

이미 서버에 전달된 결제 요청을 취소했다고 표시하지 않는다. 그 응답을 새 계정의 상태·영수증·소재 획득으로 이어 붙이지 않고 실제 주문의 소유권과 처리 결과는 기존 서버 계약이 확인한다. 계정 전환 뒤 돌아오는 오류 설명도 새 화면에 표시하지 않는다.

### 유료 구매 인증 후기

[구매 인증 조회](../../apps/api/src/modules/creator-marketplace/creator-marketplace-review-purchase.ts)는 현재 공개 후기 페이지의 작성자만 대상으로 실제 획득 권한과 그 권한의 원본 주문을 연결한다. 계정·상품 종류·상품 ID가 일치하고 취소되지 않은 권한이어야 한다. Toss의 실제 결제, 승인 완료, 양수 결제금액, 잔여금액과 최초 금액 일치, KRW, 유효한 승인 시각을 확인하며 무료·모의·테스트 결제, 취소·전체/부분 환불, 판매자 본인 후기를 인증하지 않는다. 공개 응답에는 인증 여부만 추가하고 주문 번호·결제 키·금액을 전달하지 않는다.

기존 엄격한 응답 검증 클라이언트의 호환성을 위해 확장 응답은 `Accept: application/vnd.toonstudio.market-social.purchase-verification+json`을 요청하는 조회에만 제공한다. 응답은 기존 `Vary`를 보존하며 `Accept`를 병합한다. 요청하지 않은 기존 조회·수정 응답은 예전 형식을 유지한다. 새 클라이언트는 후기 변경 후 인증을 포함하는 조회를 다시 실행한다. `verifiedPurchase`는 서버 출력 필드이며 작성 요청으로 위조할 수 없다.

### 판매자 비공개 문의

[판매자 문의 버튼](../../apps/web/src/domains/market/components/MarketSellerMessageButton.tsx)은 사용자가 누른 뒤 현재 공개 상품의 배급자·패키지·종류와 공개 프로필을 재확인하고 기존 메시지 작성 화면을 연다. 공식 스타터의 합성 배급자와 본인에게 보내는 문의는 제외한다. 비로그인 이용자는 기존 로그인 안내로 이동한다. 계정이나 상품이 바뀐 뒤 도착한 조회 결과는 사용하지 않는다.

[상품 문의 초안](../../apps/web/src/domains/messages/public/message-request-draft.ts)은 상품 제목과 검증된 내부 상품 링크를 담고 사용자가 수정할 수 있다. URL에서 임의 본문·외부 링크를 받아 메시지에 주입하지 않는다. 실제 전송은 기존 메시지 화면의 명시적인 보내기로만 실행되며 기존 서버의 수신 허용·차단·참여자 권한을 적용한다. 메시지 안의 상품 링크는 전체 한 줄이 올바른 내부 상품 경로인 경우에만 링크로 표시한다. 별도 상품별 판매자 수신함이나 자동 문의 전송은 제공하지 않는다.

### 사진 후기와 임시 업로드 수명

[사진 후기 PR #3457](https://github.com/blue45f/toonstudio/pull/3457)은 후기당 최대 5개의 PNG·JPEG를 받아 검증·디코딩 후 PNG로 다시 인코딩한다. 입력은 파일당 5MiB 이하, 결과는 긴 변 1,600px·4MiB 이하로 제한한다. 공개 화면은 사진이 있는 전체 후기의 서버 키셋 페이지를 조회하며, 첫 100개의 일반 후기만 골라 포토 목록으로 표시하지 않는다.

전용 첨부 원장은 소유자·상품·후기·객체 주소와 업로드/정리 임대를 함께 관리한다. 후기 저장 시 사진 연결·교체는 같은 DB 트랜잭션에서 처리한다. 다른 계정 사진, 이미 연결된 사진의 임시 삭제, 다른 상품의 사진 재사용을 거절한다. 미게시 사진은 만료·정리하며 후기나 계정이 지워져도 객체를 지울 주소는 남긴다. 기존 작품 원고의 객체 원장·용도 분류와 결합하지 않는다.

편집 중 미리보기는 로컬 객체 URL을 사용하고 취소·계정 전환·화면 종료 때 해제한다. 기존 후기의 사진을 편집 화면에서 제외했다가 취소해도 원래 게시 사진은 유지한다. 업로드 준비 응답 유실은 동일 operation ID로 조회하고, 이미 만료·삭제된 업로드는 새 ID로 다시 시작한다. 사진 기능을 확인하지 못하면 사진을 빠뜨린 텍스트 후기 저장이나 잘못된 빈 포토 목록을 성공으로 표시하지 않는다.

사진은 후기 게시와 함께 공개됨을 작성 화면에 안내한다. 새 첨부 API는 활성 설정과 저장소 준비 상태를 확인한다. `MARKET_REVIEW_IMAGES_ENABLED`는 기본 비활성이며 실제 비공개 R2 저장소의 업로드·읽기·삭제 왕복은 아직 실행하지 않았다. 정상 요청·보관된 바이트 검증과 운영 활성화는 구분한다. 새 원장 `0161_marketplace_review_attachment.sql`은 마이그레이션 목록과 엄격한 readiness 검증에 포함하므로 마이그레이션을 먼저 적용해야 한다. 구형 클라이언트의 사진 없는 수정 경로가 원장을 직접 쓰지 않는다는 사실이 마이그레이션 전 앱 기동 준비 완료를 뜻하지 않는다.

### 운영자 후기 배치와 변경 기록

운영자는 공개 후기의 배치를 `featured`(운영자 추천), `normal`(기본 위치), `deprioritized`(하단 표시)로 관리한다. 공개 화면에는 추천 배지와 배치 우선순위를 안내하며 별점·후기 본문은 수정하지 않는다. 동일한 배치 안에서는 선택한 도움순·최신순·평점순을 적용한다. 포토 목록도 전체 서버 조회에서 같은 배치 우선순위를 적용하고, 같은 배치에서는 최신순과 후기 ID로 페이지를 구분한다.

[관리자 배치 화면](../../apps/web/src/domains/market/components/MarketReviewCurationControl.tsx)은 서버가 확인한 `canCurateReviews`가 있을 때만 표시한다. 사용자가 관리 버튼을 눌러야 비공개 상태를 조회하고, 변경 사유와 현재 revision을 함께 전송한다. 동시 수정의 409나 저장 응답 유실에서는 자동으로 다시 쓰지 않는다. 최신 상태를 명시적으로 불러온 뒤 새로 선택하며, 계정·세션 세대가 바뀌면 이전 사유와 응답을 새 화면에 이어 붙이지 않는다.

[전용 repository](../../apps/api/src/modules/creator-marketplace/creator-marketplace-review-curation.repository.ts)는 현재 활성 관리자·운영자 권한을 잠금 안에서 재확인하고 후기 행을 잠근다. 현재 상태 변경과 변경 전후 placement·revision·사유·처리자 기록은 한 트랜잭션에서 저장한다. 현재 상태의 후기 ID와 감사 기록의 UPDATE·DELETE·TRUNCATE를 runtime ACL에서 허용하지 않으며, 감사 표에는 별도 불변 트리거도 둔다. 당시 처리자와 후기 식별자는 감사 원장의 문자열로 보존되어 계정·후기 삭제가 과거 기록을 지우지 않는다.

공개 배치 확장은 별도 Accept 표현을 요청한 클라이언트에만 반환한다. 공개 쿼리는 placement와 revision만 읽고 사유·처리자를 SELECT하지 않는다. 구형 응답과 v1 포토 커서는 그대로 유지하며, 배치 정렬을 요청한 조회는 우선순위를 포함하는 v2 커서를 사용한다. 두 정렬 모드의 커서 혼용은 거절한다. 조회 사이 배치 변경은 고정 스냅샷을 제공하지 않으므로 최신 목록이 필요하면 새로고침한다. `0162_marketplace_review_curation.sql`과 전용 ACL·relation 등록을 API 배포 전에 적용해야 한다.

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

## 6. 요청 스토어의 남은 작업과 별도 범위

2절은 요청된 공개 소재 스토어에서 직접 관측한 기능이고, 3절은 ToonStudio의 구현 대응이다. 로그인 후 실행하지 않은 동작을 원본의 필수 미구현 기능으로 단정하지 않는다. ToonStudio의 실제 사용 완료를 보고하기 위한 검증과 별도 Tooning 제품군의 기능 감사도 구분한다.

### 관측된 기능 중 직접 대응이 남은 부분

| 항목 | 확인된 격차 | 완료 판단에 필요한 작업 |
| --- | --- | --- |
| 포즈·공간·씬의 세분 카탈로그 | 실제 고정 primitive 포즈 8종·공간 8종·복합 1종의 분류·수신 검증·장면 준비를 구현했다. 외부 모델 전체나 rig·관절 포즈 팩과의 동등성은 확인하지 않았다 | 17종의 실제 앱 렌더와 복합 장면의 원고 삽입·저장·재열기를 확인한다. 추가 모델·rig는 실제 자산·사용권·지원 형식·편집/복원 검증이 있어야 상품으로 등록한다 |
| AI 추천 정렬 | 현재 공개 후보 20개 중 최대 5개를 설명과 함께 추천하는 별도 요청 경로를 구현했다. `relevance`는 계속 검색 관련도이며 전체 카탈로그 AI 정렬은 제공하지 않는다 | 실제 허용 제공자 추론·운영 한도·취소와 실제 브라우저 동선을 검증하고 추천 품질 평가 기준을 정한다. 외부 비공개 모델 재현이나 품질 동등성을 주장하지 않는다 |
| 인기순의 의미 | 원본의 인기순 선택지는 관측했으나 집계 기준은 알 수 없다. ToonStudio의 도움 반응순은 공개 리뷰 반응의 합계다 | 현재 명칭과 공개 근거를 유지하며 판매량·고유 이용자 수·원본 인기 지표와 같은 값으로 설명하지 않는다 |

### 구현했으나 통합·운영 확인이 남은 항목

| 항목 | 남은 확인 |
| --- | --- |
| 통합 코드와 운영 반영 | 최신 통합본의 정본 하네스·빌드·번들, 필요한 원격 CI, main 병합, 정확한 배포 SHA와 운영 스모크 |
| 사진 후기 | 전용 원장·사진 연결/교체·미게시 만료·삭제/GC·전체 포토 필터는 구현·개별 검증했다. `MARKET_REVIEW_IMAGES_ENABLED` 기본 비활성과 저장소/readiness 경계는 유지한다. 실제 비공개 R2 업로드·읽기·삭제 왕복, 운영 migration·활성화와 인증된 실제 API 검증이 완료되기 전에는 운영 준비 완료로 판정하지 않는다 |
| 운영자 후기 배치 | 추천/기본/하단, 공개 배지, 비공개 사유, revision 충돌, 감사 기록과 일반·포토 정렬은 구현했다. 운영 migration·권한 적용과 실제 운영 화면/API 연결을 확인한다 |
| 판매자 문의 | 실제 두 계정의 수신 설정·차단·요청 수락·대화 연결. 조회와 초안 생성의 검증을 실제 메시지 전달 성공으로 확대하지 않는다 |
| 소재 탐색·인계 | 승인된 17종의 단위 검증과 별개로 실제 App에서 상세→획득→3D 편집기→컷 삽입→내보내기→저장→새로고침/재열기를 확인한다. 실제 렌더 캡처·썸네일과 선택 상품의 일치도 확인한다. 외부에서 관측한 범위는 공유작업 링크까지이며, 이 완주 검증은 ToonStudio의 내부 수용 기준이다 |
| 유료 에셋·실제 모델 | 새 17종은 무료 자체 primitive 상품이다. 유료 주문·권한·다운로드·환불, 외부 모델의 사용권·실제 파일 인계와 rig·재질·관절 복원은 이번 결과로 검증하지 않았다. 해당 상품과 운영 흐름별로 확인한다 |
| AI 실제 운영 | Cloud 및 Mac의 6개 관련 suite는 통과했으나 외부 제공자 추론은 실행하지 않았다. 실제 모델·계정 설정·전송 정책·운영 예산·추천 품질과 브라우저 수용 검증이 남아 있다 |
| 실시간 목록 | 가격·공개 후기·반응·운영자 배치가 페이지 사이 바뀔 때 갱신·재탐색 동작을 확인한다. 첫 조회 시점의 고정 결과를 제공하는 목록으로 설명하지 않는다 |

### 별도 Tooning·교육 제품군

Stories 집필·세계관, Editor 컷 편집, 3D Studio의 포즈·의상·표정·장면 편집, 생성 공급자, 협업 및 교육 제품군은 4·5절의 별도 감사 범위다. 다음 항목을 소재 스토어 PR의 완료 조건으로 묶지 않는다.

- 생성 콜백이 연결되지 않은 별도 모델러 패널의 성공 이력 표시.
- VRM·공유 stage 정본의 표정·의상·환경과 자동 브리프 일치.
- 실제 두 계정의 공동 편집·저장 ACK·단절 복구 및 공유 씬 미리보기 동등성.
- 교사·학생·학급 권한, Board·Magic·Character/GPT 및 과거 홍보·준비 중 기능.

### 외부 동작을 관측하지 않은 선택 확장

| 항목 | 현재 판정 |
| --- | --- |
| 다른 기기 장바구니 동기화 | 원본에서는 장바구니 진입 UI만 관측했고 다른 기기 복원은 실행하지 않았다. 원본에 해당 기능이 없다는 뜻도 아니다. ToonStudio는 현재 계정별 브라우저 저장이다 |
| 여러 상품의 한 번 결제·공유 합계 | 원본의 실제 다중 상품 주문·결제 승인을 실행하지 않았다. ToonStudio 도입 시 별도의 주문·정산·환불 계약이 필요한 확장이다 |
| 첫 조회 시점의 고정 순위 | 원본의 스냅샷 보장 여부를 확인하지 않았다. 현재 실시간 목록과 별개로 만료·동시 변경 계약이 필요하다 |
| 공유 장면의 권한·유효기간·철회·완전 복원 | 공개 `shareWork` 링크는 관측했지만 상세 정책과 로그인 후 동작은 미관측이다. 별도 공유 기능 감사에서 확인한다 |

### 기존 인계 안내의 정확성 개선

`MarketAcquisitionModal`과 `MarketInstallJourney`의 공통 소개를 기존 `MarketStudioHandoff.summary`·`completionEvidence`에 맞췄다. 템플릿·카탈로그는 항목 선택을, CC0 모델·승인된 primitive는 3D 편집기 확인 후 컷 삽입을 안내한다. `catalog-opened`를 `asset-inserted`나 원고 저장 완료로 설명하지 않는다. 문구·인계 모델·preview 분기의 관련 검사는 §7.4에 포함하며, 실제 브라우저에서 영수증과 안내가 일치하는지 추가 확인한다. 이 보완은 기존 안내의 정확성 개선이며 외부 스토어의 새 기능으로 집계하지 않는다.

## 7. 검증 및 반영 기록

2026-12-10 확인 기록이다. #3430·#3439·#3448과 판매자 문의·구매 인증·사진 후기의 검증 이력, §7.2의 #3456 실제 브라우저 검증을 구분한다. 실행한 테스트를 반복 횟수로 합산하지 않으며 이전 변경의 성공 결과를 최신 소스·CI·운영 검증으로 이월하지 않는다.

### 7.1 #3448 구현 당시 검증 이력

아래 수치와 제약은 #3430·#3439 및 #3448의 장바구니·공개 반응·커서 구현을 검증했던 당시 환경의 기록으로 보존한다. 특히 웹 전이 참조 누락과 Chromium 다운로드 차단은 당시 검증 환경의 상태이며, 현재 #3456 실행 결과는 다음 절에서 별도로 판정한다.

| 항목 | #3448 구현 검증 당시 상태 |
| --- | --- |
| 외부 공개 기능 조사 | 공식 공개 페이지·렌더링과 Mac REA 6.9.0 MCP `inspect_web_page` 세 페이지 성공 확인. 로그인·구매·문의 제출은 미실행 |
| 고정 SHA 소스 대조 | 완료: 마켓·창작 호출 경로 읽기 |
| 서버 이름·가격·후기 정렬 | 코드와 DB 키셋·스타터 병합 회귀 검증 반영. #3430·#3439에서 main 병합 확인 |
| 화면 이름 정렬·3D 도구 링크 | #3430에서 main 병합 확인. 카드·정렬·장바구니 실제 브라우저 검증은 아래 별도 범위이며 실제 3D 편집기 인계 성공을 대신하지 않음 |
| 카드 가격·후기·반응 요약 | 카드·행에 상품 가격과 공개 후기·도움 반응 수 연결 완료. jsdom 표시·선택·페이지 이동 테스트 통과 |
| API 정렬·커서 회귀 | 집계·커서·목록 정렬·DB/스타터 병합의 4개 파일, **105개 통과** |
| API 정책 경계 | 공개 소셜·생명주기·검색 관련도·배급자 권한의 별도 4개 파일, **19개 통과** |
| 기존 탐색 화면 회귀 | 정렬 선택·카드·가격·목록 훅·브라우즈·내보내기·쿼리 7개 파일, **101개 통과** |
| 새 장바구니 회귀 | 계정별 저장 훅·담기 버튼·소재 행·페이지 4개 파일, **24개 통과**. 계정 전환·저장 실패·오류 재시도·오래된 응답·견적 검증 포함 |
| 기존 상세·내비 회귀 | 상세 본문 **25개**, 내비 헤더 **13개** 통과. 장바구니와 고객지원 진입 추가 후 기존 동작 확인 |
| 유료 구매 인증 API 회귀 | 원본 주문·권한 판정, 구형 응답 호환, 후기 payload, 소셜 서비스 4개 파일 **72개 통과**. 무료·모의·테스트 결제, 취소·부분/전체 환불, 다른 계정·상품, Accept/Vary 경계 포함 |
| 구매 인증 클라이언트·화면 | 소셜 클라이언트·공유 계약·조회 훅·후기 화면 4개 파일 **24개 통과**. 인증 필드 위조 거절, 구형 응답 허용, 수정 후 재조회와 배지 표시 포함 |
| 판매자 문의 회귀 | 판매자 대상 검증·버튼, 초안 파서·메시지 화면·상품 링크, 기존 요청 화면·템플릿·상품 상세의 8개 파일 **84개 통과**. 계정·수신자·상품·화면 전환 후 늦은 성공/실패와 오류 설명 응답을 무시하는 11개 회귀 포함 |
| 관련도 정렬 CI 회귀 | 기존 저장소 파일에서 추출 전 문자열을 찾던 검사를 실제 repository→catalog-repository→list-order 호출 관계로 갱신. 기존 점수·동률·커서·가짜 지표 금지 의미를 유지하며 **5개 통과** |
| 결제 계정 전환 회귀 | 기존 결제·견적 CSV 검사를 포함한 2개 파일 **23개 통과**. 계정 전환 시 동의·주문 초기화, 늦은 주문 성공/실패·승인·오류 응답, 무료 획득 중 계정 변경, SDK DOM 분리와 렌더 전 클릭 차단 포함 |
| API 부분 strict 타입 검사 | 실제 API tsconfig를 상속한 6개 진입 파일과 전이 참조 검사 통과. 소셜 controller와 구매 인증 helper 포함, 진단 0개·종료 코드 0. 전체 저장소 타입 검사와 구분 |
| 웹 부분 strict 타입 검사 | 원본 참조 605개를 고정 SHA와 대조하여 복구한 뒤 마켓 6개 진입의 전이 참조와 추가 문의·메시지·후기 4개 진입을 나눠 검사하여 모두 통과. stub·진단 억제·제품 설정 완화 없음 |
| 원격 검토·CI | #3430·#3439·#3448 병합 확인. #3448 marketplace-integrity에서 2,122개 통과·관련도 경계 검사 1개 실패를 확인했고 위 후속 수정으로 해당 5개 검사 로컬 통과. main 필수 CI 성공으로 판정하지 않음 |
| 하네스 정책·lockfile·소스 제한 | 하네스 check, lockfile importer 무결성, 네이밍, 파일 크기, diff 공백 검사 통과 |
| ESLint·Secretlint | 공식 설정으로 JS/TS 75개 파일 ESLint, 텍스트 77개 파일 Secretlint 통과. 규칙 완화·ignore 추가 없음. #3448 정본 harness의 lint 33파일·secrets 34파일도 통과 |
| 정본 harness | 완전한 Mac 별도 작업본 `2ce8ab6c7fdf9db44f193eff654feeb7f794e462`에서 `pnpm harness:verify --base=bc7855fdb89632013bc664fe564617f3f9d764a1` **exit 0**. 정책·문서 링크·architecture·source-size·eager graph·격리·웹 변경 21개 진입의 전이 2,769개 타입·정규 추가 tsc 3개 명령·변경 대응 Vitest 10개 파일 152개 통과. 정본 스크립트가 원격 CI 샤드 대상으로 분류한 대형 5개 검사와 후속 문의·구매 인증 변경의 정본 하네스는 별도 |
| 실제 CSS | 원본 CSS 14개, 폰트 CSS·사용 서체를 복구하고 Vite·정식 PostCSS를 거쳐 13개 스타일 진입의 HTTP 200·CSS 모듈 생성을 확인. 화면 렌더링 검증과 구분 |
| 실제 브라우저 | Mac의 별도 작업본 `2ce8ab6c7fdf9db44f193eff654feeb7f794e462`에서 정규 Playwright 1.65.2와 설치된 Chromium 1255를 사용해 **6/6 조건 통과**. 1440×900·375×812 × 밝은색·어두운색·고대비. 실제 원본 컴포넌트·CSS·Pretendard를 사용하고 12장 직접 시각 확인. 가로 넘침·콘솔·런타임·네트워크 오류 0, 주요 버튼 44px 이상, 정렬 선택 48px, 장바구니 제거 후 reload 유지. 응답은 명시된 GET fixture이며 전체 App·실제 결제 E2E는 아님 |
| 문의·구매 인증 브라우저 | `356d1a38503da6692f0aee0967f0ad3d74c2f828` 제품 코드에서 **14개 경로 통과**, 20장 직접 시각 확인. 정상 6조건과 판매자·계정·오래된 프로필 응답·안전한 상품 링크의 예외 8경로. 외부 요청·비GET API 호출·콘솔 오류·가로 넘침 0. 명시된 조회 fixture를 사용했으며 실제 개인 메시지를 전송하지 않음 |
| 실제 PostgreSQL 쿼리 | `356d1a38503da6692f0aee0967f0ad3d74c2f828`의 production SQL builder·Drizzle 연결을 임시 PostgreSQL 17.11에서 실행해 **18개 검사 통과**. 8정렬의 12개 행을 3개씩 4페이지로 조회해 순서·중복·누락 검증, 스타터 지표 4종, 무료 가격, Unicode/공백/NUL 키 해시 일치, 구매 증거 14종의 인증 판정과 후속 부분 환불·원본 주문 삭제·빈 작성자 처리 포함. DB 조회 대역은 사용하지 않았고 운영 DB·실제 결제는 사용하지 않음 |
| 후속 정본 harness | `bcb9e6e90b8c853cf368268d7624a9b29bbb6499`, 기준 main `571e302c6a3e6b7247e06c7e868be0b15a6f32d3`: exit 0. 변경 27진입·2,889개 전이 모듈 타입 진단 0, 정규 tsc 3개 명령·Vitest 10개 파일 110개 통과. 대형 10개 파일은 CI 배정이며 전체 CI 성공으로 확대하지 않음 |
| 결제 브라우저 경계 | `bcb9e6e`의 실제 결제 컴포넌트·세션 저장소에서 PC·모바일 × 계정 변경·늦은 견적·주문·SDK 응답 **8/8 시나리오 통과**. API/Toss SDK는 명시적 fixture이며 실제 결제 없음 |
| 수치 글자 대비·폰트 | 장바구니·후기·문의의 3테마×2화면 18조건과 결제 CTA 활성/비활성 4조건, 활성 텍스트 표본 **1,180개 모두 4.5:1 이상**, 최저 **5.4321:1**. 폰트 로딩 확인, hidden·disabled 별도 기록, 활성 전환된 결제 CTA 포함. 화면별 전수 자동 접근성 감사와는 구분 |
| 사이트맵 CI 수정 | `41e5536fb60063fac031d3e6cfbc9d836c1d4831`: `/market/cart`·`/community/share` 누락을 실제 디렉터리 데이터에 보강하고 `/community/participate` 중복 제거. 기존 검사 **17개 통과**, ESLint·diff 공백 통과. 원격 non-studio 검사도 이 단계를 통과했으며 전체 빌드 뒤 QA 압축본 용량에서 별도 실패 |
| 사진 후기 프런트 경계 | `c24a32d8d0265409f4a4d3a209711c5f239a011d`: 사진 8파일 **52개**와 기존 소셜 훅 8개를 합쳐 **9파일 60개 통과**, 명시 웹19진입·444모듈 strict 진단0, 해당19파일 ESLint 통과. 업로드 재시도·기능 중단·계정 변경 pending 경계 포함. 반복된 이전48개와 중복 합산하지 않음 |
| 사진 후기 API·DB | 저장·정리 보강 `6a8cdb300cdd4c3cabb26d28d4125f0b1ae089fd`: backend 중복 제외 **186개 Vitest**와 실제 임시 PostgreSQL **19개 검사 통과**. 정본 API tsc 3명령·ESLint41파일·Secretlint44파일 통과. HTTP는 실제 Nest/세션/CSRF/parser와 service 대역, PG는 실제 repository/SQL이며 실제 R2 통합 E2E와 구분 |
| 사진 후기 브라우저 | 동결 frontend19파일의 실제 컴포넌트·CSS·API wrapper로 **18/18 조건 통과**, 22장 중 대표10장 직접 검토. PC·모바일×3테마, 응답 유실·재시도·취소·계정 교체·기능 중단 포함. 가로 넘침·콘솔·외부/미등록 요청0, 주요 동작44px 이상. API는 명시 fixture이고 색 대비 수치 전수 검사는 아님 |
| 운영자 후기 UI 회귀 | 정본 **4파일33개 통과**: control10·공개 정렬/서버 권한7·client4·photo cursor12. 공개 별점 유지, private GET 지연, 충돌/응답 유실 재조회, 재조회 실패 후 재시도·닫았다 다시 열기, 계정·세션 세대 분리와 정렬 모드 커서 혼용 거절 포함 |
| 운영자 후기 브라우저 | 동결 manifest14파일과 원본 SHA 일치 확인 후 **4/4 조건 통과**. PC 추천→공개 정렬·권한 변경, 모바일 하단→포토 순서, 409 명시 재조회, 저장 응답 유실·이전 계정 private GET 무시. 실제 컴포넌트/API wrapper+GET/PATCH fixture이며 운영 수정 없음. 가로 넘침·콘솔·외부/미등록 요청0, 동작44px 이상 |
| 저장 결과 재동기화 브라우저 | 독립 검토에서 private 재조회 뒤 공개 목록이 남는 결함을 수정하고 **2/2 추가 경로 통과**. PC 응답 유실 뒤 추천 배지·최상단 배치 갱신, 모바일409 뒤 포토 누적 목록/커서를 비우고 첫 페이지부터3후기 순회. 초기 폼 조회에는 공개 재조회가 없고, 오류 복구 때도 PATCH는 각각 최초1회뿐. 원본30파일 SHA 불변, 실제 API fixture 사용 |
| 새 사진·운영자 화면 대비 | 사진 준비·업로드 재시도·정리 재시도·기능 중단 안내·운영자 편집·충돌 안내의 **6표면×3테마×2폭=36조건**. 활성 글자 **246개 모두 4.5:1 이상**, 최저 **6.3847:1**. 비활성 12개 별도 기록. 실제 선택 문구·폰트·alpha 합성·배경 픽셀 확인, 미판정·폰트 미로딩·가로 넘침·콘솔/네트워크 오류0. 시작/끝 원본30파일 SHA 동일 |
| 운영자 후기 API·계약 | 정본 **4파일33개 통과**, repository identity UPDATE 제거 후 정본 API tsc 3명령 진단0. 최종 TS/MTS12파일 ESLint 경고0, 텍스트13파일 Secretlint 통과. HTTP는 실제 인증 경계와 repository 대역이며 실제 저장은 아래 PG 검증과 구분 |
| 실제 PostgreSQL 배치 변경 | [변경 검증기](../../apps/api/tools/verify-marketplace-review-curation-db.mts)에서 **16개 통과**. 동시 최초 변경·오래된 revision·감사 INSERT 오류 원자 롤백·역할 철회 잠금·계정 삭제 뒤 actor 보존·최소 컬럼 ACL·감사 불변 trigger·공개 비밀필드 제외·재실행 안전성 확인. 임시 클러스터 정상 종료 |
| 실제 PostgreSQL 사진 정렬 | [정렬 검증기](../../scripts/verify-marketplace-review-curation-postgres.mjs)에서 **11개 통과**. legacy `ORDER BY 1`의 열 순번 해석으로 발생한 페이지 누락을 수정한 query blob `4882cf6ee0e2bb406261c1e8958ee362078af688` 사용. 0162 적용 전 v1·세 배치 등급·18행을 limit1/2/4/7로 전체 순회·NULL/Unicode/동률·비공개/타상품 제외·기본 배치 복귀·삭제된 anchor·커서 모드 혼용·ACL 드리프트 검출/복구 포함. 임시 클러스터 정상 종료 |
| QA 미리보기 용량 보강 | #3455 후속 `634566e612900b3500510bb723a5974c1e9c418e`에서 namespace와 키·값이 완전히 같은 앱 번역 평면 합본만 QA 사본에서 제외. 실제75합본·20,358,325 bytes 중복 확인, Python12검사·Secretlint·diff 통과. 전체 dist·공개 namespace·250 MB 제한 보존. 이전 사본의 계산값237,452,176 bytes와 별개로, 원격 run `48437419078` job `148779787708`의 production bundle·bounded preview 포장·artifact 업로드 단계가 실제 통과했다. 새 사본의 정확한 byte 값은 아직 로그에서 회수하지 않았다 |
| 전체 타입·빌드·번들 | 통합본의 정책·lint·문서·architecture·source-size·eager graph 통과. 8GB 사전 검사 SIGABRT 후 자동 조정·명시16GiB 단일 worker로 전체35,780파일 검사를 이어갔고, 동일 입력의 완료2,668파일을 재사용했다. 마지막 확인은9,055파일·진단4개이며 이후 Mac 연결이 응답하지 않아 나머지 결과를 읽지 못했다. 원인 확인한1개는 기존main의 카메라 테스트 콜백 반환 타입이며 아래 수정으로 보강한다. 나머지3개 및 전체 타입·통합 build/bundle·main 필수CI 성공은 미확인이다 |
| 기존 main의 카메라 테스트 타입 | `StudioBg3dAdvancedWorkbenchHub.test.tsx`의 `Array.push` 반환을 블록 콜백으로 바꿔 선언된 `boolean\|void`와 일치시킴. 기존main·동결본 blob `4a40ca2`가 같음을 확인했고 배열 기록·assertions·571줄은 유지했다. 수정 blob `7b0e1ab`, ESLint·Secretlint·harness check·diff 통과. 수정 후 해당 런타임 테스트와 전체 타입의 통과는 아직 확인하지 않았으며 원격 통합CI에서 재검증한다 |
| main 병합·운영 반영 | 세 기능 PR의 main 병합 확인. 문의·구매 인증 후속 변경과 운영 배포 완료·배포 SHA 일치는 별도 확인 필요 |
| 배포와 롤백 | 대상 main SHA, 필수 `core`·`verify` 성공, 직전 정상 버전과 배포 후 스모크가 확보된 뒤 기존 배포 절차 적용 |

#3448까지의 기능 검증은 서로 다른 **21개 파일·287개 테스트**였다. API 124개, 기존 탐색 화면 101개, 새 장바구니 24개, 상세·내비 38개로 구성된다. 하네스 자체 11개는 이 합계에 포함하지 않는다. 기존 테스트 파일을 임시 범위 설정에서 실행했으며 프로젝트 alias와 API decorator 변환을 연결하고 native config loader·단일 worker를 사용했다. 이 설정은 정본 Vitest 설정 전체를 상속한 설정이 아니다. jsdom 검사에서는 CSS를 생략하며 실제 CSS·브라우저 검사와 구분한다. 위 후속 검사와 같은 파일을 반복 실행한 횟수는 합산하지 않는다.

API 대상은 [집계 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-catalog-metrics.test.ts), [목록 정렬 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-list-order.test.ts), [커서 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace-cursor.test.ts), [DB·스타터 병합 테스트](../../apps/api/src/modules/creator-marketplace/creator-marketplace.service.list-starters.test.ts)와 공개 소셜·생명주기·관련도·배급자 권한 경계다. SQL 구성과 저장소 대역을 사용하는 검증을 실제 PostgreSQL·운영 결제 성공으로 확대하지 않는다.

장바구니 대상은 `use-market-cart.test.ts`, `MarketCartButton.test.tsx`, `MarketCartResource.test.tsx`, `MarketCartPage.test.tsx`다. 가격·최신 공개 head 검증 실패와 계정 전환 뒤 오래된 응답을 막는 경우를 포함한다. 운영 결제·실제 장면 저장은 실행하지 않았다.

API 부분 타입 검사는 실제 `apps/api/tsconfig.json`의 규칙을 상속하고 커서·목록·정렬·집계·서비스·소셜 controller 6개 진입 파일과 전이 참조를 검사했다. `asset-catalog-api-purchase-types-complete.log`에서 진단 0개·종료 코드 0을 확인했다. 웹은 실제 루트 tsconfig를 상속한 두 범위 설정의 `asset-catalog-web-typecheck-complete-closure.log`, `market-message-purchase-web-types-final.log`에서 같은 결과를 확인했다. 복원 원본은 구현 커밋과 Git blob SHA가 같은 파일만 사용했다.

독립 읽기 검토에서 계정 분리·공개 집계·DB/스타터 키셋·가격 커서 경계의 추가 차단 문제는 발견하지 못했다. 이 검토도 전체 타입 검사·실제 DB·운영 검증을 대체하지 않는다.

후속 정본 하네스가 기준 main부터 존재하는 발표 덱 테스트의 creator 도메인 내부 직접 참조 두 건에서 멈춰, 해당 테스트를 데이터 소유 도메인인 `creator/ai/studio-benchmark-deck-projection.test.tsx`로 옮겼다. 원래 7개 테스트와 실제 스코어카드·런타임 비교를 유지하고 상대 import 두 곳만 바꾸며 검사 규칙을 완화하지 않았다. 이후 `bcb9e6e90b8c853cf368268d7624a9b29bbb6499`에서 기준 main `571e302c6a3e6b7247e06c7e868be0b15a6f32d3`에 대한 정본 하네스가 종료 코드 0으로 완료됐다. 변경 27개 진입의 2,889개 전이 모듈, 추가 정규 tsc 3개 명령에서 진단 0이며 Vitest 10개 파일 110개가 통과했다. 정본 스크립트가 CI에 위임한 대형 10개 파일은 이 수치에 포함하지 않는다. 사진 후기 후속 변경의 통합 하네스는 별도다.

### 7.2 #3456 기존 21개 실제 브라우저 검사 검증 이력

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

이전 `4c84b6a06fc9e278d8dd6be6ec48c75717e103df`의 18통과·3실패 실행은 `run-uZr4Xv`에 보존하며 성공 개수에 포함하지 않는다. #3456의 `8ad05d1e366010ba4b8cdb1842189b5222a44b34` 대상 [CI 48432661352](https://github.com/blue45f/toonstudio/actions/runs/48432661352)는 Chromium 159에서 21개 검사·18개 화면 증거를 통과했다. 아래 후속 35개 검사는 별도 실행으로 확인한다. 운영 배포는 수행하지 않았다. 결과 묶음에는 최종 원본 보고서·PNG/facts·diagnostics·검증 로그와 이전 실패 진단을 함께 보존한다. `report.status`가 `passed`가 아니거나 필수 결과가 빠지면 실패 근거를 보존하고 수정 후 새 실행으로 재검증하며, 이전 artifact를 재사용해 완료 처리하지 않는다.

### 7.3 장바구니 후속 회귀의 이전 검증 이력

- 상태: `implemented`. 기존 #3456에 통합한 `f83e707ba5660b70d459913564527b816b0ce53c`는 main `a156e2d941c4fcbf10159baf5a5bb6d2d88494b8`로 병합됐다. 후속 수정은 main `e2c1d87e7a36045bc9b044cc34f152f308c47d5e`를 기준으로 추가했다. 구현 상태와 검증 성공을 구분하며, 실제 Chromium 실행의 완료 여부는 각 실행 SHA와 Actions 보고서로 판정한다.
- #3455에서 이미 반영한 checkout 계정 소유권·늦은 주문/승인 응답 보호와 관련도 정렬 repository 구조 검사는 유지한다. 같은 제품 수정을 중복하지 않는다.
- [경계 검사](../../e2e/market-cart-boundaries.spec.ts)는 실제 장바구니→견적 이동, 가격·무료·보유 권한 변경, 같은 상품에서 계정 전환, 늦은 이전 견적, 견적 503 복구, 저장소 읽기 거절 복원과 잘못된 저장 항목을 확인한다.
- [상태 접근성 검사](../../e2e/market-cart.states.spec.ts)는 1440×900·375×812의 light/dark/contrast에서 오류·키보드 재시도·결제 중지·빈 상태를 확인한다. 새 완주 기준은 기능 23개와 프로필 검사 12개, PNG/facts 36쌍이다.
- checkout의 새 견적 대기 중 즉시 초기화와 지연 quote 취소를 포함한 단위 검사는 통합 소스에서 23개가 통과했다. 브라우저 보고서·대비 증명 Node 검사는 95개가 통과했다. 실제 화면 검증과 합산하지 않는다.
- `bootstrap-empty-production-database.test.mjs`의 정확한 pending 목록에 정본 manifest에 있는 0161·0162를 반영했다. 원본 SQL·schema를 복원한 작업본에서 bootstrap/runner 2파일 122개가 통과했다. DB 연결·마이그레이션 실행은 하지 않았다.
- 모든 브라우저 거래·외부 요청 차단은 유지한다. 실제 결제·운영 배포는 이 검증의 범위에 포함하지 않는다.

#### 실제 Chromium 실행에서 확인한 후속 수정

아래 `a156e2d9` 실행의 실패와 수정 기록은 당시 증거다. 이번 문서 기반 `2165270a`의 현재 CI 결과나 신규 3D·AI 브라우저 성공 여부로 대체해 읽지 않는다.

[main CI 48460022567](https://github.com/blue45f/toonstudio/actions/runs/48460022567)는 clean `a156e2d9`와 Chromium 159.0.8154.6에서 기능·경계 23개 및 기존 화면 6개를 통과했다. 새 상태 화면 6개는 색 대비 미판정으로 실패해 최종 결과는 **29 통과·6 실패**, 필수 PNG/facts는 **32/36쌍**이다. 같은 실행의 Node 95개·관련 Vitest 182개(13파일)는 통과했다. 전체 브라우저 성공으로 집계하지 않는다.

- 빈 상태의 잘린 atlas 이미지가 axe 텍스트 배경 계산에 들어가는 문제는 공통 `ActionableEmptyState`의 텍스트 영역에 `relative bg-panel`을 명시해 보강한다. 원래 패널색과 배치는 유지하며 이미지·제목을 검사에서 제외하지 않는다.
- 모바일 문단의 불투명 본문 뒤에는 SVG뿐 아니라 span 장식도 있다. 독립 대비 증명은 원본 DOM의 장식 root와 `aria-hidden` ambient 부모, 완전한 부모·자식 연결과 비대화형 조건을 확인한다. 불투명 배경·동일한 전경 스택·실제 hit test·4.5:1 기준은 유지하며, 기존 facts에 새 소유권 증거를 소급해 넣지 않는다.
- 모바일 원점에서는 고정 하단 내비가 빈 상태 제목을 가릴 수 있다. 전체 범위의 원점 캡처·axe는 유지하고, 실제 스크롤 뒤 제목·설명·CTA의 화면 경계와 hit test를 추가 증거로 확인한다. `cart-empty-readable` PNG/facts 6쌍은 기본 36쌍을 대체하지 않는다. 후속 완료 판정은 **35개 첫 실행 성공과 42쌍 증거**를 모두 요구하며, 기존 36쌍만 있는 보고서는 실패한다.
- 같은 main의 Marketplace integrity에서 제품 투어의 오래된 재생 위치 기대값 4개가 실패했다. `ProductTourPlayer.test.tsx`는 챕터 ID와 정본 `start × fps`를 사용하며 지연 이벤트·키보드·재생 순서 검사를 유지한다. 이미 실행되는 marketing 검사 범위와 맞게 workflow의 PR·push 경로에도 해당 도메인을 명시한다.

로컬 전체 의존 설치는 SIGKILL, 로컬 Vite 실행도 `Killed`로 종료돼 정상 하네스나 화면 성공으로 보고하지 않는다. 원격 CI의 잠금파일 설치와 실제 브라우저 실행을 별도 증거로 사용한다. 후속 완료 판정에서도 각 테스트의 성공, 모든 필수 PNG/facts, 비예상 오류 없음과 실제 실행 SHA의 일치를 확인한다.

### 7.4 primitive 카탈로그와 공개 후보 AI 추천의 통합 검증

이번 두 구현의 작성 기준은 `0fe3b4e153fcc1b85b998ffb9c5bf82048e98c7b`다. 3D 최종 payload는 제품 16개·테스트 9개, 총 **25개 파일**이며 AI 최종 payload는 제품 12개·테스트 6개, 총 **18개 파일**이다. AI의 공통 package export 추가와 이 문서·필수 테스트 목록은 별도 통합 변경이다. 최종 통합에서는 `801ae3ff`의 공용 계약과 필수 검사 추가분을 보존한다. 서로 다른 실행 환경의 통과 수를 하나의 정본 실행 합계로 합산하지 않는다.

| 검증 대상 | 실행 환경과 결과 | 한계 |
| --- | --- | --- |
| 3D 관련 9개 suite | Mac의 `5f45d082f7fef8175a846aa210520dacf68ecfbb` 기반 격리 통합본에서 **153/153 통과**, 6.38초 | 아래 통합 회귀와 구분한다. 실제 브라우저·운영 증거 아님 |
| AI 관련 6개 suite | Cloud 격리 source overlay에서 **85/85 통과**. Mac의 `2165270a` 기반 통합본에서도 **85/85 통과**, 13.78초; 관련 테스트 ESLint 통과 | 테스트의 제공자 경계는 외부 추론을 호출하지 않음. 실제 모델 추천 품질 미검증 |
| 통합 API 정본 타입 검사 | Mac `2165270a` 기반에서 `apps/api/tsconfig.json`·`apps/api/tools/tsconfig.work-session-browser.json`·`apps/api/tools/tsconfig.postgres-tools.json` 전부 통과, 58.48초 | 전체 저장소 빌드·실행·브라우저 검증과 별도 |
| AI 후속 lint delta | 계약의 정규식에서 불필요한 escape를 제거한 최소 수정. lint와 Cloud 계약 **24개** 재검증 통과 | 24개를 기존 85개에 추가 합산하지 않음 |

초기 통합 검사에서는 마켓·관련 영역 277파일 5,551개 중 62개가 실패했다. 신규 추천 화면의 번역 범위 누락으로 기존 탐색 페이지가 열리지 않는 문제를 고치고, 추천 단위 검사도 실제 번역 훅을 통과하도록 바꿨다. 표시 개수 안내는 해당 상태 문단으로 범위를 한정했다. 신규 항목이 추가돼도 DB 시각 경계를 검증할 수 있도록 카탈로그 최댓값·최솟값에서 각각 1초씩 떨어진 fixture를 사용했다. `801ae3ff` 기반에서 실패했던 파일 6개와 추천 화면을 다시 실행한 결과는 **7개 파일 98개 통과**다. 전체 테스트를 재실행한 결과와는 구분한다.

3D 153개는 scene 37, 수신 reference 32, 계약 20, catalog-open 9, handoff 29, 획득 안내 4, 설치 진행 2, preview 17, taxonomy 3으로 구성된다. [계약 검사](../../packages/contracts/src/creator-marketplace-procedural-recipes.test.ts)는 17개 상품의 고유 ID·무료 조건·manifest 스키마 왕복과 canonical hash/byte를 확인했다. 기존 143개 공개 기록을 원본과 비교한 별도 검사도 값·해시 불변을 확인했다. 17개 manifest는 1,033~1,104 bytes다.

[실제 geometry 검사](../../apps/web/src/domains/creator/bg3d/studio-marketplace-procedural-scene.test.ts)는 기존 primitive builder가 만드는 geometry의 삼각형 수와 예산 계산을 대조하고, 변환된 실제 꼭짓점이 카메라에 들어오는지와 scene normalizer의 직렬화 왕복을 확인한다. 단일 상품은 14~16 nodes·192~2,592 triangles, 복합 장면은 32 nodes·2,292 triangles·64 draw calls/materials다. 잘못된 ID·종류·sourceRef/provenance·hash/크기, `NaN`/소수 예산, 취소·계정 전환, 기존 문서 불변과 한 번만 준비하는 경계도 검증한다. 순수 scene 왕복을 실제 App의 저장·재열기 완료로 집계하지 않는다.

AI 85개는 계약 24, facade 3, service 25, 실제 Nest loopback HTTP 15, 화면 11, client 7이다. 공개 목록 mock도 실제 query/page 스키마를 검증하므로 후보 20개 상한과 기존 목록 계약이 일치한다. [HTTP 검사](../../apps/api/src/modules/creator-marketplace/creator-marketplace-ai-recommendation-http.test.ts)는 기존 세션 서명·CSRF·DTO·no-store·연결 종료를, [화면 검사](../../apps/web/src/domains/market/components/MarketAiRecommendations.test.tsx)는 명시적 클릭·동의 갱신·계정/필터 변경·취소·늦은 응답을 확인한다. 실제 제공자 선택 검사는 고정 테스트 설정만 사용했으며 외부 추론은 0회다.

[필수 Vitest 목록](../../scripts/ci-required-vitest-targets.txt)은 `2165270a`의 기존 항목과 801ae3ff까지의 추가 27줄을 유지하고, 위 3D 9개·AI 6개 중 빠진 **15개 경로**를 등록한다. 등록은 CI 실행 성공의 증거가 아니다. 최신 통합본의 정본 전체 하네스·빌드·원격 필수 CI, 실제 17종 렌더·복합 장면 완주, 실제 AI 추론과 사진 R2 운영 활성화는 각 증거를 확보한 뒤 별도로 갱신한다. main 병합·운영 배포 완료를 선언하지 않는다.

운영 절차와 상시 승인 범위는 [AGENTS.md](../../AGENTS.md), [배포 빠른 시작](../operations/ai-deployment-quickstart.md)을 따른다. 이번 문서와 기능 대응표는 필수 CI나 운영 검증을 대신하지 않는다.
