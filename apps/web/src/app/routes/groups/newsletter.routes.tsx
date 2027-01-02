import { defineAppRoutes } from "../app-route-definition";

import { withPageBreadcrumb } from "@/app/components/page-breadcrumb";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const MyNewslettersPage = lazyRetry(
  () => import("@/domains/newsletter/MyNewslettersPage").then((m) => ({ default: m.MyNewslettersPage })),
  "MyNewslettersPage",
);
const NewsletterUnsubscribePage = lazyRetry(
  () =>
    import("@/domains/newsletter/NewsletterUnsubscribePage").then((module) => ({
      default: module.NewsletterUnsubscribePage,
    })),
  "NewsletterUnsubscribePage",
);
const NewsletterComposePage = lazyRetry(
  () =>
    import("@/domains/newsletter/NewsletterComposePage").then((module) => ({
      default: module.NewsletterComposePage,
    })),
  "NewsletterComposePage",
);

export const newsletterRoutes = defineAppRoutes([
  { id: "newsletter", path: "/newsletter", element: <MyNewslettersPage /> },
  {
    id: "newsletter-unsubscribe",
    path: "/newsletter/unsubscribe",
    element: withPageBreadcrumb("/newsletter/unsubscribe", <NewsletterUnsubscribePage />),
  },
  {
    id: "newsletter-compose",
    path: "/newsletter/compose",
    element: withPageBreadcrumb("/newsletter/compose", <NewsletterComposePage />),
  },
]);
