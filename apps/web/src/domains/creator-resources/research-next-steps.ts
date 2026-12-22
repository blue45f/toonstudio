import { GraduationCap, Images, PenLine, Users } from "lucide-react";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";

/** 자료를 찾은 다음에 갈 곳. 스튜디오는 문서를 새로 여는 화면이라 href로 넘긴다. */
export function researchNextSteps(bt: (ko: string, en: string) => string): readonly MoreItem[] {
  return [
    { id: "next-studio", label: bt("스튜디오 열기", "Open the studio"), icon: PenLine, href: "/studio" },
    { id: "next-learn", label: bt("제작 강좌", "Lessons"), icon: GraduationCap, to: "/learn" },
    { id: "next-showcase", label: bt("작품 갤러리", "Showcase"), icon: Images, to: "/showcase" },
    { id: "next-community", label: bt("창작 커뮤니티", "Community"), icon: Users, to: "/community" },
  ];
}
