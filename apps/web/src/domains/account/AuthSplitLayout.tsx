import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { prefersSaveData } from "@/shared/components/site-experience/use-atelier-motion";
import { ToonStudioMark } from "@/shared/components/toonstudio-mark";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./auth-manuscript.css";

function AuthManuscript() {
  const [lineArt, setLineArt] = useState(prefersSaveData);
  return (
    <div className="auth-manuscript" aria-hidden="true">
      <div className="auth-manuscript__sheet">
        {lineArt ? (
          <img
            className="auth-manuscript__draft"
            src="/brand/manuscript-cards/start-tall.svg"
            loading="lazy"
            alt=""
          />
        ) : (["chase", "sunset"] as const).map((scene) => (
          <img
            key={scene}
            className="auth-manuscript__cut"
            src={`/brand/ink-tide/${scene}-small.jpg`}
            srcSet={`/brand/ink-tide/${scene}-small.jpg 768w, /brand/ink-tide/${scene}.jpg 1536w`}
            sizes="(min-width: 64rem) min(44vw, 65dvh), 100vw"
            loading="lazy"
            width={768}
            height={512}
            decoding="async"
            draggable={false}
            alt=""
            onError={() => setLineArt(true)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * 인증 화면 공용 분할 레이아웃.
 *
 * 넓은 화면에서는 홈의 추격과 결말을 두 줄의 원고로 이어 보여 준다. 데이터 절약 때는 가벼운 선화만 불러온다.
 * 좁은 화면에서는 추격 한 컷을 높이가 고정된 띠로 위에 두어, 그림이 늦게 와도 폼 위치가 흔들리지 않는다.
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
      <AuthManuscript />
      <div className="relative flex min-w-0 flex-col justify-center px-5 py-6 sm:px-10 sm:py-10 lg:px-14 lg:py-16 xl:px-20">
        <div className="mx-auto w-full max-w-[26.5rem]">
          <header className={showBrand ? "mb-5 flex items-center justify-between gap-3 sm:mb-8" : "flex justify-end"}>
            {showBrand ? (
              <Link
                to="/"
                aria-label={bt("ToonStudio 홈으로", "ToonStudio home")}
                className="inline-flex min-h-11 items-center gap-2.5 rounded-lg text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <ToonStudioMark className="size-8 rounded-lg" />
                <span className="font-display text-base font-bold tracking-tight">ToonStudio</span>
              </Link>
            ) : null}
            {/* 온라인 기능 알림이 폼 위에 뜨지 않고 이 줄에 붙는다. */}
            <span data-service-status-anchor="" className="contents" />
          </header>
          {children}
        </div>
      </div>
    </div>
  );
}
