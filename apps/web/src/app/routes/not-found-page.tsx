import { Home } from "lucide-react";
import { useLocation } from "react-router-dom";

import { LostScene } from "@/app/errors/LostScene";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 없는 주소: 장면 하나와 홈 단추 하나. 돌아갈 다른 길은 머리·아래 탭에 그대로 있다. */
export function NotFoundScenePage() {
  const bt = useBilingual("NotFoundPage");
  const { pathname } = useLocation();
  return (
    <div className="py-6 sm:py-10">
      <LostScene
        titleId="not-found-title"
        title={bt("없는 쪽이에요", "Page not found")}
        detail={<code data-testid="not-found-path" className="font-mono">{pathname || "/"}</code>}
        action={{ label: bt("홈으로", "Home"), icon: Home, to: "/" }}
      />
    </div>
  );
}
