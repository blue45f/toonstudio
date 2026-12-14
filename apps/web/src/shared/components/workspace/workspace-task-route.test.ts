import { describe, expect, it } from "vitest";
import { workspaceTaskRoute } from "./workspace-task-route";

describe("workspace task chrome ownership", () => {
  it.each(["/settings", "/my", "/library", "/play", "/studio/new", "/studio/import/", "/studio/assets", "/studio/review", "/studio/versions",
    "/studio/p/library%2Fid/overview", "/studio/p/library/review", "/studio/work/work-id/review",
    "/studio/remix/source/present", "/production", "/production/projects/p/episodes/e"])(
    "gives operational %s the common task chrome", (path) => expect(workspaceTaskRoute(path)).not.toBeNull());
  it.each(["/", "/home", "/studio", "/team", "/hub", "/studio/p/a/space",
    "/help", "/sitemap", "/discover", "/ranking", "/showcase", "/market",
    "/studio/canvas", "/studio/bg3d", "/studio/work/a/canvas", "/studio/work/a/animation",
    "/studio/compose/abc", "/studio/assets/brushes/new", "/production/review/p/r",
    "/admin", "/unknown", "/studio/p/a/no-such-tab", "/studio/new/extra", "/production/projects/p/unknown"])(
    "does not wrap an owned shell, public creative route, editor, external or unknown route %s", (path) => expect(workspaceTaskRoute(path)).toBeNull());
  it.each(["?token=secret", "?reviewToken=secret", "?invite=secret"])("keeps external invitations minimal %s", (search) => {
    expect(workspaceTaskRoute("/studio/share", search)).toBeNull();
  });
  it("uses focused chrome for creation and project-stage pages", () => {
    expect(workspaceTaskRoute("/studio/new")?.chrome).toBe("focused");
    expect(workspaceTaskRoute("/studio/import")?.chrome).toBe("focused");
    expect(workspaceTaskRoute("/studio/p/project-1/overview")?.chrome).toBe("focused");
    expect(workspaceTaskRoute("/studio/p/project-1/review")?.chrome).toBe("focused");
    expect(workspaceTaskRoute("/studio/assets")?.chrome).toBeUndefined();
    expect(workspaceTaskRoute("/studio/p/project-1/export")).toMatchObject({
      titleKo: "내보내기", titleEn: "Export", chrome: "focused",
    });
  });
  it("names /my, /library and /play once with the same title the header path, location row and page use", () => {
    expect(workspaceTaskRoute("/my")).toMatchObject({ titleKo: "내 공간", titleEn: "My space", section: "support" });
    expect(workspaceTaskRoute("/library")).toMatchObject({ titleKo: "내 서재", titleEn: "My library", section: "support" });
    expect(workspaceTaskRoute("/play")).toMatchObject({ titleKo: "창작 놀이터", titleEn: "Creative playground", section: "explore" });
    for (const path of ["/my", "/library", "/play"]) {
      const route = workspaceTaskRoute(path);
      expect(route?.chrome, path).toBeUndefined();
      // 설명은 한 줄(문장 하나)만.
      expect(route?.hintKo.split(/[.!?。]\s/u)).toHaveLength(1);
    }
  });
  it("sends the /studio/new header back arrow to the start options, other focused pages back to /studio", () => {
    expect(workspaceTaskRoute("/studio/new")?.back).toEqual({ href: "/create", labelKo: "시작 방법", labelEn: "Start options" });
    for (const path of ["/studio/import", "/studio/templates", "/studio/p/project-1/overview", "/studio/p/project-1/review"]) {
      expect(workspaceTaskRoute(path)?.back, path).toBeUndefined();
    }
  });
  it("does not let context values choose the task identity or title", () => {
    expect(workspaceTaskRoute("/studio/review", "?project=x&title=private"))
      .toEqual(workspaceTaskRoute("/studio/review"));
  });
});
