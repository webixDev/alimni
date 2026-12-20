CREATE TABLE IF NOT EXISTS teachers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  grade TEXT NOT NULL DEFAULT '',
  token TEXT NOT NULL UNIQUE,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS exams_teacher_idx ON exams (teacher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  student_phone TEXT NOT NULL DEFAULT '',
  answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  graded_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS submissions_exam_idx ON submissions (exam_id, submitted_at DESC);

ALTER TABLE teachers ADD COLUMN IF NOT EXISTS slug TEXT;
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS platform_name TEXT NOT NULL DEFAULT '';
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS tagline TEXT NOT NULL DEFAULT '';
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS brand_color TEXT NOT NULL DEFAULT '#0f766e';
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS logo_emoji TEXT NOT NULL DEFAULT '📘';
CREATE UNIQUE INDEX IF NOT EXISTS teachers_slug_key ON teachers (slug) WHERE slug IS NOT NULL;

-- ===== tenant services (the drag-and-drop builder writes here) =====
CREATE TABLE IF NOT EXISTS services (
  id         TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  enabled    BOOLEAN NOT NULL DEFAULT true,
  position   INT NOT NULL DEFAULT 0,
  title      TEXT NOT NULL DEFAULT '',
  config     JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (teacher_id, key)
);

-- ===== courses and lessons =====
CREATE TABLE IF NOT EXISTS courses (
  id          TEXT PRIMARY KEY,
  teacher_id  TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji       TEXT NOT NULL DEFAULT '📚',
  is_free     BOOLEAN NOT NULL DEFAULT true,
  price       NUMERIC(10,2) NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'published',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS courses_teacher_idx ON courses (teacher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lessons (
  id         TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  course_id  TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  video_url  TEXT NOT NULL DEFAULT '',
  position   INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lessons_course_idx ON lessons (course_id, position);

-- ===== announcements =====
CREATE TABLE IF NOT EXISTS announcements (
  id         TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS announcements_teacher_idx ON announcements (teacher_id, created_at DESC);

-- ===== service catalog with prices (prices live in the DB, not in the code) =====
CREATE TABLE IF NOT EXISTS service_catalog (
  key            TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  icon           TEXT NOT NULL DEFAULT '•',
  descr          TEXT NOT NULL DEFAULT '',
  price_monthly  NUMERIC(10,2) NOT NULL DEFAULT 0,
  included       BOOLEAN NOT NULL DEFAULT true,
  ready          BOOLEAN NOT NULL DEFAULT true,
  sort           INT NOT NULL DEFAULT 0
);
INSERT INTO service_catalog (key, title, icon, descr, price_monthly, included, ready, sort) VALUES
  ('online_exams','الامتحانات الأونلاين','📝','امتحان بلينك، تصحيح تلقائي، تقرير للفصل',0,true,true,1),
  ('ai_exam_generator','مولّد الأسئلة بالـAI','✨','ارفع المنهج أو اكتب الموضوع والـAI يجهّز الأسئلة',0,true,true,2),
  ('announcements','الإعلانات','📢','إعلان بيوصل لكل طلبة منصتك',0,true,true,3),
  ('courses','الكورسات والدروس','📚','كورسات بدروس وملفات يذاكر منها الطالب',99,false,true,4),
  ('ai_assistant','مساعد الطالب بالـAI','🤖','مساعد يجاوب الطلبة من موادك',149,false,false,5)
ON CONFLICT (key) DO NOTHING;

-- demo-mode record of the paid add-ons a teacher switched on (no money moves)
CREATE TABLE IF NOT EXISTS tenant_addons (
  teacher_id  TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  service_key TEXT NOT NULL REFERENCES service_catalog(key) ON DELETE CASCADE,
  price       NUMERIC(10,2) NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'demo_active',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (teacher_id, service_key)
);

-- demo payment records: the entitlement check reads these, the provider is swappable
CREATE TABLE IF NOT EXISTS service_payments (
  id          TEXT PRIMARY KEY,
  teacher_id  TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  service_key TEXT NOT NULL REFERENCES service_catalog(key) ON DELETE CASCADE,
  amount      NUMERIC(10,2) NOT NULL,
  currency    TEXT NOT NULL DEFAULT 'EGP',
  provider    TEXT NOT NULL DEFAULT 'demo',
  status      TEXT NOT NULL DEFAULT 'paid',
  period      TEXT NOT NULL DEFAULT 'monthly',
  reference   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_payments_teacher_idx ON service_payments (teacher_id, service_key, created_at DESC);

-- integrity signals recorded with a submission (tab switches / focus loss)
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS focus_lost_count INT NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS submitted_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

-- video lessons: provider + provider-specific reference (youtube id today, swappable later)
ALTER TABLE lessons ADD COLUMN IF NOT EXISTS video_provider TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN IF NOT EXISTS video_ref TEXT NOT NULL DEFAULT '';

-- platform cover (image + how it is framed)
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS cover_url TEXT NOT NULL DEFAULT '';
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS cover_settings JSONB NOT NULL DEFAULT '{"height":220,"position":"center"}'::jsonb;

-- ===== live sessions (phase 1: a scheduled session with an external join link) =====
CREATE TABLE IF NOT EXISTS live_sessions (
  id           TEXT PRIMARY KEY,
  teacher_id   TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  starts_at    TIMESTAMPTZ NOT NULL,
  duration_min INT NOT NULL DEFAULT 60,
  provider     TEXT NOT NULL DEFAULT 'link',   -- link | youtube | zoom | meet | livekit (later)
  join_url     TEXT NOT NULL DEFAULT '',
  provider_ref TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'scheduled', -- scheduled | live | ended | canceled
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_sessions_teacher_idx ON live_sessions (teacher_id, starts_at DESC);

CREATE TABLE IF NOT EXISTS session_attendance (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  teacher_id   TEXT NOT NULL,
  student_name TEXT NOT NULL,
  student_phone TEXT NOT NULL DEFAULT '',
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_attendance_idx ON session_attendance (session_id, joined_at DESC);

-- live sessions is a service like any other (shows in the builder, can be priced later)
INSERT INTO service_catalog (key, title, icon, descr, price_monthly, included, ready, sort) VALUES
  ('live_sessions','الحصص المباشرة','🎥','حصة بموعد ولينك، والطالب يدخل بضغطة والحضور بيتسجل',0,true,true,5)
ON CONFLICT (key) DO NOTHING;

-- ===== handouts (ملازم) generated from a course, reviewed before printing =====
CREATE TABLE IF NOT EXISTS handouts (
  id          TEXT PRIMARY KEY,
  teacher_id  TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  course_id   TEXT REFERENCES courses(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT '',
  subtitle    TEXT NOT NULL DEFAULT '',
  content     JSONB NOT NULL DEFAULT '{}'::jsonb,
  status      TEXT NOT NULL DEFAULT 'draft',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS handouts_teacher_idx ON handouts (teacher_id, created_at DESC);

INSERT INTO service_catalog (key, title, icon, descr, price_monthly, included, ready, sort) VALUES
  ('handout_generator','مولّد الملازم','📄','ملزمة مرتبة من دروس كورس، بخريطة ذهنية لكل درس، جاهزة للطبع',79,false,true,6)
ON CONFLICT (key) DO NOTHING;

-- super admin
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'teacher';

-- ===== student result links + student roster =====
-- every submission gets an unguessable result link the student can come back to
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS result_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS submissions_result_token_key ON submissions (result_token) WHERE result_token IS NOT NULL;

-- teacher decides whether the student sees which answers were right/wrong
ALTER TABLE exams ADD COLUMN IF NOT EXISTS show_answers BOOLEAN NOT NULL DEFAULT true;

-- the teacher's roster, so a student exists before he ever submits an exam
CREATE TABLE IF NOT EXISTS students (
  id          TEXT PRIMARY KEY,
  teacher_id  TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS students_tenant_phone_key ON students (teacher_id, phone) WHERE phone <> '';
CREATE INDEX IF NOT EXISTS students_teacher_idx ON students (teacher_id, created_at DESC);

-- ===== funnel: a platform starts as a draft until the admin activates it =====
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS activation_requests (
  id          TEXT PRIMARY KEY,
  teacher_id  TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  note        TEXT NOT NULL DEFAULT '',
  amount      NUMERIC(10,2) NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'pending',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS activation_requests_status_idx ON activation_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS activation_requests_teacher_idx ON activation_requests (teacher_id, created_at DESC);
