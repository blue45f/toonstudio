import { Accessibility, Box, LayoutTemplate } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const CREATION_LINKS = [
  {
    href: "/studio/poser",
    icon: Accessibility,
    labelKo: "포즈·캐릭터",
    labelEn: "Poses & characters",
    detailKo: "포즈 스튜디오에서 자세를 조절해요.",
    detailEn: "Adjust a character's pose in Pose Studio.",
  },
  {
    href: "/studio/bg3d",
    icon: Box,
    labelKo: "공간·배경",
    labelEn: "Spaces & backgrounds",
    detailKo: "3D 배경과 카메라 구도를 잡아요.",
    detailEn: "Compose a 3D background and camera view.",
  },
  {
    href: "/studio/templates",
    icon: LayoutTemplate,
    labelKo: "장면 템플릿",
    labelEn: "Scene templates",
    detailKo: "준비된 컷 구성으로 시작해요.",
    detailEn: "Start with a prepared panel layout.",
  },
] as const;

export function Market3dCreationLinks() {
  const t = useBilingual("Market3dCreationLinks");
  return (
    <nav aria-label={t("3D 제작 도구", "3D creation tools")} className="mt-3 rounded-xl border border-line bg-card p-3">
      <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
        {t("3D 제작 도구", "3D creation tools")}
      </h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {CREATION_LINKS.map(({ href, icon: Icon, labelKo, labelEn, detailKo, detailEn }) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-20 min-w-0 items-start gap-2.5 rounded-lg border border-line bg-panel p-3 text-fg transition-colors hover:border-line-strong hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none"
          >
            <Icon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 [word-break:keep-all]">
              <strong className="block text-sm font-semibold">{t(labelKo, labelEn)}</strong>
              <span className="mt-1 block text-xs leading-5 text-fg-2">{t(detailKo, detailEn)}</span>
            </span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
