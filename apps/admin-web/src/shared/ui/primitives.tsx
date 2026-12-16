import { useEffect, type ComponentPropsWithoutRef, type ReactNode } from "react";
import {
  Link as RouterLink,
  useLocation,
  useNavigate,
  useSearchParams as useRouterSearchParams,
} from "react-router-dom";

import { cn } from "../lib/utils";

export type ContainerSize = "reading" | "standard" | "app" | "full" | "default" | "wide" | "prose";
export type Variant = "solid" | "ghost" | "quiet" | "outline";
export type Size = "sm" | "md" | "lg" | "icon";

const CONTAINER_WIDTH: Record<ContainerSize, string> = {
  default: "max-w-[1180px]",
  wide: "max-w-[1320px]",
  standard: "max-w-[1320px]",
  app: "max-w-[1440px]",
  full: "max-w-none",
  reading: "max-w-3xl",
  prose: "max-w-3xl",
};

export function Container({
  children,
  className,
  size = "default",
  style,
}: {
  children: ReactNode;
  className?: string;
  size?: ContainerSize;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={style}
      data-page-container={size}
      className={cn("mx-auto w-full px-4 sm:px-6 xl:px-8", CONTAINER_WIDTH[size], className)}
    >
      {children}
    </div>
  );
}

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors duration-150 select-none disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80";

const BUTTON_VARIANTS: Record<Variant, string> = {
  solid: "bg-accent text-on-accent hover:bg-accent-2",
  outline: "border border-line-strong text-fg hover:border-accent hover:bg-accent-soft/80 hover:text-accent",
  ghost: "text-fg hover:bg-raised",
  quiet: "text-fg hover:bg-raised/60",
};

const BUTTON_SIZES: Record<Size, string> = {
  sm: "h-8 px-3 text-[0.8125rem] pointer-coarse:h-11",
  md: "h-10 px-4 text-sm pointer-coarse:h-11",
  lg: "h-12 px-6 text-base",
  icon: "h-9 w-9 pointer-coarse:size-11",
};

export function buttonClass(opts: { variant?: Variant; size?: Size; className?: string } = {}): string {
  return cn(BUTTON_BASE, BUTTON_VARIANTS[opts.variant ?? "solid"], BUTTON_SIZES[opts.size ?? "md"], opts.className);
}

export function Link({
  href,
  children,
  ...props
}: { href: string } & Omit<ComponentPropsWithoutRef<"a">, "href">) {
  if (/^(?:https?:|mailto:|tel:)/u.test(href) || !href.startsWith("/admin")) {
    return <a href={href} {...props}>{children}</a>;
  }
  return <RouterLink to={href} {...props}>{children}</RouterLink>;
}

export function usePathname(): string {
  return useLocation().pathname;
}

export function useSearchParams(): URLSearchParams {
  const [params] = useRouterSearchParams();
  return params;
}

export function useRouter() {
  const navigate = useNavigate();
  return {
    back: () => navigate(-1),
    forward: () => navigate(1),
    push: (href: string, _options?: { scroll?: boolean }) => {
      if (href.startsWith("/admin")) navigate(href);
      else globalThis.location.assign(href);
    },
    replace: (href: string, _options?: { scroll?: boolean }) => {
      if (href.startsWith("/admin")) navigate(href, { replace: true });
      else globalThis.location.replace(href);
    },
    refresh: () => globalThis.location.reload(),
    prefetch: async () => undefined,
  };
}

export default Link;

export function useDocumentTitle(title?: string | null): void {
  useEffect(() => {
    const clean = title?.trim();
    const next = clean && clean !== "툰스튜디오" && clean !== "ToonStudio"
      ? `${clean} · ToonStudio`
      : "ToonStudio";
    if (document.title !== next) document.title = next;
  }, [title]);
}
