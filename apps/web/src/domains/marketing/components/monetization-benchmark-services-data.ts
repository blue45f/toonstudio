/**
 * 창작자 수익화·수수료·IP 딜룸·팬덤 생태계 8종(외부 7종 + ToonStudio 자체 포지션) 프로필 데이터.
 *
 * - 공식 공개 수수료·정책 문서 확인 기준의 상대 평가(0~5)이며, 미검증 수익 보장이나 가공 정산 수치를 쓰지 않는다.
 * - 기존 거대 독자 트래픽·결제 신뢰도(Postype, Patreon, Webtoon Canvas, ACON3D, BOOTH)의 현실적 우위를 정직하게 적는다.
 */

import type { DomainServiceProfile } from "./domain-peer-benchmark-types";

export const MONETIZATION_BENCHMARK_SERVICES: readonly DomainServiceProfile[] = [
  {
    id: "postype",
    name: "Postype (포스타입)",
    nameEn: "Postype",
    shortName: "Postype",
    categoryId: "korean-fandom",
    roleBadge: { ko: "한국 웹툰·소설 유료발행·멤버십 대표", en: "Korean Creator Publishing & Tiers" },
    summary: {
      ko: "한국 만화·웹소설 독립 작가가 회차 유료 발행, 후원, 정기 멤버십, 굿즈·스토어 판매로 팬덤 수익을 만드는 대표 플랫폼입니다.",
      en: "Leading Korean indie creator publishing platform for paid episodes, tips, recurring memberships and fan stores.",
    },
    strengths: {
      ko: "국내 독자 결제 친숙도(간편결제·포인트), 회차별 유료 판매와 멤버십 운영, 팬덤 커뮤니티 형성력이 탄탄합니다.",
      en: "Familiar Korean checkout rails, strong indie reader base and mature paid-post plus membership tools.",
    },
    limits: {
      ko: "자체 웹툰 드로잉·3D·식자 제작 스튜디오나 B2B 출판사 판권 실사용 Rights-Verified IP 딜룸(VDR)은 별도 영역입니다.",
      en: "No integrated drawing/3D production suite and no Rights-Verified B2B IP licensing dealroom VDR.",
    },
    bestPairing: {
      ko: "국내 독립 연재·외전 유료 판매·팬클럽 멤버십 운영의 검증된 국내 채널",
      en: "Proven domestic channel for indie paid chapters and Korean fan memberships",
    },
    pricing: { ko: "기본 이용 무료 · 판매/멤버십 플랫폼 수수료 부과(공식 안내 기준)", en: "Free to publish · published platform & payment fees" },
    platform: { ko: "웹 · iOS · Android", en: "Web · iOS · Android" },
    officialUrl: "https://www.postype.com",
    scores: {
      "fee-transparency": 4, "membership-early-access": 5, "asset-digital-commerce": 3, "ip-dealroom-rights": 1,
      "fandom-retention": 5, "discovery-traffic": 5, "studio-workflow-link": 1, "global-payout-fx": 2,
    },
  },
  {
    id: "patreon",
    name: "Patreon",
    shortName: "Patreon",
    categoryId: "global-membership",
    roleBadge: { ko: "글로벌 정기 후원 멤버십 표준", en: "Global Membership Standard" },
    summary: {
      ko: "전 세계 웹코믹·일러스트 작가가 티어별 선공개, 작업 과정 공유, 디지털 숍과 팬 채팅으로 반복 수익을 구축하는 글로벌 플랫폼입니다.",
      en: "Global membership leader powering early-access comic tiers, WIP galleries, digital shops and patron chat.",
    },
    strengths: {
      ko: "글로벌 결제 통화 지원, 장기 정기 구독 유지 구조, Discord 연동과 디지털 상품 동시 판매 생태계가 성숙합니다.",
      en: "Strong multi-currency recurring billing, Discord role perks and established global patron trust.",
    },
    limits: {
      ko: "플랫폼 수수료·결제 수수료·iOS 인앱 수수료 구조가 복합적이며 자체 유입 트래픽보다 외부 팬 유입 의존도가 높습니다.",
      en: "Layered platform, payment and mobile app-store fees; creators must drive most audience discovery externally.",
    },
    bestPairing: {
      ko: "해외 영어권 팬덤 대상 웹툰 선공개(Early Access) 및 브러시·PSD 월간 리워드",
      en: "Global English-speaking patron tiers for early episodes and monthly PSD perks",
    },
    pricing: { ko: "수익 구간별 플랫폼 수수료 + 결제 수수료(공식 요금표 기준)", en: "Tiered platform fee + payment processing (published)" },
    platform: { ko: "웹 · iOS · Android", en: "Web · iOS · Android" },
    officialUrl: "https://www.patreon.com",
    scores: {
      "fee-transparency": 3, "membership-early-access": 5, "asset-digital-commerce": 4, "ip-dealroom-rights": 1,
      "fandom-retention": 4, "discovery-traffic": 3, "studio-workflow-link": 1, "global-payout-fx": 5,
    },
  },
  {
    id: "pixiv-fanbox",
    name: "Pixiv FANBOX",
    shortName: "FANBOX",
    categoryId: "global-membership",
    roleBadge: { ko: "일본·글로벌 서브컬처 팬덤 후원", en: "Pixiv Subculture Patronage" },
    summary: {
      ko: "Pixiv 본진의 일러스트·만화 독자층과 직결돼 고해상도 차분, 연재 선공개, 창작 노트로 정기 후원을 받는 플랫폼입니다.",
      en: "Creator subscription hub tied directly to Pixiv's massive anime, manga and illustration readership.",
    },
    strengths: {
      ko: "Pixiv 프로필에서 후원 페이지로 자연스럽게 이어지는 독자 전환 동선과 일본·아시아 서브컬처 팬덤 밀도가 높습니다.",
      en: "Seamless discovery funnel from Pixiv artwork feeds into recurring Japanese and global patron tiers.",
    },
    limits: {
      ko: "세로 웹툰 전용 연속 뷰어, 브러시/3D 소재 호환성 검증, B2B IP 판권 딜룸 기능은 제공하지 않습니다.",
      en: "Not tailored to vertical webtoon episode management, studio asset Fit QA or IP licensing VDRs.",
    },
    bestPairing: {
      ko: "일본·글로벌 서브컬처 팬 대상 일러스트·만화 정기 후원 운영",
      en: "Recurring fan patronage for creators with an active Pixiv audience",
    },
    pricing: { ko: "공개 플랫폼 수수료율 적용(공식 약관 기준)", en: "Published flat platform fee schedule" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://www.fanbox.cc",
    scores: {
      "fee-transparency": 4, "membership-early-access": 4, "asset-digital-commerce": 2, "ip-dealroom-rights": 1,
      "fandom-retention": 4, "discovery-traffic": 5, "studio-workflow-link": 1, "global-payout-fx": 4,
    },
  },
  {
    id: "gumroad",
    name: "Gumroad",
    shortName: "Gumroad",
    categoryId: "asset-commerce",
    roleBadge: { ko: "디지털 브러시·PDF·강의 직판 표준", en: "Direct Digital Downloads & Packs" },
    summary: {
      ko: "브러시 팩, 3D 소품, PDF 화보집, 제작 강좌를 별도 쇼핑몰 구축 없이 전 세계 구매자에게 즉시 판매·세금 처리하는 커머스입니다.",
      en: "Direct-to-buyer digital storefront handling global checkout, VAT/tax remittance and instant download delivery.",
    },
    strengths: {
      ko: "글로벌 부가세(VAT) 자동 대행, 라이선스 키·할인 코드·이메일 업데이트 기능이 깔끔해 디지털 팩 직판에 편리합니다.",
      en: "Merchant-of-record global tax handling, license keys, bundles and quick storefront setup.",
    },
    limits: {
      ko: "직접 판매 수수료(공식 10% 기준, Discover 추가 수수료)가 낮지 않고 웹툰 연재 뷰어나 소재 호환성 사전 검증은 없습니다.",
      en: "Higher published transaction fees (10% base plus Discover fees) with no webtoon reader or studio compatibility checks.",
    },
    bestPairing: {
      ko: "해외 구매자 대상 브러시 팩·튜토리얼·PDF 단행본 직판 스토어",
      en: "Selling brush packs, tutorials and digital artbooks to international buyers",
    },
    pricing: { ko: "직판 10% + 결제/Discover 수수료(공식 정책 기준)", en: "10% flat + payment/Discover fees (published)" },
    platform: { ko: "웹 · 모바일 앱", en: "Web · Mobile apps" },
    officialUrl: "https://gumroad.com",
    scores: {
      "fee-transparency": 4, "membership-early-access": 3, "asset-digital-commerce": 5, "ip-dealroom-rights": 1,
      "fandom-retention": 3, "discovery-traffic": 3, "studio-workflow-link": 1, "global-payout-fx": 5,
    },
  },
  {
    id: "acon3d-seller",
    name: "ACON3D (판매자 생태계)",
    nameEn: "ACON3D (Seller Ecosystem)",
    shortName: "ACON3D",
    categoryId: "asset-commerce",
    roleBadge: { ko: "웹툰 3D 배경·소재 판매 특화 마켓", en: "Webtoon 3D Asset Commerce Leader" },
    summary: {
      ko: "한국 및 글로벌 웹툰 작가를 대상으로 `.skp`·3D 배경·브러시·소품을 판매하는 대표적인 웹툰 소재 전문 마켓플레이스입니다.",
      en: "Specialized webtoon asset marketplace connecting 3D background and brush creators with serial webtoon studios.",
    },
    strengths: {
      ko: "웹툰 작가·스튜디오 구매 수요가 집중돼 있고 기업·다인 라이선스 구간과 큐레이션 노출 파워가 매우 높습니다.",
      en: "Concentrated webtoon studio buyer demand, team license tiers and strong editorial merchandising.",
    },
    limits: {
      ko: "입점 심사·플랫폼 판매 수수료 구조가 적용되며 독자 연재 수익화나 작품 IP 판권 딜룸과는 별개 생태계입니다.",
      en: "Curated onboarding and marketplace commission apply; focused strictly on assets rather than reader subscriptions or IP deals.",
    },
    bestPairing: {
      ko: "전문 3D 배경·소품 모델러의 웹툰 스튜디오 대상 주력 상업 판매 채널",
      en: "Primary commercial storefront for specialist 3D webtoon background artists",
    },
    pricing: { ko: "판매 수익 분배(입점 계약 기준)", en: "Marketplace revenue share (seller agreement)" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://www.acon3d.com",
    scores: {
      "fee-transparency": 3, "membership-early-access": 0, "asset-digital-commerce": 5, "ip-dealroom-rights": 2,
      "fandom-retention": 1, "discovery-traffic": 5, "studio-workflow-link": 2, "global-payout-fx": 4,
    },
  },
  {
    id: "booth-pm",
    name: "BOOTH",
    shortName: "BOOTH",
    categoryId: "asset-commerce",
    roleBadge: { ko: "인디 3D·VRM·브러시 저수수료 스토어", en: "Low-Fee Indie 3D & VRM Store" },
    summary: {
      ko: "Pixiv 계정을 바탕으로 VRM 아바타·의상·브러시·동인지·실물 굿즈를 낮은 수수료율로 판매하는 글로벌 인디 마켓입니다.",
      en: "Pixiv-linked indie marketplace widely used for VRM avatars, 3D outfits, brushes and digital/physical creator goods.",
    },
    strengths: {
      ko: "비교적 낮은 공개 수수료율(5.6% + 정액 기준)과 VRM·3D 의상·일러스트 소재 커뮤니티 구매력이 강합니다.",
      en: "Competitive published fee rate (5.6% + fixed fee) and massive VRM/3D avatar buyer ecosystem.",
    },
    limits: {
      ko: "일본어 중심 검색·엔화 정산 구조라 한국 웹툰 스튜디오용 라이선스 BOM 자동 검증이나 세로 연재 수익화는 별도입니다.",
      en: "Japanese-first discovery and JPY payouts; lacks automated webtoon Rights BOM validation or episode paywalls.",
    },
    bestPairing: {
      ko: "VRM 캐릭터·헤어·의상 및 인디 브러시 창작자의 글로벌 판매 스토어",
      en: "Global indie sales channel for VRM outfits, avatars and creator brushes",
    },
    pricing: { ko: "공개 거래 수수료(5.6% + 22엔 기준, 공식 안내)", en: "Published 5.6% + ¥22 service fee" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://booth.pm",
    scores: {
      "fee-transparency": 5, "membership-early-access": 1, "asset-digital-commerce": 5, "ip-dealroom-rights": 1,
      "fandom-retention": 3, "discovery-traffic": 5, "studio-workflow-link": 1, "global-payout-fx": 3,
    },
  },
  {
    id: "webtoon-canvas",
    name: "Webtoon Canvas",
    shortName: "Webtoon Canvas",
    categoryId: "serial-platform",
    roleBadge: { ko: "글로벌 연재 노출·광고·슈퍼라이크", en: "Global Serial Traffic & Ad Share" },
    summary: {
      ko: "전 세계 수천만 독자 트래픽 위에서 아마추어·인디 작가가 무료 연재하며 광고 수익 분배, Super Like, 오리지널 승격 기회를 얻는 플랫폼입니다.",
      en: "Global self-publishing webtoon portal offering massive reader traffic, ad revenue sharing, Super Likes and Originals scouting.",
    },
    strengths: {
      ko: "신규 독자 발견 트래픽 규모와 글로벌 웹툰 오리지널 계약·영상화 스카우트 파이프라인이 업계 최대 수준입니다.",
      en: "Unmatched global webtoon reader discovery funnel and direct scouting path toward Originals deals.",
    },
    limits: {
      ko: "광고 수익 정산에는 조회·구독 자격 요건이 필요하며 소재 직판이나 작가 주도 B2B 판권 VDR 기능은 지원하지 않습니다.",
      en: "Ad-share eligibility requires traffic thresholds, and creators cannot sell assets or run private B2B IP VDRs.",
    },
    bestPairing: {
      ko: "글로벌 신작 팬덤 유입 허브로 쓰고, Patreon·Postype·ToonStudio로 심화 팬덤 수익화 연결",
      en: "Top-of-funnel global audience growth paired with direct membership and creator storefronts",
    },
    pricing: { ko: "연재 무료 · 조건 충족 시 광고/후원 수익 분배", en: "Free to publish · eligibility-based ad & tip share" },
    platform: { ko: "웹 · iOS · Android", en: "Web · iOS · Android" },
    officialUrl: "https://www.webtoons.com/en/creators",
    scores: {
      "fee-transparency": 3, "membership-early-access": 3, "asset-digital-commerce": 0, "ip-dealroom-rights": 3,
      "fandom-retention": 4, "discovery-traffic": 5, "studio-workflow-link": 1, "global-payout-fx": 4,
    },
  },
  {
    id: "toonstudio",
    name: "ToonStudio (자체 포지션)",
    nameEn: "ToonStudio (Self-Position)",
    shortName: "ToonStudio",
    categoryId: "self",
    isSelfPosition: true,
    roleBadge: { ko: "제작→멤버십·선공개·소재·IP 딜룸 통합", en: "Studio-to-Tiers, Assets & IP VDR" },
    summary: {
      ko: "작화 스튜디오 안에서 만든 회차·브러시·3D 소재를 곧바로 멤버십 티어, 얼리 액세스, 회차 후원, 수익 시뮬레이터 및 Rights-Verified IP 딜룸(VDR)으로 잇습니다.",
      en: "Links finished episodes, brushes and 3D assets directly into creator membership tiers, early access, episode tips, revenue simulation and a Rights-Verified IP Dealroom VDR.",
    },
    strengths: {
      ko: "제작 툴과 수익화·권리 증빙(Rights BOM + IP VDR)·팬덤 기능(컷츠·캐릭터 토크)이 한 플랫폼 안에서 투명한 정산 모델로 연결됩니다.",
      en: "Connects production tools directly to transparent monetization, verified IP dealroom VDRs and interactive fandom surfaces.",
    },
    limits: {
      ko: "Postype·Webtoon Canvas·ACON3D·BOOTH가 이미 확보한 기존 대규모 독자·구매자 트래픽은 초기 단계로, 외부 채널과 병행 성장이 필요합니다.",
      en: "Early-stage built-in audience traffic compared to incumbents like Postype, Webtoon Canvas, ACON3D and BOOTH.",
    },
    bestPairing: {
      ko: "작품 제작·소재 판매·멤버십 선공개·판권 증빙을 한곳에서 관리하며 외부 대형 연재처와 병행하는 창작자",
      en: "Creators managing studio output, memberships, asset sales and IP VDRs alongside incumbent discovery portals",
    },
    pricing: { ko: "게스트 무료 체험 · 투명 수익 배분 정책(MONETIZATION 기준)", en: "Free guest start · transparent revenue-share policy" },
    platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
    officialUrl: "https://www.toonstudio.cloud",
    scores: {
      "fee-transparency": 5, "membership-early-access": 4, "asset-digital-commerce": 4, "ip-dealroom-rights": 5,
      "fandom-retention": 4, "discovery-traffic": 2, "studio-workflow-link": 5, "global-payout-fx": 3,
    },
  },
];
