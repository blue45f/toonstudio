-- Core Web Vitals 실측 샘플 저장 테이블(public.traffic_web_vital)의 정식 배포 스키마.
-- 기존 보조 스키마(apps/api/src/modules/traffic-analytics/traffic-web-vital.schema.sql)의
-- PostgreSQL 정의와 동일한 컬럼·기본키·인덱스를 보존한다.
-- lcp_ms·cls·inp_ms·country_code는 관측 불가·미확인 값을 NULL로 구분하기 위해 nullable을 유지한다.
-- 재실행은 기존 데이터와 인덱스를 유지하며 파괴적 DDL·백필을 포함하지 않는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.traffic_web_vital (
  id uuid PRIMARY KEY,
  occurred_at timestamptz NOT NULL,
  visitor_hash text NOT NULL,
  session_hash text NOT NULL,
  path text NOT NULL,
  lcp_ms integer,
  cls numeric(8, 4),
  inp_ms integer,
  country_code text,
  device_type text NOT NULL,
  browser text NOT NULL,
  os text NOT NULL
);
CREATE INDEX IF NOT EXISTS traffic_web_vital_occurred_at_idx
  ON public.traffic_web_vital (occurred_at);
CREATE INDEX IF NOT EXISTS traffic_web_vital_path_occurred_at_idx
  ON public.traffic_web_vital (path, occurred_at);

REVOKE ALL ON TABLE public.traffic_web_vital FROM PUBLIC;

COMMIT;
