import type { AnchorHTMLAttributes, ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";

export interface StudioSafeRouterLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  readonly to: string;
  readonly children: ReactNode;
}

/**
 * Router 컨텍스트 안에서는 SPA `<Link>`로 동작하고, 단독 단위 테스트에서는 `<a>`로 안전 폴백한다.
 */
export function StudioSafeRouterLink({ to, children, ...rest }: StudioSafeRouterLinkProps) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link to={to} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <a href={to} {...rest}>
      {children}
    </a>
  );
}
