// 사업자 정보·법적 링크 단일 소스
export const SITE_URL = "https://www.toonstudio.cloud" as const;

export const BUSINESS_INFO = {
  name: "에이치준랩스",
  ceo: "김희준",
  privacyOfficer: "김희준",
  registrationNumber: "355-07-03473",
  address: "서울특별시 송파구 가락로34길 13, 101호(방이동)",
  email: "blue45f@gmail.com",
  phone: "010-3873-4197",
  hosting: "Cloudflare (정적 웹·엣지) · onpod (서울 Core API·DB)",
  ecommerceRegistrationStatus: "유료화 전 통신판매업 신고 예정 (현재 무료 베타)",
  serviceType: "웹툰 기획·제작·협업·연재 및 작품 인사이트 플랫폼",
} as const;

export const LEGAL_LINKS = [
  { label: "이용약관", path: "/terms" },
  { label: "개인정보처리방침", path: "/privacy" },
  { label: "저작권·콘텐츠 안내", path: "/copyright" },
] as const;

export function siteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
