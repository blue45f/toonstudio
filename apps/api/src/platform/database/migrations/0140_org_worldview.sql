-- 조직 소유 세계관·캐릭터 시트·작품별 권한·소재 배치(0140).
-- 지금까지 공유 세계관은 브라우저 안에만 저장됐고, 스토리 바이블은 작품 하나
-- 단위였으며, 소재 배치는 서버 저장이 없었다. 이 마이그레이션은 네 가지를
-- 조직 소유로 서버에 둔다. 추가형만 포함한다: 기존 테이블·값 변경 없음.
-- 번호: 0136은 main에 2개(#3068 팀 구독·#3079 장애 알림), 0137(팀 구독)·
-- 0138(휴지통)·0139(청크 업로드)도 이미 쓰여 다음 빈 번호는 0140이다.
-- 이 브랜치의 매니페스트는 0135까지라 리베이스 전까지는 연속성 검사가
-- 실패한다(0136~0139가 이 브랜치에 없음). 리베이스 때 main의 0136~0139와
-- 합쳐지면 연속성이 회복된다.
BEGIN;
CREATE TABLE IF NOT EXISTS org_worldview (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES production_organization(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 60),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 1000),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_by text NOT NULL REFERENCES "user"(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS org_worldview_organization ON org_worldview(organization_id, created_at DESC, id);

CREATE TABLE IF NOT EXISTS org_worldview_character (
  id text PRIMARY KEY,
  worldview_id text NOT NULL REFERENCES org_worldview(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  role_title text NOT NULL DEFAULT '' CHECK (char_length(role_title) <= 60),
  faction text NOT NULL DEFAULT '' CHECK (char_length(faction) <= 60),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_by text NOT NULL REFERENCES "user"(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS org_worldview_character_worldview ON org_worldview_character(worldview_id, created_at, id);

-- 작품별 권한. 작품은 creator_work를 가리키고, 권한은 읽기·편집·승인 중 하나다.
-- 작품이 삭제되면 연결도 사라진다. 조직 소속이 작품 접근권을 새로 만들지는
-- 않으며, 이 연결은 세계관에 대한 권한만 정한다.
CREATE TABLE IF NOT EXISTS org_worldview_work_link (
  worldview_id text NOT NULL REFERENCES org_worldview(id) ON DELETE CASCADE,
  work_id text NOT NULL REFERENCES creator_work(id) ON DELETE CASCADE,
  permission text NOT NULL CHECK (permission IN ('read','edit','approve')),
  linked_by text NOT NULL REFERENCES "user"(id),
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (worldview_id, work_id)
);
CREATE INDEX IF NOT EXISTS org_worldview_work_link_work ON org_worldview_work_link(work_id, worldview_id);

-- 변경 내역. 세계관이 바뀔 때마다 한 행을 남겨 연결된 작품에 "무엇이
-- 바뀌었는지"를 알린다. 승인(approve) 권한이 change-approved로 승인 여부를 남긴다.
CREATE TABLE IF NOT EXISTS org_worldview_change (
  id text PRIMARY KEY,
  worldview_id text NOT NULL REFERENCES org_worldview(id) ON DELETE CASCADE,
  actor_user_id text NOT NULL REFERENCES "user"(id),
  action text NOT NULL CHECK (action IN ('worldview-created','worldview-updated','character-added','character-updated','character-removed','work-linked','work-unlinked','work-permission-changed','change-approved','member-access-revoked')),
  summary text NOT NULL CHECK (char_length(btrim(summary)) BETWEEN 1 AND 300),
  approved_by text REFERENCES "user"(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS org_worldview_change_worldview ON org_worldview_change(worldview_id, created_at DESC, id);

-- 공용 라이브러리 소재 배치의 서버 저장. 판정 규칙의 정본은 contracts의
-- production-shared-library다(가시성·게시·관리 판정 함수). 이 테이블은 그
-- 배치를 서버에 두는 자리일 뿐, 규칙을 새로 정하지 않는다.
-- 배치 불변식(scope별 필수 식별자)은 서버 리포지토리가 같은 계약 함수로 검사한다.
CREATE TABLE IF NOT EXISTS shared_library_placement (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('asset','brush','template')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  scope text NOT NULL CHECK (scope IN ('personal','work','team','organization','market')),
  owner_user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  work_id text REFERENCES creator_work(id) ON DELETE CASCADE,
  workspace_id text REFERENCES production_team_workspace(id) ON DELETE CASCADE,
  organization_id text REFERENCES production_organization(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shared_library_placement_owner ON shared_library_placement(owner_user_id, updated_at DESC, id);
CREATE INDEX IF NOT EXISTS shared_library_placement_organization ON shared_library_placement(organization_id, updated_at DESC, id);
CREATE INDEX IF NOT EXISTS shared_library_placement_workspace ON shared_library_placement(workspace_id, updated_at DESC, id);
CREATE INDEX IF NOT EXISTS shared_library_placement_work ON shared_library_placement(work_id, updated_at DESC, id);
COMMIT;
