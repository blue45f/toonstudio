import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { ToonStudioMark } from "@/shared/components/toonstudio-mark";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 왼쪽 그림 — 직접 그린 원고 한 장(홈 시작 카드와 같은 파일). 글자가 없어 언어와 무관하다. */
const MANUSCRIPT_ART_SRC = "/brand/manuscript-cards/start-tall.svg";

/**
 * 인증 화면 공용 분할 레이아웃.
 *
 * 넓은 화면에서는 왼쪽 절반에 원고 그림 한 장을 두고 오른쪽에 폼을 둔다. 그림은 스크롤해도 화면 높이에 머문다.
 * 좁은 화면에서는 그림 없이 폼만 보여 첫 입력이 화면 위쪽에 온다.
 * 로그인·회원가입·비밀번호 재설정·이메일 인증이 이 배치를 함께 쓴다.
 * 폼이 상표를 직접 그리는 화면은 `showBrand={false}`로 홈 링크 줄을 끈다.
 */
export function AuthSplitLayout({
  children,
  showBrand = true,
}: {
  readonly children: ReactNode;
  readonly showBrand?: boolean;
}) {
  const bt = useBilingual("AuthSplitLayout");
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div aria-hidden="true" className="hidden border-r border-line bg-panel lg:block">
        <div className="sticky top-0 h-dvh overflow-hidden">
          <img
            src={MANUSCRIPT_ART_SRC}
            alt=""
            decoding="async"
            className="h-full w-full object-cover object-top"
          />
        </div>
      </div>
      <div className="relative flex flex-col justify-center px-5 py-10 sm:px-10 lg:px-14 lg:py-16 xl:px-20">
        <div className="mx-auto w-full max-w-[26.5rem]">
          {showBrand ? (
            <Link
              to="/"
              aria-label={bt("ToonStudio 홈으로", "ToonStudio home")}
              className="mb-8 inline-flex min-h-11 items-center gap-2.5 rounded-lg text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <ToonStudioMark className="size-8 rounded-lg" />
              <span className="font-display text-base font-bold tracking-tight">ToonStudio</span>
            </Link>
          ) : null}
          {children}
        </div>
      </div>
    </div>
  );
}
