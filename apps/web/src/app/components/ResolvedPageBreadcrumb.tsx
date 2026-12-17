import { resolveBreadcrumbTrail } from "../routes/route-breadcrumb";
import { withRouteBreadcrumb } from "./breadcrumb";

export function ResolvedPageBreadcrumb({ pathname }: { readonly pathname: string }) {
  return withRouteBreadcrumb(resolveBreadcrumbTrail(pathname), null);
}
