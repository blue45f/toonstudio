import type { ReactElement, ReactNode } from "react";

/** 그림이 실제와 다를 수 있을 때 그림 위에 얹는 안내. 자리를 차지하지 않아 나타나고 사라져도 화면이 밀리지 않는다. */
export function StudioPagePictureNote({ children }: { readonly children: ReactNode }): ReactElement {
  return (
    <span className="pointer-events-none absolute bottom-1.5 left-1.5 z-20 max-w-[calc(100%-0.75rem)] rounded bg-scrim/70 px-1.5 py-0.5 text-xs font-semibold leading-4 text-on-scrim [word-break:keep-all]">
      {children}
    </span>
  );
}
