import { type ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { withRouteBreadcrumb } from "@/app/components/breadcrumb";

import { resolveBreadcrumbTrail } from "../route-breadcrumb";

export function LearnRouteBreadcrumb({ children }: { readonly children: ReactNode }) {
  const { pathname } = useLocation();
  return withRouteBreadcrumb(resolveBreadcrumbTrail(pathname), children);
}
