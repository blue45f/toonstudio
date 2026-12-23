import type { PlatformId, Pricing, SerialStatus, WorkType } from "@/shared/lib/types";

/** 장르의 영어 이름. 한국어는 GENRES가 정본이다. */
const GENRE_EN: Readonly<Record<string, string>> = {
  로맨스: "Romance",
  로판: "Romance fantasy",
  판타지: "Fantasy",
  현판: "Modern fantasy",
  무협: "Martial arts",
  액션: "Action",
  스릴러: "Thriller",
  미스터리: "Mystery",
  드라마: "Drama",
  일상: "Slice of life",
  코미디: "Comedy",
  학원: "School",
  스포츠: "Sports",
  공포: "Horror",
  SF: "Sci-fi",
  역사: "Historical",
  BL: "BL",
  게임판타지: "Game fantasy",
};

/** 표에 없는 장르는 받은 이름을 그대로 돌려준다. */
export function genreEn(genre: string): string {
  return GENRE_EN[genre] ?? genre;
}

/** 작품 형식·연재 상태·요금의 영어 이름. 한국어는 TYPE_LABEL·STATUS_LABEL·PRICING_FULL이 정본이다. */
export const TYPE_EN: Readonly<Record<WorkType, string>> = { webtoon: "Webtoon", webnovel: "Web novel" };
export const STATUS_EN: Readonly<Record<SerialStatus, string>> = { ongoing: "Ongoing", completed: "Completed", hiatus: "On hiatus" };
export const PRICING_EN: Readonly<Record<Pricing, string>> = {
  free: "Free",
  "wait-free": "Free if you wait",
  paid: "Pay per episode",
  subscription: "Included in subscription",
};

/** 카드 한 줄에 들어가는 짧은 요금 이름. 한국어는 PRICING_LABEL이 정본이다. */
export const PRICING_SHORT_EN: Readonly<Record<Pricing, string>> = {
  free: "Free",
  "wait-free": "Wait for free",
  paid: "Paid",
  subscription: "Subscription",
};

/** 작품 특성 태그의 영어 이름. 한국어는 TAGS가 정본이다. */
const TAG_EN: Readonly<Record<string, string>> = {
  회빙환: "Second life",
  사이다: "Satisfying payback",
  먼치킨: "Overpowered hero",
  성장물: "Growth story",
  힐링: "Healing",
  다크: "Dark",
  두뇌싸움: "Battle of wits",
  복수극: "Revenge",
  명작: "Classic",
  "그림체甲": "Gorgeous art",
  몰입감: "Immersive",
  반전: "Plot twist",
  절륜연출: "Masterful staging",
  정통판타지: "High fantasy",
  악역영애: "Villainess",
  계약연애: "Contract romance",
  츤데레: "Tsundere",
  헌터물: "Hunters",
  탑등반: "Tower climbing",
  전생: "Past life",
  빌런서사: "Villain story",
  동물원작: "Spin-offs",
  갓띵작: "Masterpiece",
  여주판타지: "Heroine fantasy",
};

/** 수집한 작품 정보에 자주 나오는 소재 이름. 출판사 같은 고유명사는 넣지 않는다. */
const COLLECTED_TAG_EN: Readonly<Record<string, string>> = {
  연재중: "Ongoing",
  "총 1권": "1 volume",
  레진: "Lezhin",
  무료회차: "Free episodes",
  "무료 3화": "3 free episodes",
  소설: "Novel",
  완결: "Completed",
  단행본: "Book edition",
  노벨피아: "Novelpia",
  문피아: "Munpia",
  회귀: "Regression",
  회귀물: "Regression",
  빙의: "Possession",
  빙의물: "Possession",
  환생: "Reincarnation",
  환생물: "Reincarnation",
  차원이동: "Another world",
  팬창작: "Fan work",
  "2차창작": "Fan work",
  원작소설: "Based on a novel",
  원작: "Original work",
  아카데미: "Academy",
  악녀: "Villainess",
  "로맨스 판타지": "Romance fantasy",
  로맨스판타지: "Romance fantasy",
  현대판타지: "Urban fantasy",
  퓨전판타지: "Fusion fantasy",
  "판타지 드라마": "Fantasy drama",
  퓨전: "Fusion",
  "해외 순정": "Overseas romance",
  연재: "Serialized",
  웹툰: "Webtoon",
  웹소설: "Web novel",
  기다리면무료: "Wait for free",
  기다무: "Wait for free",
  몰입되는: "Immersive",
  설레는: "Heart-fluttering",
  통쾌한: "Satisfying",
  귀여운: "Cute",
  발랄한: "Cheerful",
  따뜻한: "Heartwarming",
  역동적인: "Dynamic",
  "긴장감 있는": "Tense",
  "궁금하게 하는": "Intriguing",
  압도되는: "Overwhelming",
  웃기는: "Funny",
  코믹: "Comedy",
  개그: "Gag comedy",
  성장하는: "Coming of age",
  성장: "Growth",
  성공성장물: "Rise to success",
  "액션/무협": "Action / martial arts",
  "학원/판타지": "School / fantasy",
  "학원/액션": "School / action",
  로맨틱코미디물: "Romantic comedy",
  동양풍: "Eastern setting",
  서양풍: "Western setting",
  가상시대물: "Fictional period",
  현대물: "Modern setting",
  현대: "Modern day",
  대체역사: "Alternate history",
  육아물: "Raising a child",
  힐링물: "Healing",
  복수물: "Revenge",
  복수: "Revenge",
  역하렘: "Reverse harem",
  첫사랑: "First love",
  능력녀: "Capable heroine",
  능력남: "Capable hero",
  다정남: "Kind hero",
  상처녀: "Wounded heroine",
  왕족: "Royalty",
  소유욕: "Possessive love",
  천재: "Genius",
  시스템: "Game system",
  레벨업물: "Leveling up",
  게임: "Games",
  엔시티: "NCT",
  주술회전: "Jujutsu Kaisen",
  원피스: "One Piece",
  해리포터: "Harry Potter",
  히로아카: "My Hero Academia",
};

/** 장르와 이름이 같은 태그는 장르 이름을 쓰고, 표에 없으면 받은 이름을 그대로 돌려준다. */
export function tagEn(tag: string): string {
  return TAG_EN[tag] ?? COLLECTED_TAG_EN[tag] ?? genreEn(tag);
}

/** 플랫폼의 영어 이름. 한국어는 PLATFORMS가 정본이다. */
export const PLATFORM_EN: Readonly<Record<PlatformId, string>> = {
  "naver-webtoon": "Naver Webtoon",
  "naver-series": "Naver Series",
  "kakao-page": "KakaoPage",
  "kakao-webtoon": "Kakao Webtoon",
  ridi: "RIDI",
  munpia: "Munpia",
  joara: "Joara",
  novelpia: "Novelpia",
  lezhin: "Lezhin Comics",
  bomtoon: "Bomtoon",
  toptoon: "Toptoon",
  postype: "Postype",
  mrblue: "Mr.Blue",
  comico: "Comico",
  toomics: "Toomics",
  bookcube: "Bookcube",
  onestory: "Onestory",
  kyobo: "Kyobo Book",
  yes24: "YES24",
  kmas: "KMAS Archive",
};
