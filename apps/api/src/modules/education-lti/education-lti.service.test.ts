import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationConversationController } from "../education/education-conversation.controller";
import { EducationConversationService } from "../education/education-conversation.service";
import { InMemoryEducationConversationStore } from "../education/education-conversation.store.memory";
import { InMemoryEducationStore } from "../education/education.store.memory";
import { issueLtiState } from "./education-lti.state";
import { EducationLtiService } from "./education-lti.service";
import { InMemoryEducationLtiStore } from "./education-lti.store.memory";

const ISSUER = "https://canvas.example.edu";
const CLIENT_ID = "toonstudio-lti-client";
const DEPLOYMENT_ID = "deployment-1";
const KEY_SET_URL = "https://canvas.example.edu/api/lti/security/jwks";
const TOKEN_URL = "https://canvas.example.edu/login/oauth2/token";
const LINEITEM_URL = "https://canvas.example.edu/api/lti/courses/7/line_items/9";
const NOW = Date.now();
const OWNER_ID = "owner-1";
const INSTITUTION_ID = "institution-1";

function signJwt(
  privateKeyPem: string,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): string {
  const headerPart = Buffer.from(JSON.stringify(header)).toString("base64url");
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${headerPart}.${payloadPart}`, "ascii");
  return `${headerPart}.${payloadPart}.${signer.sign(privateKeyPem).toString("base64url")}`;
}

function launchPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const nowSeconds = Math.floor(NOW / 1000);
  return {
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: "lms-user-42",
    email: "student@example.edu",
    name: "학습자",
    iat: nowSeconds - 10,
    exp: nowSeconds + 300,
    nonce: "",
    "https://purl.imsglobal.org/spec/lti/claim/deployment_id": DEPLOYMENT_ID,
    "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
    "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiResourceLinkRequest",
    "https://purl.imsglobal.org/spec/lti/claim/target_link_uri": "https://toonstudio.example/api/education/lti/launch",
    "https://purl.imsglobal.org/spec/lti/claim/context": { id: "course-7", title: "웹툰 기초" },
    "https://purl.imsglobal.org/spec/lti/claim/resource_link": { id: "link-3", title: "1주차 과제" },
    "https://purl.imsglobal.org/spec/lti/claim/roles": [
      "http://purl.imsglobal.org/vocab/lis/v2/membership#Learner",
    ],
    "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint": {
      scope: ["https://purl.imsglobal.org/spec/lti-ags/scope/score"],
      lineitems: "https://canvas.example.edu/api/lti/courses/7/line_items",
      lineitem: LINEITEM_URL,
    },
    ...overrides,
  };
}

interface Fixture {
  service: EducationLtiService;
  educationStore: InMemoryEducationStore;
  ltiStore: InMemoryEducationLtiStore;
  platformPrivateKeyPem: string;
  platformKid: string;
  keySetUrl: string;
  toolPrivateKeyPem: string;
  agsPosts: { url: string; body: string }[];
  fetchImpl: typeof fetch;
}

async function setupFixture(): Promise<Fixture> {
  const educationStore = new InMemoryEducationStore();
  const ltiStore = new InMemoryEducationLtiStore();
  await educationStore.createInstitution({
    id: INSTITUTION_ID,
    name: "테스트 대학",
    kind: "university",
    region: "서울",
    contactEmail: "admin@example.edu",
    ownerId: OWNER_ID,
    status: "active",
  });
  const platformKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const platformPrivateKeyPem = platformKeys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const platformJwk = platformKeys.publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  const platformKid = "platform-key-1";
  const keySetUrl = `${KEY_SET_URL}?fixture=${randomUUID()}`;
  const toolKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const toolPrivateKeyPem = toolKeys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const agsPosts: { url: string; body: string }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const href = String(url);
    if (href.startsWith(keySetUrl)) {
      return new Response(JSON.stringify({ keys: [{ ...platformJwk, kid: platformKid, alg: "RS256", use: "sig" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (href === TOKEN_URL) {
      return new Response(JSON.stringify({ access_token: "ags-token", token_type: "Bearer" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (href === LINEITEM_URL && (init?.method ?? "GET") === "GET") {
      return new Response(JSON.stringify({ scoreMaximum: 100 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (href === LINEITEM_URL && init?.method === "POST") {
      agsPosts.push({ url: href, body: String(init.body ?? "") });
      return new Response("", { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const service = new EducationLtiService(
    ltiStore,
    educationStore,
    { isAdmin: async () => false },
    fetchImpl,
  );
  return { service, educationStore, ltiStore, platformPrivateKeyPem, platformKid, keySetUrl, toolPrivateKeyPem, agsPosts, fetchImpl };
}

function platformInput(fixture?: Fixture) {
  return {
    name: "Canvas",
    issuer: ISSUER,
    clientId: CLIENT_ID,
    authLoginUrl: "https://canvas.example.edu/api/lti/authorize_redirect",
    authTokenUrl: TOKEN_URL,
    keySetUrl: fixture?.keySetUrl ?? KEY_SET_URL,
    deploymentId: DEPLOYMENT_ID,
    learnerAgeAttested: true,
  };
}

async function registerPlatform(fixture: Fixture) {
  const { platform } = await fixture.service.registerPlatform(OWNER_ID, INSTITUTION_ID, platformInput(fixture));
  return platform;
}

function signedLaunchToken(
  fixture: Fixture,
  nonce: string,
  overrides: Record<string, unknown> = {},
): string {
  const payload = launchPayload({ nonce, ...overrides });
  return signJwt(fixture.platformPrivateKeyPem, { alg: "RS256", typ: "JWT", kid: fixture.platformKid }, payload);
}

describe("플랫폼 관리", () => {
  it("기관 소유자가 플랫폼을 등록하고 조회한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    expect(platform.issuer).toBe(ISSUER);
    expect(platform.deploymentId).toBe(DEPLOYMENT_ID);
    expect(platform.launchUrl).toContain("/api/education/lti/launch");
    expect(platform.jwksUrl).toContain("/api/education/lti/jwks");
    const { platforms } = await fixture.service.listPlatforms(OWNER_ID, INSTITUTION_ID);
    expect(platforms).toHaveLength(1);
  });

  it("기관 소유자가 아니면 등록할 수 없다", async () => {
    const fixture = await setupFixture();
    await expect(
      fixture.service.registerPlatform("someone-else", INSTITUTION_ID, platformInput(fixture)),
    ).rejects.toThrow("기관 관리자만 할 수 있어요.");
  });

  it("잘못된 플랫폼 정보는 거절한다", async () => {
    const fixture = await setupFixture();
    await expect(
      fixture.service.registerPlatform(OWNER_ID, INSTITUTION_ID, { ...platformInput(fixture), issuer: "http://canvas.example.edu" }),
    ).rejects.toThrow("LMS 플랫폼 정보가 올바르지 않아요.");
  });

  it("같은 (issuer, clientId, deploymentId)는 중복 등록할 수 없다", async () => {
    const fixture = await setupFixture();
    await registerPlatform(fixture);
    await expect(
      fixture.service.registerPlatform(OWNER_ID, INSTITUTION_ID, platformInput(fixture)),
    ).rejects.toThrow("이미 등록된 LMS 플랫폼이에요.");
  });

  it("기관 소유자가 플랫폼을 삭제한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    await expect(fixture.service.deletePlatform(OWNER_ID, platform.id)).resolves.toEqual({ deleted: true });
    const { platforms } = await fixture.service.listPlatforms(OWNER_ID, INSTITUTION_ID);
    expect(platforms).toHaveLength(0);
  });
});

describe("로그인 개시", () => {
  it("플랫폼 인증 URL로 보낼 authorize URL을 만든다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    process.env.LTI_TOOL_BASE_URL = "https://toonstudio-api.example";
    try {
      const started = await fixture.service.buildLoginStart(platform.id, null);
      const url = new URL(started.authorizeUrl);
      expect(url.origin).toBe("https://canvas.example.edu");
      expect(url.searchParams.get("response_type")).toBe("id_token");
      expect(url.searchParams.get("response_mode")).toBe("form_post");
      expect(url.searchParams.get("redirect_uri")).toBe("https://toonstudio-api.example/api/education/lti/launch");
      expect(url.searchParams.get("state")).toBe(started.state);
      expect(url.searchParams.get("nonce")).toBe(started.nonce);
    } finally {
      delete process.env.LTI_TOOL_BASE_URL;
    }
  });

  it("도구 주소가 없으면 로그인 개시를 거절한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    delete process.env.LTI_TOOL_BASE_URL;
    await expect(fixture.service.buildLoginStart(platform.id, null)).rejects.toThrow(
      "LTI 도구 주소가 설정되지 않았어요.",
    );
  });
});

describe("런치", () => {
  it("강사 런치가 반·과제를 만들고 클래스룸으로 보낸다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const { state, nonce } = issueLtiState(platform.id);
    const idToken = signedLaunchToken(fixture, nonce, {
      sub: "lms-teacher-1",
      email: "teacher@example.edu",
      name: "강사",
      "https://purl.imsglobal.org/spec/lti/claim/roles": [
        "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
      ],
    });
    const result = await fixture.service.completeLaunch({ idToken, state });
    expect(result.messageType).toBe("resource-link");
    expect(result.assignmentId).not.toBeNull();
    expect(result.redirectUrl).toContain("/learn/classroom?classId=");
    const classes = await fixture.educationStore.listClassesByInstitution(INSTITUTION_ID);
    expect(classes).toHaveLength(1);
    expect(classes[0].name).toBe("웹툰 기초");
    const member = await fixture.educationStore.findClassMember(classes[0].id, result.userId);
    expect(member?.role).toBe("instructor");
  });

  it("기관 연령 확인이 없으면 런치로 새 계정을 만들지 않는다", async () => {
    const fixture = await setupFixture();
    const { platform } = await fixture.service.registerPlatform(OWNER_ID, INSTITUTION_ID, {
      ...platformInput(fixture),
      learnerAgeAttested: false,
    });
    expect(platform.learnerAgeAttested).toBe(false);
    const { state, nonce } = issueLtiState(platform.id);
    const idToken = signedLaunchToken(fixture, nonce, {
      sub: "lms-learner-no-attestation",
      email: "learner-no-attestation@example.edu",
    });
    await expect(fixture.service.completeLaunch({ idToken, state })).rejects.toMatchObject({
      response: { code: "age_confirmation_required" },
    });
    expect(await fixture.ltiStore.findUserByEmail("learner-no-attestation@example.edu")).toBeNull();
  });

  it("같은 state와 id_token을 재전송하면 거절한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const { state, nonce } = issueLtiState(platform.id);
    const idToken = signedLaunchToken(fixture, nonce, {
      sub: "lms-teacher-replay",
      email: "teacher-replay@example.edu",
      "https://purl.imsglobal.org/spec/lti/claim/roles": [
        "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
      ],
    });
    await fixture.service.completeLaunch({ idToken, state });
    await expect(fixture.service.completeLaunch({ idToken, state })).rejects.toThrow(
      "이미 사용된 LTI 인증이에요.",
    );
  });

  it("반이 없을 때 학생 런치는 거절한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const { state, nonce } = issueLtiState(platform.id);
    const idToken = signedLaunchToken(fixture, nonce);
    await expect(fixture.service.completeLaunch({ idToken, state })).rejects.toThrow(
      "아직 LMS 강좌에 연결된 반이 없어요.",
    );
  });

  it("강사가 만든 반에 학생 런치가 들어오면 구성원·제출 행이 생긴다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const teacherState = issueLtiState(platform.id);
    await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, teacherState.nonce, {
        sub: "lms-teacher-1",
        email: "teacher@example.edu",
        "https://purl.imsglobal.org/spec/lti/claim/roles": [
          "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
        ],
      }),
      state: teacherState.state,
    });
    const studentState = issueLtiState(platform.id);
    const result = await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, studentState.nonce),
      state: studentState.state,
    });
    expect(result.assignmentId).not.toBeNull();
    const submission = await fixture.educationStore.findSubmission(result.assignmentId!, result.userId);
    expect(submission?.status).toBe("assigned");
    const classes = await fixture.educationStore.listClassesByInstitution(INSTITUTION_ID);
    const member = await fixture.educationStore.findClassMember(classes[0].id, result.userId);
    expect(member?.role).toBe("student");
  });

  it("state가 틀리면 런치를 거절한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const { nonce } = issueLtiState(platform.id);
    const idToken = signedLaunchToken(fixture, nonce);
    await expect(
      fixture.service.completeLaunch({ idToken, state: "tampered.state" }),
    ).rejects.toThrow("LTI 인증이 만료되었거나 올바르지 않아요.");
  });

  it("기관 소유자가 아닌 기존 계정은 LMS 이메일만으로 연결하지 않는다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    await fixture.ltiStore.createUser({
      id: "victim-1", name: "피해자", email: "victim@example.edu", image: null, avatar: "피",
    });
    const issued = issueLtiState(platform.id);
    await expect(fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, issued.nonce, {
        sub: "lms-attacker-1",
        email: "victim@example.edu",
        "https://purl.imsglobal.org/spec/lti/claim/roles": [
          "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
        ],
      }),
      state: issued.state,
    })).rejects.toThrow("이미 가입된 이메일이에요.");
  });

  it("같은 이메일로 들어온 LMS 계정은 기존 사용자로 연결한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const first = issueLtiState(platform.id);
    const firstResult = await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, first.nonce, {
        sub: "lms-teacher-1",
        email: "teacher@example.edu",
        "https://purl.imsglobal.org/spec/lti/claim/roles": [
          "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
        ],
      }),
      state: first.state,
    });
    const second = issueLtiState(platform.id);
    const secondResult = await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, second.nonce, {
        sub: "lms-teacher-1",
        email: "teacher@example.edu",
        "https://purl.imsglobal.org/spec/lti/claim/roles": [
          "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
        ],
      }),
      state: second.state,
    });
    expect(secondResult.userId).toBe(firstResult.userId);
  });
});

describe("LTI 재진입과 대화 공유 동의 세대", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  async function sharingFixture() {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const launch = async (subject: "teacher" | "student", role: "instructor" | "student") => {
      const issued = issueLtiState(platform.id);
      return fixture.service.completeLaunch({
        state: issued.state,
        idToken: signedLaunchToken(fixture, issued.nonce, {
          sub: `lms-${subject}-boundary`, email: `${subject}-boundary@example.edu`,
          "https://purl.imsglobal.org/spec/lti/claim/roles": [
            `http://purl.imsglobal.org/vocab/lis/v2/membership#${role === "instructor" ? "Instructor" : "Learner"}`,
          ],
        }),
      });
    };
    const teacher = await launch("teacher", "instructor");
    const student = await launch("student", "student");
    const conversationStore = new InMemoryEducationConversationStore(fixture.educationStore);
    const conversations = new EducationConversationController(new EducationConversationService(fixture.educationStore, conversationStore));
    const input = { requestId: randomUUID(), title: "LTI에서 선택한 대화", consent: true, consentVersion: 1,
      messages: [{ id: "selected", role: "user", speaker: "나", content: "이 질문만 공유합니다." }] };
    const { conversation } = await conversations.create(student.userId, student.classId, input);
    const member = await fixture.educationStore.findClassMember(student.classId, student.userId);
    if (!member) throw new Error("Student fixture membership is missing");
    return { ...fixture, launch, teacher, student, conversations, conversation, input, member };
  }

  it("서명 검증된 실제 LTI 재입장도 탈퇴 전의 동의를 되살리지 않는다", async () => {
    const fixture = await sharingFixture();
    const { educationStore, teacher, student, conversations, conversation, input, member } = fixture;
    expect((await conversations.list(teacher.userId, student.classId)).items).toHaveLength(1);
    await educationStore.updateClassMember(member.id, { status: "removed" });
    const reentered = await fixture.launch("student", "student");
    expect(reentered.userId).toBe(student.userId);
    const current = await educationStore.findClassMember(student.classId, student.userId);
    expect(current?.joinedAt.getTime()).toBeGreaterThan(member.joinedAt.getTime());
    expect((await conversations.list(teacher.userId, student.classId)).items).toEqual([]);
    await expect(conversations.get(student.userId, student.classId, conversation.id)).rejects.toMatchObject({ status: 404 });
    await expect(conversations.create(student.userId, student.classId, input)).rejects.toMatchObject({ status: 409 });
    const sharedAgain = await conversations.create(student.userId, student.classId, { ...input, requestId: randomUUID() });
    expect((await conversations.list(teacher.userId, student.classId)).items.map((row) => row.id)).toEqual([sharedAgain.conversation.id]);
  });

  it("LTI 학생→교사→학생 역할 왕복도 이전 공유 사본을 다시 노출하지 않는다", async () => {
    const fixture = await sharingFixture();
    const { teacher, student, member, conversations, educationStore, conversation } = fixture;
    await fixture.launch("student", "instructor");
    const promoted = await educationStore.findClassMember(student.classId, student.userId);
    expect(promoted?.role).toBe("instructor");
    expect(promoted?.joinedAt.getTime()).toBeGreaterThan(member.joinedAt.getTime());
    await fixture.launch("student", "student");
    const returned = await educationStore.findClassMember(student.classId, student.userId);
    expect(returned?.role).toBe("student");
    if (!promoted || !returned) throw new Error("Membership transition is missing");
    expect(returned.joinedAt.getTime()).toBeGreaterThan(promoted.joinedAt.getTime());
    expect((await conversations.list(teacher.userId, student.classId)).items).toEqual([]);
    await expect(conversations.get(student.userId, student.classId, conversation.id)).rejects.toMatchObject({ status: 404 });
  });

  it("활성 학생의 같은 역할 LTI 재접속은 유효한 공유 동의를 유지한다", async () => {
    const fixture = await sharingFixture();
    const { teacher, student, member, conversations, educationStore, conversation } = fixture;
    await fixture.launch("student", "student");
    expect((await educationStore.findClassMember(student.classId, student.userId))?.joinedAt).toEqual(member.joinedAt);
    expect((await conversations.get(teacher.userId, student.classId, conversation.id)).conversation.id).toBe(conversation.id);
  });

  it("LTI에서 학생 역할로 바뀐 이전 교사는 다른 학생의 공유 대화를 볼 수 없다", async () => {
    const fixture = await sharingFixture();
    const { teacher, student, conversations, conversation } = fixture;
    await fixture.launch("teacher", "student");
    expect((await conversations.list(teacher.userId, student.classId)).items).toEqual([]);
    await expect(conversations.get(teacher.userId, student.classId, conversation.id)).rejects.toMatchObject({ status: 404 });
    await expect(conversations.review(teacher.userId, student.classId, conversation.id,
      { revision: 1, status: "approved", reason: "" })).rejects.toMatchObject({ status: 403 });
  });

  it("회원 상태 저장이 누락되면 LTI 런치를 성공 처리하지 않는다", async () => {
    const fixture = await sharingFixture();
    await fixture.educationStore.updateClassMember(fixture.member.id, { status: "removed" });
    vi.spyOn(fixture.educationStore, "updateClassMember").mockResolvedValue(null);
    const launch = vi.spyOn(fixture.ltiStore, "createLaunch");
    await expect(fixture.launch("student", "student")).rejects.toMatchObject({ status: 409 });
    expect(launch).not.toHaveBeenCalled();
    expect((await fixture.conversations.list(fixture.teacher.userId, fixture.student.classId)).items).toEqual([]);
  });
});

describe("딥 링킹", () => {
  async function deepLinkingLaunch(fixture: Fixture, platformId: string) {
    const { state, nonce } = issueLtiState(platformId);
    const idToken = signedLaunchToken(fixture, nonce, {
      sub: "lms-teacher-1",
      email: "teacher@example.edu",
      "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiDeepLinkingRequest",
      "https://purl.imsglobal.org/spec/lti/claim/roles": [
        "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
      ],
      "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings": {
        deep_link_return_url: "https://canvas.example.edu/courses/7/deep_linking",
        data: "round-trip-data",
        accept_types: ["ltiResourceLink"],
        accept_multiple: false,
      },
    });
    return fixture.service.completeLaunch({ idToken, state });
  }

  it("딥 링킹 런치가 선택 화면으로 보내고 응답 JWT를 만든다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    process.env.LTI_TOOL_BASE_URL = "https://toonstudio-api.example";
    process.env.LTI_TOOL_PRIVATE_KEY = Buffer.from(fixture.toolPrivateKeyPem, "utf8").toString("base64");
    try {
      const result = await deepLinkingLaunch(fixture, platform.id);
      expect(result.messageType).toBe("deep-linking");
      expect(result.redirectUrl).toContain("/learn/lti/deep-linking?launch=");
      const settings = await fixture.service.getDeepLinkingLaunch(result.userId, result.launchId);
      expect(settings.launch.returnUrl).toBe("https://canvas.example.edu/courses/7/deep_linking");
      expect(settings.launch.data).toBe("round-trip-data");
      // 과제를 하나 만들고 딥 링킹 항목으로 고른다.
      const classes = await fixture.educationStore.listClassesByInstitution(INSTITUTION_ID);
      expect(classes).toHaveLength(1);
      const assignment = await fixture.educationStore.createAssignment({
        id: "assignment-1",
        classId: classes[0].id,
        title: "1주차 과제",
        week: 1,
        lessonId: null,
        dueDate: "",
        notes: "",
        status: "open",
        createdBy: result.userId,
      });
      const response = await fixture.service.createDeepLinkingResponse(result.userId, result.launchId, {
        contentItems: [
          {
            type: "ltiResourceLink",
            title: "1주차 과제",
            url: `https://toonstudio-api.example/api/education/lti/platforms/${platform.id}/login?assignment=${assignment.id}`,
          },
        ],
      });
      expect(response.returnUrl).toBe("https://canvas.example.edu/courses/7/deep_linking");
      const payloadPart = response.jwt.split(".")[1];
      const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as Record<string, unknown>;
      expect(payload["https://purl.imsglobal.org/spec/lti/claim/message_type"]).toBe("LtiDeepLinkingResponse");
      expect(payload["https://purl.imsglobal.org/spec/lti-dl/claim/data"]).toBe("round-trip-data");
      const items = payload["https://purl.imsglobal.org/spec/lti-dl/claim/content_items"] as unknown[];
      expect(items).toHaveLength(1);
    } finally {
      delete process.env.LTI_TOOL_BASE_URL;
      delete process.env.LTI_TOOL_PRIVATE_KEY;
    }
  });

  it("딥 링킹 항목 주소가 ToonStudio 로그인이 아니면 거절한다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    process.env.LTI_TOOL_BASE_URL = "https://toonstudio-api.example";
    process.env.LTI_TOOL_PRIVATE_KEY = Buffer.from(fixture.toolPrivateKeyPem, "utf8").toString("base64");
    try {
      const result = await deepLinkingLaunch(fixture, platform.id);
      await expect(
        fixture.service.createDeepLinkingResponse(result.userId, result.launchId, {
          contentItems: [{ type: "ltiResourceLink", title: "외부", url: "https://evil.example/x" }],
        }),
      ).rejects.toThrow("딥 링킹 항목 주소가 ToonStudio 로그인 주소가 아니에요.");
    } finally {
      delete process.env.LTI_TOOL_BASE_URL;
      delete process.env.LTI_TOOL_PRIVATE_KEY;
    }
  });

  it("딥 링킹을 시작하지 않은 사용자는 선택 화면을 볼 수 없다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const result = await deepLinkingLaunch(fixture, platform.id);
    await expect(
      fixture.service.getDeepLinkingLaunch("someone-else", result.launchId),
    ).rejects.toThrow("딥 링킹을 시작한 강사만 볼 수 있어요.");
  });
});

describe("AGS 점수 전송", () => {
  async function gradedSubmission(fixture: Fixture) {
    const platform = await registerPlatform(fixture);
    const teacherState = issueLtiState(platform.id);
    const teacher = await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, teacherState.nonce, {
        sub: "lms-teacher-1",
        email: "teacher@example.edu",
        "https://purl.imsglobal.org/spec/lti/claim/roles": [
          "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
        ],
      }),
      state: teacherState.state,
    });
    const studentState = issueLtiState(platform.id);
    const student = await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, studentState.nonce),
      state: studentState.state,
    });
    const submission = (await fixture.educationStore.findSubmission(student.assignmentId!, student.userId))!;
    await fixture.educationStore.updateSubmission(submission.id, { status: "submitted", contentRef: "작품 링크" });
    const grade = await fixture.educationStore.createGrade({
      id: "grade-1",
      submissionId: submission.id,
      graderId: teacher.userId,
      scores: {
        "direction-composition": 4,
        "perspective-anatomy": 4,
        "lineart-pressure": 4,
        "balloon-readability": 4,
        "finish-polish": 4,
      },
      totalScore: 20,
      grade: "A",
      feedback: "구도·마무리 좋아요.",
      gradedAt: new Date(),
    });
    return { platform, teacher, student, submission, grade };
  }

  it("채점 점수(20/25)를 LMS 만점 100 기준으로 보내고 80점을 기록한다", async () => {
    const fixture = await setupFixture();
    process.env.LTI_TOOL_PRIVATE_KEY = Buffer.from(fixture.toolPrivateKeyPem, "utf8").toString("base64");
    try {
      const { teacher, submission } = await gradedSubmission(fixture);
      const result = await fixture.service.postSubmissionScore(teacher.userId, submission.id);
      expect(result.scoreGiven).toBe(80);
      expect(result.scoreMaximum).toBe(100);
      expect(result.lineitemUrl).toBe(LINEITEM_URL);
      expect(fixture.agsPosts).toHaveLength(1);
      const posted = JSON.parse(fixture.agsPosts[0].body) as Record<string, unknown>;
      expect(posted).toMatchObject({
        userId: "lms-user-42",
        scoreGiven: 80,
        scoreMaximum: 100,
        activityProgress: "Completed",
        gradingProgress: "FullyGraded",
        comment: "구도·마무리 좋아요.",
      });
    } finally {
      delete process.env.LTI_TOOL_PRIVATE_KEY;
    }
  });

  it("채점되지 않은 제출은 보낼 수 없다", async () => {
    const fixture = await setupFixture();
    const platform = await registerPlatform(fixture);
    const teacherState = issueLtiState(platform.id);
    const teacher = await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, teacherState.nonce, {
        sub: "lms-teacher-1",
        email: "teacher@example.edu",
        "https://purl.imsglobal.org/spec/lti/claim/roles": [
          "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
        ],
      }),
      state: teacherState.state,
    });
    const studentState = issueLtiState(platform.id);
    const student = await fixture.service.completeLaunch({
      idToken: signedLaunchToken(fixture, studentState.nonce),
      state: studentState.state,
    });
    const submission = (await fixture.educationStore.findSubmission(student.assignmentId!, student.userId))!;
    await expect(fixture.service.postSubmissionScore(teacher.userId, submission.id)).rejects.toThrow(
      "아직 채점되지 않은 제출이에요.",
    );
  });

  it("학생은 점수를 보낼 수 없다", async () => {
    const fixture = await setupFixture();
    const { student, submission } = await gradedSubmission(fixture);
    await expect(fixture.service.postSubmissionScore(student.userId, submission.id)).rejects.toThrow(
      "강사 또는 기관 관리자만 할 수 있어요.",
    );
  });

  it("도구 키가 없으면 점수를 보낼 수 없다", async () => {
    const fixture = await setupFixture();
    delete process.env.LTI_TOOL_PRIVATE_KEY;
    const { teacher, submission } = await gradedSubmission(fixture);
    await expect(fixture.service.postSubmissionScore(teacher.userId, submission.id)).rejects.toThrow(
      "LTI 도구 키가 설정되지 않았어요.",
    );
  });
});

describe("도구 JWKS", () => {
  it("키가 없으면 null이다", async () => {
    const fixture = await setupFixture();
    delete process.env.LTI_TOOL_PRIVATE_KEY;
    expect(fixture.service.getToolJwks()).toBeNull();
  });

  it("키가 있으면 공개 JWKS를 돌려준다", async () => {
    const fixture = await setupFixture();
    process.env.LTI_TOOL_PRIVATE_KEY = Buffer.from(fixture.toolPrivateKeyPem, "utf8").toString("base64");
    try {
      const jwks = fixture.service.getToolJwks();
      expect(jwks?.keys).toHaveLength(1);
      expect(jwks?.keys[0]).toMatchObject({ kty: "RSA", alg: "RS256", use: "sig" });
    } finally {
      delete process.env.LTI_TOOL_PRIVATE_KEY;
    }
  });
});
