import { defineAppRoutes } from "../app-route-definition";

import { withPageBreadcrumb } from "@/app/components/page-breadcrumb";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const CharacterChatPage = lazyRetry(
  () => import("@/domains/character-chat/CharacterChatPage").then((m) => ({ default: m.CharacterChatPage })),
  "CharacterChatPage",
);
const CharacterChatManagePage = lazyRetry(
  () => import("@/domains/character-chat/CharacterChatManagePage").then((m) => ({ default: m.CharacterChatManagePage })),
  "CharacterChatManagePage",
);

export const characterChatRoutes = defineAppRoutes([
  { id: "character-chat", path: "/character-chat", element: <CharacterChatPage /> },
  {
    id: "character-chat-manage",
    path: "/character-chat/manage",
    element: withPageBreadcrumb("/character-chat/manage", <CharacterChatManagePage />),
  },
]);
