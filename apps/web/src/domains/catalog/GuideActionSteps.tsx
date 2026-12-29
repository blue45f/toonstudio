import { ArrowRight, BookOpen, FolderOpen } from "lucide-react";
import { useId } from "react";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./guide-action-steps.css";

export function GuideActionSteps() {
  const bt = useBilingual("GuideActionSteps");
  const id = useId();
  const steps = [
    {
      href: "/create",
      scene: "desk",
      label: bt("새 그림 시작", "Start a drawing"),
      hint: bt("‘그리기’를 눌러 새 원고를 열어요.", "Choose Draw to open a new canvas."),
      icon: ArrowRight,
    },
    {
      href: "/studio/manual/brushes",
      scene: "draw",
      label: bt("브러시 사용법", "Brush guide"),
      hint: bt("짧은 선을 그어 굵기를 맞춰요.", "Draw a short line and adjust the brush size."),
      icon: BookOpen,
    },
    {
      href: "/studio/manual/save-recovery",
      scene: "keep",
      label: bt("저장 확인법", "How to check saves"),
      hint: bt("저장이 끝난 뒤 탭을 닫아요.", "Wait for the save to finish before closing the tab."),
      icon: BookOpen,
    },
  ] as const;

  return (
    <nav aria-labelledby={id} className="guide-steps mt-5" data-testid="guide-quick-start-bar">
      <h2 id={id} className="text-lg font-bold text-fg">{bt("첫 그림 그리기", "Your first drawing")}</h2>
      <ol className="mt-2">
        {steps.map(({ href, scene, label, hint, icon: Icon }, index) => (
          <li key={href}>
            <Link href={href} className="guide-steps__link" aria-label={label} aria-describedby={id + scene}>
              <span className="guide-steps__number" aria-hidden="true">{index + 1}</span>
              <ScenePanel scene={scene} ratio="photo" playback="hover" decorative className="overflow-hidden rounded-lg" />
              <span className="grid min-w-0 gap-1">
                <strong className="text-base leading-snug">{label}</strong>
                <span id={id + scene} className="text-sm leading-relaxed text-fg-2">{hint}</span>
              </span>
              <Icon size={18} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol>
      <Link href="/studio" className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-fg">
        <FolderOpen size={18} aria-hidden="true" />{bt("내 작업 이어서 그리기", "Continue a saved drawing")}
      </Link>
    </nav>
  );
}
