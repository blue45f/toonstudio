import type { ObjectArtName } from "./ObjectArt";
import type { SceneId } from "@/shared/components/scene/scene-media";

export type MySpaceGroup = "reader" | "creator" | "account";
export type MySpaceCategory = "all" | MySpaceGroup;

export const MY_SPACE_CATEGORIES: readonly MySpaceCategory[] = ["all", "reader", "creator", "account"];

export function isMySpaceCategory(value: string): value is MySpaceCategory {
  return (MY_SPACE_CATEGORIES as readonly string[]).includes(value);
}

/** 이름표·짧은 설명·주소·묶음. 설명은 찾기에서만 쓰고 화면에는 이름표만 둔다. */
export interface MySpaceDestination {
  readonly ko: string;
  readonly en: string;
  readonly hintKo: string;
  readonly hintEn: string;
  readonly href: string;
  readonly group: MySpaceGroup;
}

const d = (ko: string, en: string, hintKo: string, hintEn: string, href: string, group: MySpaceGroup): MySpaceDestination =>
  ({ ko, en, hintKo, hintEn, href, group });

/** 내 공간에서 닿는 모든 곳. 그림 타일 여섯 곳을 뺀 나머지는 더보기에 있다. */
export const MY_SPACE_DESTINATIONS: readonly MySpaceDestination[] = [
  d("작품 목록", "Works", "초안 버전 복구 공유", "drafts versions recovery sharing", "/studio", "creator"),
  d("공개한 작품", "Published", "연재 시리즈 공개작", "series published", "/me?tab=posts", "creator"),
  d("내 서재", "Library", "읽는 중 완독 평가 컬렉션", "reading ratings collections", "/library", "reader"),
  d("내 소재", "My assets", "설치 보관 관심 소재", "installed saved assets", "/market/library", "creator"),
  d("내 활동", "Activity", "리뷰 감상 기록", "reviews reading history", "/me?tab=activity", "reader"),
  d("프로필", "Profile", "이름 소개 아바타", "name bio avatar", "/me?tab=profile", "account"),
  d("메시지", "Messages", "피드백 협업 문의", "feedback collaboration inquiries", "/messages", "account"),
  d("알림", "Alerts", "협업 요청 변경", "requests changes", "/notifications", "account"),
  d("설정", "Settings", "언어 테마 기록 백업", "language theme history backup", "/settings", "account"),
  d("AI 연결", "AI keys", "내 AI 키", "own AI keys", "/settings/ai", "account"),
  d("포인트", "Points", "지갑 리워드 정산", "wallet rewards", "/account/points", "creator"),
  d("창작 수익", "Earnings", "후원 멤버십 마켓 수익", "tips memberships market revenue", "/creator/revenue", "creator"),
  d("구독 멤버십", "Memberships", "후원 구독 혜택", "supporter perks", "/memberships", "reader"),
  d("뉴스레터", "Newsletters", "소식지 구독 발송", "subscriptions sending", "/newsletter", "reader"),
  d("홍보 영상", "Promo video", "티저 트레일러", "teaser trailer", "/showcase/promo", "creator"),
  d("팀 검수", "Team review", "초대 권한 수정 이력", "invites roles revisions", "/production", "creator"),
  d("배우기", "Learn", "실습 이어 하기", "hands-on lessons", "/learn", "reader"),
  d("작업 복구", "Recovery", "스튜디오 원고 복구 자료", "studio recovery data", "/studio/recovery", "creator"),
  d("외부 연결", "Connections", "API 키 서비스 연결", "API keys services", "/settings/api-keys", "account"),
  d("전체 기능", "All tools", "사이트맵", "sitemap", "/sitemap", "account"),
  d("창작 운세", "Fortune", "쉬어가기", "break", "/fortune", "reader"),
  d("놀이터", "Playground", "미니 게임 쉬어가기", "mini games break", "/play", "reader"),
  d("영감", "Inspiration", "둘러보기", "explore", "/now", "reader"),
];

/** 첫 화면의 그림 타일 여섯. 장면 이름이나 물건 이름만 안다. */
export const MY_SPACE_TILES: ReadonlyArray<{ readonly href: string } & ({ readonly scene: SceneId } | { readonly art: ObjectArtName })> = [
  { href: "/studio", scene: "desk" },
  { href: "/library", scene: "shelf" },
  { href: "/market/library", art: "drawer" },
  { href: "/notifications", art: "bell" },
  { href: "/messages", scene: "crew" },
  { href: "/settings", scene: "adjust" },
];

export function findMySpaceDestination(href: string): MySpaceDestination {
  const found = MY_SPACE_DESTINATIONS.find((entry) => entry.href === href);
  if (!found) throw new Error(`unknown my-space destination: ${href}`);
  return found;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * 역할과 검색어로 거른다. 검색은 이름표·설명·주소에서 낱말의 첫머리만 맞춘다.
 * ("AI"가 trailer 속 글자에 걸리지 않게 한다.)
 */
export function filterMySpaceDestinations(role: string, query: string): readonly MySpaceDestination[] {
  const words = query.trim().split(/\s+/u).filter(Boolean).map((word) => new RegExp(`(?:^|[\\s/?=·-])${escapeRegExp(word)}`, "iu"));
  return MY_SPACE_DESTINATIONS.filter((entry) => {
    if (role !== "all" && isMySpaceCategory(role) && entry.group !== role) return false;
    const text = [entry.ko, entry.en, entry.hintKo, entry.hintEn, entry.href].join(" ");
    return words.every((word) => word.test(text));
  });
}
