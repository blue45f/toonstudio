import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const DESTINATIONS: readonly {
  href: string;
  ko: string;
  en: string;
  kind: WorkflowVisual;
  testId?: string;
}[] = [
  { href: "/studio/easy-comic", ko: "쉬운 웹툰", en: "Easy comic", kind: "storyboard-preview", testId: "create-start-easy-comic-cta" },
  { href: "/studio/bg3d", ko: "3D 배경", en: "3D scenes", kind: "scene-preview" },
  { href: "/studio/poser", ko: "3D 포즈", en: "3D poses", kind: "character-preview" },
  { href: "/studio/motion-webtoon", ko: "모션 웹툰", en: "Motion comic", kind: "motion-preview" },
  { href: "/studio/storyworld", ko: "스토리월드", en: "Storyworld", kind: "story-preview" },
  { href: "/studio/manual", ko: "매뉴얼", en: "Manual", kind: "learn" },
];

/** 목적 그림과 이름이 하나의 클릭 영역을 이루며 기존 작업실 주소를 그대로 연다. */
export function CreateStartDestinations() {
  const bt = useBilingual("CreateStartDestinations");
  return <nav aria-label={bt("작업실 바로 가기", "Direct studio shortcuts")}
    data-testid="create-start-direct-studios" className="create-start-destinations">
    {DESTINATIONS.map((destination) => <Link key={destination.href} href={destination.href}
      data-testid={destination.testId} className="create-start-destination">
      <WorkflowIllustration kind={destination.kind} decorative />
      <span>{bt(destination.ko, destination.en)}</span>
    </Link>)}
  </nav>;
}
