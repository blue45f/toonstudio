import {
  resolveAdminRedirectHref,
  resolveAdminRoute,
} from "@toonstudio/contracts/admin-routes";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

function resolveAdminBoundaryHref(
  pathname: string,
  search: string,
  hash: string,
): string {
  const redirected = resolveAdminRedirectHref(pathname, search, hash);
  if (redirected) return redirected;
  const route = resolveAdminRoute(pathname);
  return route ? `${route.path}${search}${hash}` : "/admin/overview";
}

export function AdminRouter() {
  const location = useLocation();
  const targetHref = resolveAdminBoundaryHref(
    location.pathname,
    location.search,
    location.hash,
  );

  useEffect(() => {
    globalThis.location.replace(targetHref);
  }, [targetHref]);

  return (
    <section
      aria-labelledby="admin-console-redirect-title"
      className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center gap-4 px-6 py-16 [word-break:keep-all]"
    >
      <h1 id="admin-console-redirect-title" className="text-xl font-bold text-fg">관리자 콘솔로 이동하고 있습니다</h1>
      <p className="text-sm leading-relaxed text-fg-2">
        자동으로 열리지 않으면 아래 버튼으로 독립 관리자 콘솔을 열어 주세요.
      </p>
      <div className="flex flex-wrap gap-3">
        <a
          href={targetHref}
          className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent"
        >
          관리자 콘솔 열기
        </a>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-medium text-fg-2 hover:bg-raised"
        >
          홈으로 돌아가기
        </Link>
      </div>
    </section>
  );
}
