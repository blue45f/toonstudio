-- ============================================================================
-- ToonStudio Greenfield Hybrid Storage Architecture
-- Canonical Authority DDL: PostgreSQL 18 + pgvectorscale (StreamingDiskANN)
-- ============================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS vectorscale CASCADE;

-- 1. Monotonic Time-Ordered UUID Generator (RFC 9562 48-bit Epoch ms Prefix)
CREATE OR REPLACE FUNCTION studio_time_ordered_uuid()
RETURNS uuid LANGUAGE plpgsql VOLATILE PARALLEL SAFE AS $$
DECLARE
  epoch_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000.0)::bigint;
  composed_bytes bytea;
BEGIN
  composed_bytes := decode(lpad(to_hex(epoch_ms), 12, '0'), 'hex') || gen_random_bytes(10);
  composed_bytes := set_byte(composed_bytes, 6, (get_byte(composed_bytes, 6) & 15) | 112);
  composed_bytes := set_byte(composed_bytes, 8, (get_byte(composed_bytes, 8) & 63) | 128);
  RETURN encode(composed_bytes, 'hex')::uuid;
END;
$$;

-- 2. Session Context Helpers for Multi-Tenant & Discipline Scope RLS
CREATE OR REPLACE FUNCTION studio_current_tenant_org_id()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_tenant_org_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION studio_current_member_id()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_member_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION studio_current_role()
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.current_studio_role', true), ''), 'viewer');
$$;

-- 3. Korean Eojeol + Character Bigram Lexical Tokenizer (tsvector / tsquery)
CREATE OR REPLACE FUNCTION studio_korean_eojeol_bigram_tokens(p_input text)
RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  cleaned text := regexp_replace(lower(COALESCE(p_input, '')), '[^0-9a-z가-힣\s]+', ' ', 'g');
  word_token text;
  char_len integer;
  idx integer;
  acc text[] := '{}';
BEGIN
  FOREACH word_token IN ARRAY regexp_split_to_array(btrim(cleaned), '\s+') LOOP
    IF word_token <> '' THEN
      acc := array_append(acc, word_token);
      char_len := char_length(word_token);
      IF char_len >= 2 THEN
        FOR idx IN 1..(char_len - 1) LOOP
          acc := array_append(acc, substr(word_token, idx, 2));
        END LOOP;
      END IF;
    END IF;
  END LOOP;
  RETURN array_to_string(acc, ' ');
END;
$$;

CREATE OR REPLACE FUNCTION studio_build_korean_tsquery(p_query text)
RETURNS tsquery LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  token_stream text := studio_korean_eojeol_bigram_tokens(p_query);
  distinct_tokens text[];
BEGIN
  IF btrim(token_stream) = '' THEN
    RETURN to_tsquery('simple', '');
  END IF;
  SELECT array_agg(DISTINCT tok) INTO distinct_tokens
    FROM unnest(regexp_split_to_array(token_stream, '\s+')) AS tok WHERE tok <> '';
  RETURN to_tsquery('simple', array_to_string(distinct_tokens, ' | '));
END;
$$;

-- 4. Canonical Works & Copy-on-Write Memory Branches (O(1) Fork & Atomic Merge)
CREATE TABLE studio_works (
  work_id uuid PRIMARY KEY DEFAULT studio_time_ordered_uuid(),
  tenant_org_id uuid NOT NULL,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  title text NOT NULL CHECK (char_length(btrim(title)) > 0),
  default_locale text NOT NULL DEFAULT 'ko-KR',
  distribution_mode text NOT NULL DEFAULT 'creator_draft'
    CHECK (distribution_mode IN ('internal_preview', 'creator_draft', 'commercial_release')),
  canonical_branch_id uuid,
  created_by_member_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_studio_works_tenant_updated ON studio_works (tenant_org_id, updated_at DESC);

CREATE TABLE studio_memory_branches (
  branch_id uuid PRIMARY KEY DEFAULT studio_time_ordered_uuid(),
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  branch_name text NOT NULL CHECK (branch_name ~ '^[a-z0-9][a-z0-9/_-]{1,62}$'),
  branch_kind text NOT NULL CHECK (branch_kind IN ('canonical_main', 'director_experiment', 'agent_sandbox')),
  parent_branch_id uuid REFERENCES studio_memory_branches(branch_id) ON DELETE RESTRICT,
  fork_snapshot_seq bigint NOT NULL DEFAULT 0 CHECK (fork_snapshot_seq >= 0),
  head_commit_seq bigint NOT NULL DEFAULT 0 CHECK (head_commit_seq >= fork_snapshot_seq),
  branch_state text NOT NULL DEFAULT 'active' CHECK (branch_state IN ('active', 'merged', 'archived')),
  merged_into_branch_id uuid REFERENCES studio_memory_branches(branch_id) ON DELETE SET NULL,
  merged_at timestamptz,
  created_by_member_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_id, branch_name),
  CHECK (parent_branch_id IS DISTINCT FROM branch_id)
);
CREATE INDEX idx_studio_memory_branches_work_state ON studio_memory_branches (work_id, branch_state, head_commit_seq DESC);
CREATE INDEX idx_studio_memory_branches_parent ON studio_memory_branches (parent_branch_id);
CREATE INDEX idx_studio_memory_branches_tenant ON studio_memory_branches (tenant_org_id, work_id);

ALTER TABLE studio_works
  ADD CONSTRAINT fk_studio_works_canonical_branch
  FOREIGN KEY (canonical_branch_id) REFERENCES studio_memory_branches(branch_id)
  DEFERRABLE INITIALLY DEFERRED;

-- 5. Discipline Role Write Policies (Row-Level Scope Locks)
CREATE TABLE studio_role_write_policies (
  policy_id uuid PRIMARY KEY DEFAULT studio_time_ordered_uuid(),
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  branch_id uuid REFERENCES studio_memory_branches(branch_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  member_id uuid NOT NULL,
  studio_role text NOT NULL CHECK (studio_role IN (
    'chief_director', 'story_writer', 'line_artist', 'colorist',
    'bg3d_artist', 'letterer', 'producer_legal', 'ai_copilot'
  )),
  allowed_scopes text[] NOT NULL CHECK (
    cardinality(allowed_scopes) > 0 AND allowed_scopes <@ ARRAY[
      'story_script', 'line_art', 'coloring_shading',
      'bg3d_layout', 'lettering_sfx', 'editorial_master'
    ]::text[]
  ),
  episode_min integer NOT NULL DEFAULT 1 CHECK (episode_min > 0),
  episode_max integer NOT NULL DEFAULT 999999 CHECK (episode_max >= episode_min),
  scope_locked boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  granted_by_member_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_studio_role_policies_rls_lookup ON studio_role_write_policies (tenant_org_id, work_id, member_id, scope_locked);
CREATE INDEX idx_studio_role_policies_branch ON studio_role_write_policies (branch_id);

-- 6. Episode & Cut Authority Table + StreamingDiskANN SBQ Index
CREATE TABLE studio_cuts (
  cut_id uuid PRIMARY KEY DEFAULT studio_time_ordered_uuid(),
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES studio_memory_branches(branch_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  origin_cut_id uuid REFERENCES studio_cuts(cut_id) ON DELETE SET NULL,
  episode_number integer NOT NULL CHECK (episode_number > 0),
  cut_order integer NOT NULL CHECK (cut_order >= 0),
  cut_slot_key text GENERATED ALWAYS AS ('ep' || episode_number::text || ':cut' || cut_order::text) STORED,
  commit_seq bigint NOT NULL CHECK (commit_seq >= 0),
  tombstone boolean NOT NULL DEFAULT false,
  active_discipline_scope text NOT NULL CHECK (active_discipline_scope IN (
    'story_script', 'line_art', 'coloring_shading',
    'bg3d_layout', 'lettering_sfx', 'editorial_master'
  )),
  dialogue_ko text NOT NULL DEFAULT '',
  narration_ko text NOT NULL DEFAULT '',
  director_stage_note text NOT NULL DEFAULT '',
  emotion_tags text[] NOT NULL DEFAULT '{}',
  korean_lexical_tsv tsvector NOT NULL DEFAULT ''::tsvector,
  semantic_embedding halfvec(1024) NOT NULL,
  lancedb_object_key text NOT NULL,
  visual_siglip_digest text NOT NULL,
  bg3d_sh27_digest text NOT NULL,
  updated_by_member_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, episode_number, cut_order, commit_seq)
);
CREATE INDEX idx_studio_cuts_branch_slot_commit ON studio_cuts (branch_id, episode_number, cut_order, commit_seq DESC);
CREATE INDEX idx_studio_cuts_work_tenant ON studio_cuts (tenant_org_id, work_id, updated_at DESC);
CREATE INDEX idx_studio_cuts_origin ON studio_cuts (origin_cut_id);
CREATE INDEX idx_studio_cuts_korean_lexical_gin ON studio_cuts USING gin (korean_lexical_tsv);
CREATE INDEX idx_studio_cuts_dialogue_trgm_gin ON studio_cuts USING gin (dialogue_ko gin_trgm_ops);

CREATE INDEX idx_studio_cuts_semantic_diskann_sbq
  ON studio_cuts USING diskann (semantic_embedding vector_cosine_ops)
  WITH (
    storage_layout = 'memory_optimized',
    num_neighbors = 50,
    search_list_size = 100,
    max_alpha = 1.2,
    num_dimensions = 1024,
    num_bits_per_dimension = 2
  );

ALTER TABLE studio_cuts ENABLE ROW LEVEL SECURITY;

CREATE POLICY pol_studio_cuts_tenant_read ON studio_cuts
  FOR SELECT USING (tenant_org_id = studio_current_tenant_org_id());

CREATE POLICY pol_studio_cuts_discipline_write ON studio_cuts
  FOR ALL
  USING (tenant_org_id = studio_current_tenant_org_id())
  WITH CHECK (
    tenant_org_id = studio_current_tenant_org_id()
    AND EXISTS (
      SELECT 1 FROM studio_role_write_policies p
       WHERE p.tenant_org_id = studio_cuts.tenant_org_id
         AND p.work_id = studio_cuts.work_id
         AND (p.branch_id IS NULL OR p.branch_id = studio_cuts.branch_id)
         AND p.member_id = studio_current_member_id()
         AND p.scope_locked = false
         AND (p.expires_at IS NULL OR p.expires_at > now())
         AND studio_cuts.episode_number BETWEEN p.episode_min AND p.episode_max
         AND studio_cuts.active_discipline_scope = ANY(p.allowed_scopes)
    )
  );

CREATE OR REPLACE FUNCTION studio_refresh_cut_korean_tsv()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.korean_lexical_tsv :=
    setweight(to_tsvector('simple', studio_korean_eojeol_bigram_tokens(NEW.dialogue_ko)), 'A') ||
    setweight(to_tsvector('simple', studio_korean_eojeol_bigram_tokens(NEW.narration_ko)), 'B') ||
    setweight(to_tsvector('simple', studio_korean_eojeol_bigram_tokens(array_to_string(NEW.emotion_tags, ' '))), 'B') ||
    setweight(to_tsvector('simple', studio_korean_eojeol_bigram_tokens(NEW.director_stage_note)), 'C');
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_studio_cuts_korean_tsv
  BEFORE INSERT OR UPDATE OF dialogue_ko, narration_ko, emotion_tags, director_stage_note
  ON studio_cuts FOR EACH ROW EXECUTE FUNCTION studio_refresh_cut_korean_tsv();

-- 7. Character & Worldbuilding 1-Hop Knowledge Graph + StreamingDiskANN SQ8 Index
CREATE TABLE studio_lore_entities (
  entity_id uuid PRIMARY KEY DEFAULT studio_time_ordered_uuid(),
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  entity_kind text NOT NULL CHECK (entity_kind IN ('character', 'faction', 'location', 'artifact', 'world_rule')),
  canonical_name text NOT NULL,
  aliases text[] NOT NULL DEFAULT '{}',
  lore_summary_ko text NOT NULL DEFAULT '',
  lore_embedding halfvec(1024) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_id, canonical_name)
);
CREATE INDEX idx_studio_lore_entities_work ON studio_lore_entities (tenant_org_id, work_id, entity_kind);

CREATE INDEX idx_studio_lore_entities_diskann_sq8
  ON studio_lore_entities USING diskann (lore_embedding vector_cosine_ops)
  WITH (
    storage_layout = 'memory_optimized',
    num_neighbors = 32,
    search_list_size = 75,
    max_alpha = 1.2,
    num_dimensions = 1024,
    num_bits_per_dimension = 8
  );

CREATE TABLE studio_lore_edges (
  edge_id uuid PRIMARY KEY DEFAULT studio_time_ordered_uuid(),
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  source_entity_id uuid NOT NULL REFERENCES studio_lore_entities(entity_id) ON DELETE CASCADE,
  target_entity_id uuid NOT NULL REFERENCES studio_lore_entities(entity_id) ON DELETE CASCADE,
  relation_type text NOT NULL CHECK (char_length(btrim(relation_type)) > 0),
  edge_weight real NOT NULL DEFAULT 1.0 CHECK (edge_weight > 0.0 AND edge_weight <= 5.0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_entity_id <> target_entity_id),
  UNIQUE (work_id, source_entity_id, target_entity_id, relation_type)
);
CREATE INDEX idx_studio_lore_edges_source ON studio_lore_edges (work_id, source_entity_id);
CREATE INDEX idx_studio_lore_edges_target ON studio_lore_edges (work_id, target_entity_id);

CREATE TABLE studio_cut_entity_mentions (
  cut_id uuid NOT NULL REFERENCES studio_cuts(cut_id) ON DELETE CASCADE,
  entity_id uuid NOT NULL REFERENCES studio_lore_entities(entity_id) ON DELETE CASCADE,
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  mention_salience real NOT NULL DEFAULT 1.0 CHECK (mention_salience > 0.0 AND mention_salience <= 3.0),
  PRIMARY KEY (cut_id, entity_id)
);
CREATE INDEX idx_studio_cut_mentions_entity ON studio_cut_entity_mentions (work_id, entity_id, cut_id);

-- 8. Rights & License BOM Ledger (Hard DB Block on NC / GPL Commercial Export)
CREATE TABLE studio_rights_bom_entries (
  bom_entry_id uuid PRIMARY KEY DEFAULT studio_time_ordered_uuid(),
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  cut_id uuid REFERENCES studio_cuts(cut_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  asset_kind text NOT NULL CHECK (asset_kind IN (
    'brush_stamp', 'font_typeface', 'bg3d_glb_mesh', 'vrm_character',
    'audio_tts_voice', 'shader_material', 'reference_texture'
  )),
  asset_uri text NOT NULL CHECK (char_length(btrim(asset_uri)) > 0),
  spdx_license_code text NOT NULL CHECK (char_length(btrim(spdx_license_code)) > 0),
  license_family text NOT NULL CHECK (license_family IN (
    'permissive', 'commercial_cleared', 'non_commercial_nc', 'copyleft_gpl', 'proprietary_unverified'
  )),
  target_distribution_mode text NOT NULL CHECK (
    target_distribution_mode IN ('internal_preview', 'creator_draft', 'commercial_release')
  ),
  commercial_clearance_verified boolean NOT NULL DEFAULT false,
  provenance_digest_sha256 text NOT NULL CHECK (provenance_digest_sha256 ~ '^[0-9a-f]{64}$'),
  registered_by_member_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_rights_bom_spdx_family_alignment CHECK (
    (spdx_license_code !~* '(^|[-_])NC([-_]|$)' OR license_family = 'non_commercial_nc')
    AND (spdx_license_code !~* '(^|[-_])(A?GPL)([-_]|$)' OR license_family = 'copyleft_gpl')
  ),
  CONSTRAINT chk_rights_bom_commercial_block CHECK (
    NOT (
      target_distribution_mode = 'commercial_release'
      AND (
        license_family IN ('non_commercial_nc', 'copyleft_gpl', 'proprietary_unverified')
        OR commercial_clearance_verified = false
      )
    )
  )
);
CREATE INDEX idx_studio_rights_bom_work_family ON studio_rights_bom_entries (work_id, license_family, commercial_clearance_verified);
CREATE INDEX idx_studio_rights_bom_cut ON studio_rights_bom_entries (cut_id);
CREATE INDEX idx_studio_rights_bom_tenant ON studio_rights_bom_entries (tenant_org_id, work_id);

CREATE OR REPLACE FUNCTION studio_enforce_commercial_rights_bom()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_mode text;
BEGIN
  SELECT distribution_mode INTO parent_mode FROM studio_works WHERE work_id = NEW.work_id;
  IF (parent_mode = 'commercial_release' OR NEW.target_distribution_mode = 'commercial_release') AND (
    NEW.license_family IN ('non_commercial_nc', 'copyleft_gpl', 'proprietary_unverified')
    OR NEW.spdx_license_code ~* '(^|[-_])(NC|A?GPL)([-_]|$)'
    OR NEW.commercial_clearance_verified = false
  ) THEN
    RAISE EXCEPTION 'RIGHTS_BOM_COMMERCIAL_CONFLICT: % (%) on % blocked',
      NEW.spdx_license_code, NEW.license_family, NEW.asset_uri USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_commercial_rights_bom
  BEFORE INSERT OR UPDATE ON studio_rights_bom_entries
  FOR EACH ROW EXECUTE FUNCTION studio_enforce_commercial_rights_bom();

CREATE OR REPLACE FUNCTION studio_guard_work_commercial_promotion()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  bad_spdx text;
  bad_uri text;
BEGIN
  IF NEW.distribution_mode = 'commercial_release' THEN
    SELECT spdx_license_code, asset_uri INTO bad_spdx, bad_uri
      FROM studio_rights_bom_entries
     WHERE work_id = NEW.work_id
       AND (
         license_family IN ('non_commercial_nc', 'copyleft_gpl', 'proprietary_unverified')
         OR spdx_license_code ~* '(^|[-_])(NC|A?GPL)([-_]|$)'
         OR commercial_clearance_verified = false
       )
     LIMIT 1;
    IF bad_spdx IS NOT NULL THEN
      RAISE EXCEPTION 'WORK_COMMERCIAL_PROMOTION_BLOCKED: % (%)', bad_uri, bad_spdx USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_work_commercial_promotion
  BEFORE UPDATE OF distribution_mode ON studio_works
  FOR EACH ROW EXECUTE FUNCTION studio_guard_work_commercial_promotion();

-- 9. Transactional Outbox & Lakehouse Watermark Ledger (Zero-Loss Ordered CDC)
CREATE TABLE studio_multimodal_outbox (
  outbox_seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE DEFAULT studio_time_ordered_uuid(),
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES studio_memory_branches(branch_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  cut_id uuid NOT NULL,
  episode_number integer NOT NULL,
  cut_order integer NOT NULL,
  commit_seq bigint NOT NULL,
  operation_kind text NOT NULL CHECK (operation_kind IN ('upsert_cut', 'tombstone_cut', 'branch_merge')),
  lancedb_object_key text NOT NULL,
  payload_jsonb jsonb NOT NULL,
  relay_state text NOT NULL DEFAULT 'pending' CHECK (relay_state IN ('pending', 'dispatched', 'acked')),
  lancedb_manifest_revision bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  acked_at timestamptz
);
CREATE INDEX idx_studio_outbox_branch_seq ON studio_multimodal_outbox (work_id, branch_id, outbox_seq ASC);
CREATE INDEX idx_studio_outbox_pending_relay ON studio_multimodal_outbox (relay_state, outbox_seq ASC) WHERE relay_state <> 'acked';
CREATE INDEX idx_studio_outbox_tenant ON studio_multimodal_outbox (tenant_org_id, work_id);

CREATE TABLE studio_lakehouse_sync_watermarks (
  work_id uuid NOT NULL REFERENCES studio_works(work_id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES studio_memory_branches(branch_id) ON DELETE CASCADE,
  tenant_org_id uuid NOT NULL,
  committed_outbox_seq bigint NOT NULL DEFAULT 0 CHECK (committed_outbox_seq >= 0),
  lancedb_indexed_seq bigint NOT NULL DEFAULT 0 CHECK (lancedb_indexed_seq >= 0 AND lancedb_indexed_seq <= committed_outbox_seq),
  lancedb_manifest_revision bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (work_id, branch_id)
);

CREATE OR REPLACE FUNCTION studio_emit_cut_multimodal_outbox()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  emitted_seq bigint;
  op_kind text := CASE WHEN NEW.tombstone THEN 'tombstone_cut' ELSE 'upsert_cut' END;
BEGIN
  INSERT INTO studio_multimodal_outbox (
    work_id, branch_id, tenant_org_id, cut_id, episode_number, cut_order,
    commit_seq, operation_kind, lancedb_object_key, payload_jsonb
  ) VALUES (
    NEW.work_id, NEW.branch_id, NEW.tenant_org_id, NEW.cut_id, NEW.episode_number, NEW.cut_order,
    NEW.commit_seq, op_kind, NEW.lancedb_object_key,
    jsonb_build_object(
      'cutId', NEW.cut_id,
      'episodeNumber', NEW.episode_number,
      'cutOrder', NEW.cut_order,
      'commitSeq', NEW.commit_seq,
      'tombstone', NEW.tombstone,
      'activeDisciplineScope', NEW.active_discipline_scope,
      'dialogueKo', NEW.dialogue_ko,
      'narrationKo', NEW.narration_ko,
      'directorStageNote', NEW.director_stage_note,
      'emotionTags', NEW.emotion_tags,
      'lancedbObjectKey', NEW.lancedb_object_key,
      'visualSiglipDigest', NEW.visual_siglip_digest,
      'bg3dSh27Digest', NEW.bg3d_sh27_digest
    )
  ) RETURNING outbox_seq INTO emitted_seq;

  INSERT INTO studio_lakehouse_sync_watermarks (
    work_id, branch_id, tenant_org_id, committed_outbox_seq, lancedb_indexed_seq
  ) VALUES (NEW.work_id, NEW.branch_id, NEW.tenant_org_id, emitted_seq, 0)
  ON CONFLICT (work_id, branch_id) DO UPDATE SET
    committed_outbox_seq = GREATEST(studio_lakehouse_sync_watermarks.committed_outbox_seq, EXCLUDED.committed_outbox_seq),
    updated_at = now();

  UPDATE studio_memory_branches
     SET head_commit_seq = GREATEST(head_commit_seq, NEW.commit_seq)
   WHERE branch_id = NEW.branch_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_emit_cut_multimodal_outbox
  AFTER INSERT OR UPDATE ON studio_cuts
  FOR EACH ROW EXECUTE FUNCTION studio_emit_cut_multimodal_outbox();

-- 10. O(1) Copy-on-Write Branch Fork & Conflict-Checked Atomic Merge
CREATE OR REPLACE FUNCTION studio_fork_memory_branch(
  p_work_id uuid, p_source_branch_id uuid, p_new_branch_name text, p_branch_kind text, p_member_id uuid
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  parent_rec studio_memory_branches%ROWTYPE;
  created_branch_id uuid;
BEGIN
  SELECT * INTO parent_rec FROM studio_memory_branches
   WHERE branch_id = p_source_branch_id AND work_id = p_work_id AND branch_state = 'active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SOURCE_BRANCH_NOT_ACTIVE: %', p_source_branch_id;
  END IF;
  INSERT INTO studio_memory_branches (
    work_id, tenant_org_id, branch_name, branch_kind, parent_branch_id,
    fork_snapshot_seq, head_commit_seq, created_by_member_id
  ) VALUES (
    p_work_id, parent_rec.tenant_org_id, p_new_branch_name, p_branch_kind, p_source_branch_id,
    parent_rec.head_commit_seq, parent_rec.head_commit_seq, p_member_id
  ) RETURNING branch_id INTO created_branch_id;
  RETURN created_branch_id;
END;
$$;

CREATE OR REPLACE FUNCTION studio_merge_memory_branch(
  p_source_branch_id uuid, p_target_branch_id uuid, p_member_id uuid
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  src_rec studio_memory_branches%ROWTYPE;
  tgt_rec studio_memory_branches%ROWTYPE;
  conflict_slot text;
  merged_commit_seq bigint;
BEGIN
  SELECT * INTO src_rec FROM studio_memory_branches WHERE branch_id = p_source_branch_id FOR UPDATE;
  SELECT * INTO tgt_rec FROM studio_memory_branches WHERE branch_id = p_target_branch_id FOR UPDATE;
  IF src_rec.branch_state <> 'active' OR tgt_rec.branch_state <> 'active' OR src_rec.work_id <> tgt_rec.work_id THEN
    RAISE EXCEPTION 'BRANCH_MERGE_INVALID_STATE_OR_WORK';
  END IF;
  SELECT s.cut_slot_key INTO conflict_slot
    FROM studio_cuts s
    JOIN studio_cuts t ON t.branch_id = p_target_branch_id
     AND t.episode_number = s.episode_number AND t.cut_order = s.cut_order
     AND t.commit_seq > src_rec.fork_snapshot_seq
   WHERE s.branch_id = p_source_branch_id AND s.commit_seq > src_rec.fork_snapshot_seq
   LIMIT 1;
  IF conflict_slot IS NOT NULL THEN
    RAISE EXCEPTION 'BRANCH_MERGE_SLOT_CONFLICT: %', conflict_slot USING ERRCODE = '40001';
  END IF;

  merged_commit_seq := GREATEST(tgt_rec.head_commit_seq, src_rec.head_commit_seq) + 1;
  INSERT INTO studio_cuts (
    work_id, branch_id, tenant_org_id, origin_cut_id, episode_number, cut_order, commit_seq,
    tombstone, active_discipline_scope, dialogue_ko, narration_ko, director_stage_note,
    emotion_tags, semantic_embedding, lancedb_object_key, visual_siglip_digest, bg3d_sh27_digest, updated_by_member_id
  )
  SELECT
    s.work_id, p_target_branch_id, s.tenant_org_id, s.cut_id, s.episode_number, s.cut_order, merged_commit_seq,
    s.tombstone, s.active_discipline_scope, s.dialogue_ko, s.narration_ko, s.director_stage_note,
    s.emotion_tags, s.semantic_embedding, s.lancedb_object_key, s.visual_siglip_digest, s.bg3d_sh27_digest, p_member_id
  FROM (
    SELECT DISTINCT ON (episode_number, cut_order) *
      FROM studio_cuts WHERE branch_id = p_source_branch_id AND commit_seq > src_rec.fork_snapshot_seq
     ORDER BY episode_number, cut_order, commit_seq DESC
  ) s;

  UPDATE studio_memory_branches
     SET branch_state = 'merged', merged_into_branch_id = p_target_branch_id, merged_at = now()
   WHERE branch_id = p_source_branch_id;
  UPDATE studio_memory_branches SET head_commit_seq = merged_commit_seq WHERE branch_id = p_target_branch_id;
  RETURN merged_commit_seq;
END;
$$;

-- 11. Hybrid RRF SQL Function (StreamingDiskANN + Korean BM25/tsvector + 1-Hop Graph)
CREATE OR REPLACE FUNCTION studio_query_hybrid_rrf(
  p_work_id uuid,
  p_branch_id uuid,
  p_query_text text,
  p_query_embedding halfvec(1024),
  p_seed_entity_ids uuid[] DEFAULT '{}',
  p_rrf_k integer DEFAULT 60,
  p_graph_boost_weight double precision DEFAULT 0.18,
  p_limit integer DEFAULT 20
)
RETURNS TABLE (
  cut_id uuid, episode_number integer, cut_order integer, commit_seq bigint,
  dialogue_ko text, lancedb_object_key text, rrf_total_score double precision,
  vector_rrf_score double precision, lexical_rrf_score double precision,
  graph_1hop_boost_score double precision, cosine_similarity double precision,
  matched_relations text[]
) LANGUAGE sql STABLE PARALLEL SAFE AS $$
  WITH RECURSIVE branch_lineage AS (
    SELECT b.branch_id, b.parent_branch_id, b.fork_snapshot_seq, b.head_commit_seq AS ceiling_seq, 0 AS depth
      FROM studio_memory_branches b WHERE b.branch_id = p_branch_id AND b.work_id = p_work_id
    UNION ALL
    SELECT pb.branch_id, pb.parent_branch_id, pb.fork_snapshot_seq, cl.fork_snapshot_seq, cl.depth + 1
      FROM studio_memory_branches pb JOIN branch_lineage cl ON cl.parent_branch_id = pb.branch_id
     WHERE cl.depth < 16
  ),
  active_cuts AS (
    SELECT * FROM (
      SELECT DISTINCT ON (c.episode_number, c.cut_order)
        c.cut_id, c.episode_number, c.cut_order, c.commit_seq, c.tombstone,
        c.dialogue_ko, c.korean_lexical_tsv, c.semantic_embedding, c.lancedb_object_key
      FROM studio_cuts c
      JOIN branch_lineage bl ON bl.branch_id = c.branch_id AND c.commit_seq <= bl.ceiling_seq
      WHERE c.work_id = p_work_id
      ORDER BY c.episode_number, c.cut_order, bl.depth ASC, c.commit_seq DESC
    ) resolved WHERE resolved.tombstone = false
  ),
  vector_ranked AS (
    SELECT
      ac.cut_id,
      1.0 - (ac.semantic_embedding <=> p_query_embedding) AS cos_sim,
      row_number() OVER (ORDER BY ac.semantic_embedding <=> p_query_embedding ASC) AS v_rank
    FROM active_cuts ac
    ORDER BY ac.semantic_embedding <=> p_query_embedding ASC
    LIMIT GREATEST(p_limit * 4, 64)
  ),
  lexical_ranked AS (
    SELECT
      ac.cut_id,
      row_number() OVER (
        ORDER BY ts_rank_cd(ac.korean_lexical_tsv, studio_build_korean_tsquery(p_query_text)) DESC
      ) AS l_rank
    FROM active_cuts ac
    WHERE btrim(p_query_text) <> ''
      AND ac.korean_lexical_tsv @@ studio_build_korean_tsquery(p_query_text)
    LIMIT GREATEST(p_limit * 4, 64)
  ),
  graph_1hop AS (
    SELECT
      cm.cut_id,
      SUM(cm.mention_salience * COALESCE(le.edge_weight, 1.0)) AS raw_boost,
      array_agg(DISTINCT COALESCE(le.relation_type, 'direct_seed')) AS rels
    FROM studio_cut_entity_mentions cm
    LEFT JOIN studio_lore_edges le
      ON le.work_id = p_work_id
     AND (
       (le.source_entity_id = ANY(p_seed_entity_ids) AND le.target_entity_id = cm.entity_id)
       OR (le.target_entity_id = ANY(p_seed_entity_ids) AND le.source_entity_id = cm.entity_id)
     )
    WHERE cm.work_id = p_work_id
      AND (cm.entity_id = ANY(p_seed_entity_ids) OR le.edge_id IS NOT NULL)
    GROUP BY cm.cut_id
  )
  SELECT
    ac.cut_id,
    ac.episode_number,
    ac.cut_order,
    ac.commit_seq,
    ac.dialogue_ko,
    ac.lancedb_object_key,
    COALESCE(1.0 / (p_rrf_k + vr.v_rank), 0.0)
      + COALESCE(1.0 / (p_rrf_k + lr.l_rank), 0.0)
      + COALESCE(p_graph_boost_weight * LEAST(1.0, g.raw_boost / 3.0), 0.0) AS rrf_total_score,
    COALESCE(1.0 / (p_rrf_k + vr.v_rank), 0.0) AS vector_rrf_score,
    COALESCE(1.0 / (p_rrf_k + lr.l_rank), 0.0) AS lexical_rrf_score,
    COALESCE(p_graph_boost_weight * LEAST(1.0, g.raw_boost / 3.0), 0.0) AS graph_1hop_boost_score,
    COALESCE(vr.cos_sim, 0.0) AS cosine_similarity,
    COALESCE(g.rels, '{}'::text[]) AS matched_relations
  FROM active_cuts ac
  LEFT JOIN vector_ranked vr ON vr.cut_id = ac.cut_id
  LEFT JOIN lexical_ranked lr ON lr.cut_id = ac.cut_id
  LEFT JOIN graph_1hop g ON g.cut_id = ac.cut_id
  WHERE vr.cut_id IS NOT NULL OR lr.cut_id IS NOT NULL OR g.cut_id IS NOT NULL
  ORDER BY rrf_total_score DESC, ac.episode_number ASC, ac.cut_order ASC
  LIMIT p_limit;
$$;

COMMIT;
