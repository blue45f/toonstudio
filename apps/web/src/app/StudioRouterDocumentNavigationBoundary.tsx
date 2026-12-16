import { useContext, useMemo, type ReactNode } from "react";
import { UNSAFE_NavigationContext, type Navigator } from "react-router-dom";

import { shouldUseStudioDocumentNavigation } from "./studio-document-navigation";

type DocumentNavigationLocation = Pick<Location, "href" | "assign" | "replace">;

/**
 * Router Link guards run before navigator.push/replace. Intercepting here avoids
 * confusing React Router's own preventDefault with a user cancellation.
 */
export function StudioRouterDocumentNavigationBoundary({
  children,
  location = window.location,
}: {
  readonly children: ReactNode;
  readonly location?: DocumentNavigationLocation;
}) {
  const context = useContext(UNSAFE_NavigationContext);
  if (!context) throw new Error("Studio navigation boundary requires a Router.");
  const value = useMemo(() => {
    const delegate = context.navigator;
    const go = (mode: "push" | "replace"): Navigator["push"] => (to, state, options) => {
      // A native document navigation cannot carry Router history state. Preserve
      // stateful transitions for the existing isolation-gate reload fallback.
      const href = state === null || state === undefined ? delegate.createHref(to) : null;
      if (href !== null && shouldUseStudioDocumentNavigation({ currentHref: location.href, targetHref: href })) {
        location[mode === "push" ? "assign" : "replace"](new URL(href, location.href).href);
      } else {
        delegate[mode](to, state, options);
      }
    };
    return { ...context, navigator: { ...delegate, push: go("push"), replace: go("replace") } };
  }, [context, location]);

  return (
    <UNSAFE_NavigationContext.Provider value={value}>
      {children}
    </UNSAFE_NavigationContext.Provider>
  );
}
