-- علمني SaaS — schema v2 (multi-tenant)
-- Convention: every tenant-owned table carries tenant_id; parents expose UNIQUE(id, tenant_id)
-- so children can hold composite FKs and the database itself refuses cross-tenant links.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============ identity ============
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  email         TEXT UNIQUE,
  phone         TEXT UNIQUE,
  password_hash TEXT,
  name          TEXT NOT NULL DEFAULT '',
  role          TEXT NOT NULL CHECK (role IN ('super_admin','teacher','student')),
  avatar_url    TEXT,
  locale        TEXT NOT NULL DEFAULT 'ar',
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  ip         TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id, expires_at DESC);

-- ============ tenants (one per teacher platform) ============
CREATE TABLE IF NOT EXISTS tenants (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  owner_user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  slug            TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  tagline         TEXT NOT NULL DEFAULT '',
  specialization  TEXT NOT NULL DEFAULT '',
  logo_url        TEXT,
  logo_emoji      TEXT NOT NULL DEFAULT '📘',
  brand_color     TEXT NOT NULL DEFAULT '#0f766e',
  accent_color    TEXT NOT NULL DEFAULT '#14b8a6',
  template        TEXT NOT NULL DEFAULT 'classic',
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','restricted','disabled')),
  settings        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id)
);
CREATE INDEX IF NOT EXISTS tenants_owner_idx ON tenants (owner_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS tenants_slug_lower_key ON tenants (lower(slug));

CREATE TABLE IF NOT EXISTS tenant_members (
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('owner','assistant','student')),
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','removed')),
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS tenant_members_user_idx ON tenant_members (user_id, role);

-- ============ plans / subscriptions / payments (demo until a gateway is connected) ============
CREATE TABLE IF NOT EXISTS plans (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  price_month   NUMERIC(10,2) NOT NULL DEFAULT 0,
  price_year    NUMERIC(10,2) NOT NULL DEFAULT 0,
  currency      TEXT NOT NULL DEFAULT 'EGP',
  trial_days    INT NOT NULL DEFAULT 14,
  limits        JSONB NOT NULL DEFAULT '{"students":50,"courses":3,"exams":10,"ai_calls":100}'::jsonb,
  features      JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  sort          INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id           TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id             TEXT NOT NULL REFERENCES plans(id),
  status              TEXT NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing','active','past_due','canceled','expired')),
  period              TEXT NOT NULL DEFAULT 'monthly' CHECK (period IN ('monthly','annual')),
  started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  trial_ends_at       TIMESTAMPTZ,
  current_period_end  TIMESTAMPTZ,
  canceled_at         TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_open ON subscriptions (tenant_id) WHERE status IN ('trialing','active','past_due');

CREATE TABLE IF NOT EXISTS payments (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subscription_id TEXT REFERENCES subscriptions(id) ON DELETE SET NULL,
  amount          NUMERIC(10,2) NOT NULL,
  currency        TEXT NOT NULL DEFAULT 'EGP',
  provider        TEXT NOT NULL DEFAULT 'demo',
  status          TEXT NOT NULL DEFAULT 'demo' CHECK (status IN ('demo','pending','paid','failed','refunded')),
  reference       TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============ builder: services (functional modules) + pages ============
CREATE TABLE IF NOT EXISTS tenant_services (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  service_key TEXT NOT NULL,            -- ai_exam_generator | online_exams | courses | ...
  enabled     BOOLEAN NOT NULL DEFAULT false,
  position    INT NOT NULL DEFAULT 0,
  config      JSONB NOT NULL DEFAULT '{}'::jsonb,
  title       TEXT NOT NULL DEFAULT '',
  UNIQUE (tenant_id, service_key)
);

CREATE TABLE IF NOT EXISTS tenant_pages (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,             -- home | about | courses | contact
  title      TEXT NOT NULL DEFAULT '',
  blocks     JSONB NOT NULL DEFAULT '[]'::jsonb,
  published  BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key)
);

-- ============ content ============
CREATE TABLE IF NOT EXISTS resources (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  filename     TEXT NOT NULL,
  mime_type    TEXT NOT NULL,
  byte_size    BIGINT NOT NULL DEFAULT 0,
  storage      TEXT NOT NULL DEFAULT 'db' CHECK (storage IN ('db','object')),
  data         BYTEA,                    -- storage='db' (demo). object storage keeps bytes elsewhere.
  external_url TEXT,
  extracted_text TEXT,                   -- AI grounding source
  uploaded_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resources_tenant_idx ON resources (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS courses (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  objectives  JSONB NOT NULL DEFAULT '[]'::jsonb,
  cover_url   TEXT,
  price       NUMERIC(10,2) NOT NULL DEFAULT 0,
  is_free     BOOLEAN NOT NULL DEFAULT true,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id)
);

CREATE TABLE IF NOT EXISTS course_sections (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id  TEXT NOT NULL,
  course_id  TEXT NOT NULL,
  title      TEXT NOT NULL,
  position   INT NOT NULL DEFAULT 0,
  UNIQUE (id, tenant_id),
  FOREIGN KEY (course_id, tenant_id) REFERENCES courses(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS lessons (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id   TEXT NOT NULL,
  course_id   TEXT NOT NULL,
  section_id  TEXT,
  title       TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'text' CHECK (type IN ('video','pdf','text','quiz')),
  body        TEXT NOT NULL DEFAULT '',
  video_url   TEXT,
  resource_id TEXT,
  position    INT NOT NULL DEFAULT 0,
  is_free     BOOLEAN NOT NULL DEFAULT false,
  published   BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (id, tenant_id),
  FOREIGN KEY (course_id, tenant_id) REFERENCES courses(id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (section_id, tenant_id) REFERENCES course_sections(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  tenant_id  TEXT NOT NULL,
  lesson_id  TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (lesson_id, user_id),
  FOREIGN KEY (lesson_id, tenant_id) REFERENCES lessons(id, tenant_id) ON DELETE CASCADE
);

-- ============ question bank + exams ============
CREATE TABLE IF NOT EXISTS questions (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject       TEXT NOT NULL DEFAULT '',
  topic         TEXT NOT NULL DEFAULT '',
  type          TEXT NOT NULL CHECK (type IN ('mcq','true_false','short','essay','matching')),
  text          TEXT NOT NULL,
  options       JSONB NOT NULL DEFAULT '[]'::jsonb,
  correct       JSONB,
  model_answer  TEXT,
  rubric        JSONB,
  difficulty    TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  source        TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ai','import')),
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id)
);
CREATE INDEX IF NOT EXISTS questions_tenant_idx ON questions (tenant_id, subject, created_at DESC);

CREATE TABLE IF NOT EXISTS exams (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  subject      TEXT NOT NULL DEFAULT '',
  grade        TEXT NOT NULL DEFAULT '',
  token        TEXT NOT NULL UNIQUE,
  duration_min INT,
  total_points NUMERIC(8,2) NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','closed')),
  settings     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  UNIQUE (id, tenant_id)
);
CREATE INDEX IF NOT EXISTS exams_tenant_idx ON exams (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS exam_questions (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id   TEXT NOT NULL,
  exam_id     TEXT NOT NULL,
  question_id TEXT NOT NULL,
  position    INT NOT NULL DEFAULT 0,
  points      NUMERIC(6,2) NOT NULL DEFAULT 1,
  UNIQUE (exam_id, position),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (exam_id, tenant_id) REFERENCES exams(id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (question_id, tenant_id) REFERENCES questions(id, tenant_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS attempts (
  id             TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id      TEXT NOT NULL,
  exam_id        TEXT NOT NULL,
  student_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  student_name   TEXT NOT NULL,
  student_phone  TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','submitted','graded','published')),
  score          NUMERIC(8,2),
  max_score      NUMERIC(8,2),
  started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at   TIMESTAMPTZ,
  graded_at      TIMESTAMPTZ,
  graded_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  ip             TEXT,
  user_agent     TEXT,
  UNIQUE (id, tenant_id),
  FOREIGN KEY (exam_id, tenant_id) REFERENCES exams(id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS attempts_exam_idx ON attempts (exam_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS answers (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id        TEXT NOT NULL,
  attempt_id       TEXT NOT NULL,
  exam_question_id TEXT NOT NULL,
  response         JSONB NOT NULL DEFAULT 'null'::jsonb,
  auto_score       NUMERIC(6,2),
  final_score      NUMERIC(6,2),
  ai_feedback      TEXT,
  ai_confidence    NUMERIC(4,3),
  needs_review     BOOLEAN NOT NULL DEFAULT false,
  overridden_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  overridden_at    TIMESTAMPTZ,
  UNIQUE (attempt_id, exam_question_id),
  FOREIGN KEY (attempt_id, tenant_id) REFERENCES attempts(id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (exam_question_id, tenant_id) REFERENCES exam_questions(id, tenant_id) ON DELETE CASCADE
);

-- ============ assignments ============
CREATE TABLE IF NOT EXISTS assignments (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  course_id   TEXT,
  title       TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  due_at      TIMESTAMPTZ,
  max_score   NUMERIC(6,2) NOT NULL DEFAULT 10,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id)
);

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id     TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
  student_name  TEXT NOT NULL,
  student_phone TEXT NOT NULL DEFAULT '',
  text_body     TEXT NOT NULL DEFAULT '',
  resource_id   TEXT,
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  score         NUMERIC(6,2),
  feedback      TEXT,
  graded_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (assignment_id, tenant_id) REFERENCES assignments(id, tenant_id) ON DELETE CASCADE
);

-- ============ platform operations ============
CREATE TABLE IF NOT EXISTS ai_usage (
  id             TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id      TEXT REFERENCES tenants(id) ON DELETE CASCADE,
  user_id        TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind           TEXT NOT NULL,   -- exam_gen | grading | student_assistant | teacher_assistant
  model          TEXT NOT NULL DEFAULT '',
  input_tokens   INT NOT NULL DEFAULT 0,
  output_tokens  INT NOT NULL DEFAULT 0,
  cost_estimate  NUMERIC(10,4) NOT NULL DEFAULT 0,
  ok             BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_tenant_idx ON ai_usage (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS activity_log (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id     TEXT REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action        TEXT NOT NULL,
  entity        TEXT NOT NULL DEFAULT '',
  entity_id     TEXT,
  meta          JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip            TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_tenant_idx ON activity_log (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id  TEXT REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,  -- NULL = all tenant members
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL DEFAULT 'info',
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_requests (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id  TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  subject    TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============ isolation: defence in depth with row level security ============
-- The app sets SET LOCAL app.tenant_id per request inside a transaction; a query that
-- forgets its tenant filter returns nothing instead of another teacher's rows.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['courses','course_sections','lessons','lesson_progress','questions','exams',
                           'exam_questions','attempts','answers','assignments','assignment_submissions',
                           'resources','tenant_services','tenant_pages','ai_usage','activity_log','notifications']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    -- FORCE also applies the policy to the table owner (the connection role we use on Neon),
    -- so isolation does not depend on remembering a tenant filter in the app layer.
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (tenant_id = current_setting('app.tenant_id', true))
      WITH CHECK (tenant_id = current_setting('app.tenant_id', true))$p$, t);
  END LOOP;
END $$;
