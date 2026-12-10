/** 검증용 Vite HTML에서만 불러오는 별도 진입점. 제품 진입 경로에는 연결하지 않는다. */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { CommunityAttachmentsBrowserFixture } from "./community-attachments-browser-fixture";
import { initializeCommunityAttachmentsBrowserFixture } from "./community-attachments-browser-runtime";

await initializeCommunityAttachmentsBrowserFixture();
const mount = document.getElementById("root");
if (!mount) throw new Error("첨부 fixture의 루트가 없어요.");
createRoot(mount).render(createElement(CommunityAttachmentsBrowserFixture));
