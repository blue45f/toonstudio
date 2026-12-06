import { CreatorHomePage } from "@/domains/creator-resources/public/creator-home-page";

/**
 * One front door for ToonStudio.
 * "/"는 로그인 여부와 무관하게 항상 사이트 홈이다. 개인 작업 공간은 별도
 * 목적지인 /home(내 홈)이 소유하고, 로그인 사용자에게는 페이지를 교체하지
 * 않고 홈 안의 개인 이어하기 카드(HomeNowCard)가 비동기로 합류한다.
 * 비로그인 첫 방문자가 인증 응답을 기다리며 스켈레톤에 묶이지 않도록 즉시 공개 홈을 그린다.
 */
export function UnifiedHomePage() {
  return <CreatorHomePage />;
}

export default UnifiedHomePage;
