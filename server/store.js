import crypto from 'node:crypto';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pool;

export function newId() {
  return crypto.randomBytes(12).toString('hex');
}

export async function getPool() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL غير مضبوط');
  pool = new pg.Pool({
    connectionString,
    ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
    max: 5
  });
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  // Cold starts can apply the schema from several lambdas at once; a lock keeps
  // the DDL from deadlocking against itself.
  const lock = await pool.connect();
  try {
    await lock.query('SELECT pg_advisory_lock(918273645)');
    await lock.query(sql);
  } finally {
    await lock.query('SELECT pg_advisory_unlock(918273645)').catch(() => {});
    lock.release();
  }
  return pool;
}

export async function q(text, params) {
  const p = await getPool();
  return p.query(text, params);
}

/* teachers */

export async function createTeacher({ name, email, passwordHash }) {
  const id = newId();
  const { rows } = await q(
    `INSERT INTO teachers (id, name, email, password_hash, status) VALUES ($1,$2,$3,$4,'draft')
     RETURNING id, name, email, status`,
    [id, name, email, passwordHash]
  );
  return rows[0];
}

/* ---------------- activation (draft -> live) ---------------- */

export async function createActivationRequest(teacherId, { note = '', amount = 0 } = {}) {
  const pending = await q(
    "SELECT id FROM activation_requests WHERE teacher_id=$1 AND status='pending' ORDER BY created_at DESC LIMIT 1",
    [teacherId]
  );
  if (pending.rows[0]) return { id: pending.rows[0].id, already: true };
  const id = newId();
  await q(
    'INSERT INTO activation_requests (id, teacher_id, note, amount) VALUES ($1,$2,$3,$4)',
    [id, teacherId, String(note).slice(0, 500), Number(amount) || 0]
  );
  return { id, already: false };
}

export async function listActivationRequests({ status = 'pending' } = {}) {
  const { rows } = await q(
    `SELECT r.*, t.name AS teacher_name, t.email AS teacher_email, t.slug, t.platform_name, t.brand_color
     FROM activation_requests r JOIN teachers t ON t.id = r.teacher_id
     WHERE ($1 = 'all' OR r.status = $1)
     ORDER BY r.created_at DESC LIMIT 200`,
    [status]
  );
  return rows;
}

export async function myActivationState(teacherId) {
  const { rows } = await q(
    'SELECT * FROM activation_requests WHERE teacher_id=$1 ORDER BY created_at DESC LIMIT 1',
    [teacherId]
  );
  return rows[0] || null;
}

export async function decideActivationRequest(id, { approve, adminNote = '' }) {
  const { rows } = await q('SELECT * FROM activation_requests WHERE id=$1', [id]);
  const req = rows[0];
  if (!req) return null;
  const status = approve ? 'approved' : 'rejected';
  await q(
    `UPDATE activation_requests
        SET status=$2, decided_at=now(),
            note = CASE WHEN $3 = '' THEN note ELSE note || E'\\n' || $3 END
      WHERE id=$1`,
    [id, status, String(adminNote || '').slice(0, 500)]
  );
  if (approve) {
    await q("UPDATE teachers SET status='published', activated_at=now() WHERE id=$1", [req.teacher_id]);
  }
  return { id, status, teacherId: req.teacher_id };
}

export async function setTeacherStatus(teacherId, status) {
  await q(
    `UPDATE teachers
        SET status=$2,
            activated_at = CASE WHEN $2 = 'published' THEN now() ELSE activated_at END
      WHERE id=$1`,
    [teacherId, status]
  );
}

export async function findTeacherBySlug(slug) {
  const { rows } = await q('SELECT * FROM teachers WHERE slug = $1', [String(slug || '').toLowerCase()]);
  return rows[0] || null;
}

export async function setBranding(teacherId, { slug, platformName, tagline, brandColor, logoEmoji, coverUrl, coverSettings }) {
  const { rows } = await q(
    `UPDATE teachers SET slug=$2, platform_name=$3, tagline=$4, brand_color=$5, logo_emoji=$6,
            cover_url=COALESCE($7, cover_url), cover_settings=COALESCE($8::jsonb, cover_settings)
      WHERE id=$1
      RETURNING id, name, email, slug, platform_name, tagline, brand_color, logo_emoji, cover_url, cover_settings`,
    [teacherId, slug, platformName, tagline, brandColor, logoEmoji,
     coverUrl === undefined ? null : coverUrl,
     coverSettings ? JSON.stringify(coverSettings) : null]
  );
  return rows[0] || null;
}

export async function publicExamsFor(teacherId) {
  const { rows } = await q(
    `SELECT id, title, subject, grade, token, questions FROM exams WHERE teacher_id=$1 ORDER BY created_at DESC LIMIT 50`,
    [teacherId]
  );
  return rows.map((r) => ({
    title: r.title,
    subject: r.subject,
    grade: r.grade,
    token: r.token,
    questions: (r.questions || []).length
  }));
}

export async function findTeacherByEmail(email) {
  const { rows } = await q('SELECT * FROM teachers WHERE email = $1', [email]);
  return rows[0] || null;
}

export async function findTeacherById(id) {
  const { rows } = await q(
    'SELECT id, name, email, slug, platform_name, tagline, brand_color, logo_emoji, role, status, activated_at, cover_url, cover_settings, created_at FROM teachers WHERE id = $1',
    [id]
  );
  return rows[0] || null;
}

/* exams */

export async function createExam({ teacherId, title, subject, grade, questions, token }) {
  const id = newId();
  const { rows } = await q(
    `INSERT INTO exams (id, teacher_id, title, subject, grade, token, questions)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *`,
    [id, teacherId, title, subject, grade, token, JSON.stringify(questions)]
  );
  return shapeExam(rows[0]);
}

export async function listExams(teacherId) {
  const { rows } = await q(
    `SELECT e.id, e.title, e.subject, e.grade, e.token, e.created_at,
            (SELECT count(*) FROM submissions s WHERE s.exam_id = e.id)::int AS submissions
       FROM exams e WHERE e.teacher_id = $1 ORDER BY e.created_at DESC LIMIT 100`,
    [teacherId]
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    subject: r.subject,
    grade: r.grade,
    token: r.token,
    createdAt: r.created_at,
    submissions: r.submissions
  }));
}

export async function getExam(id, teacherId) {
  const { rows } = await q('SELECT * FROM exams WHERE id = $1 AND teacher_id = $2', [id, teacherId]);
  return rows[0] ? shapeExam(rows[0]) : null;
}

export async function getExamByToken(token) {
  const { rows } = await q('SELECT * FROM exams WHERE token = $1', [token]);
  return rows[0] ? shapeExam(rows[0]) : null;
}

export async function updateExam(id, teacherId, { title, subject, grade, questions, showAnswers }) {
  const { rowCount } = await q(
    `UPDATE exams SET title=$3, subject=$4, grade=$5, questions=$6::jsonb,
            show_answers = coalesce($7, show_answers), updated_at=now()
      WHERE id=$1 AND teacher_id=$2`,
    [id, teacherId, title, subject, grade, JSON.stringify(questions), typeof showAnswers === 'boolean' ? showAnswers : null]
  );
  return rowCount > 0;
}

export async function setExamShowAnswers(id, teacherId, showAnswers) {
  const { rowCount } = await q('UPDATE exams SET show_answers=$3, updated_at=now() WHERE id=$1 AND teacher_id=$2',
    [id, teacherId, !!showAnswers]);
  return rowCount > 0;
}

export async function deleteExam(id, teacherId) {
  await q('DELETE FROM exams WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
}

/* submissions */

// Accepts a YouTube link, youtu.be link, embed link or a bare video id and keeps
// only the provider-neutral pair (provider, ref) so another provider can be added later.
export function parseVideoRef(input) {
  const raw = String(input || '').trim();
  if (!raw) return { provider: '', ref: '' };
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([A-Za-z0-9_-]{6,20})/,
    /(?:youtu\.be\/)([A-Za-z0-9_-]{6,20})/,
    /(?:youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{6,20}))/,
    /(?:youtube\.com\/shorts\/([A-Za-z0-9_-]{6,20}))/
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m) return { provider: 'youtube', ref: m[1] };
  }
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return { provider: 'youtube', ref: raw };
  return { provider: 'url', ref: raw.slice(0, 500) };
}

export async function createSubmission({ examId, teacherId, studentName, studentPhone, answers, focusLost = 0, meta = {} }) {
  const id = newId();
  // 128-bit link the student keeps: the only way back to this submission's result
  const resultToken = crypto.randomBytes(16).toString('hex');
  await q(
    `INSERT INTO submissions (id, exam_id, teacher_id, student_name, student_phone, answers, focus_lost_count, submitted_meta, result_token)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::jsonb,$9)`,
    [id, examId, teacherId, studentName, studentPhone, JSON.stringify(answers), Number(focusLost) || 0, JSON.stringify(meta || {}), resultToken]
  );
  // the roster learns about the student the first time he submits
  if (studentPhone) await upsertStudent(teacherId, studentName, studentPhone);
  return { id, resultToken };
}

/* ---------------- students (roster) ---------------- */

const phoneKey = (v) => String(v || '').replace(/[^0-9]/g, '');

export async function upsertStudent(teacherId, name, phone) {
  const key = phoneKey(phone);
  if (!key) return null;
  const { rows } = await q(
    `INSERT INTO students (id, teacher_id, name, phone) VALUES ($1,$2,$3,$4)
     ON CONFLICT (teacher_id, phone) WHERE phone <> '' DO UPDATE SET name = EXCLUDED.name
     RETURNING *`,
    [newId(), teacherId, String(name || '').slice(0, 80), key]
  );
  return rows[0] || null;
}

export async function listStudents(teacherId) {
  const { rows } = await q(
    `SELECT st.id, st.name, st.phone, st.created_at,
            count(s.id)::int AS submissions,
            coalesce(round(avg(CASE WHEN s.id IS NULL THEN NULL ELSE
              (SELECT coalesce(sum((a->>'score')::numeric),0) FROM jsonb_array_elements(s.answers) a)
            END), 1), 0) AS avg_score,
            max(s.submitted_at) AS last_at
     FROM students st
     LEFT JOIN submissions s
       ON s.teacher_id = st.teacher_id AND regexp_replace(s.student_phone,'[^0-9]','','g') = st.phone
     WHERE st.teacher_id = $1
     GROUP BY st.id
     ORDER BY st.created_at DESC`,
    [teacherId]
  );
  return rows;
}

export async function getStudentHistory(teacherId, studentId) {
  const { rows: st } = await q('SELECT * FROM students WHERE id=$1 AND teacher_id=$2', [studentId, teacherId]);
  if (!st[0]) return null;
  const student = st[0];
  const { rows } = await q(
    `SELECT s.id, s.answers, s.submitted_at, s.graded_at, e.id AS exam_id, e.title, e.questions, e.show_answers
     FROM submissions s JOIN exams e ON e.id = s.exam_id
     WHERE s.teacher_id = $1 AND regexp_replace(s.student_phone,'[^0-9]','','g') = $2
     ORDER BY s.submitted_at DESC LIMIT 100`,
    [teacherId, student.phone]
  );
  return { student, submissions: rows };
}

export async function importStudents(teacherId, rows) {
  let added = 0;
  for (const row of rows) {
    const { rowCount } = await q(
      `INSERT INTO students (id, teacher_id, name, phone) VALUES ($1,$2,$3,$4)
       ON CONFLICT (teacher_id, phone) WHERE phone <> ''
       DO UPDATE SET name = EXCLUDED.name`,
      [newId(), teacherId, row.name, row.phone]
    );
    added += rowCount || 0;
  }
  return added;
}

/* ---------------- student result links ---------------- */

export async function getResultByToken(token) {
  const { rows } = await q(
    `SELECT s.id, s.student_name, s.student_phone, s.answers, s.submitted_at, s.graded_at,
            e.id AS exam_id, e.title, e.subject, e.grade, e.questions, e.show_answers,
            t.platform_name, t.slug, t.brand_color, t.logo_emoji
     FROM submissions s
     JOIN exams e ON e.id = s.exam_id
     JOIN teachers t ON t.id = s.teacher_id
     WHERE s.result_token = $1`,
    [String(token || '')]
  );
  return rows[0] || null;
}

export async function listResultsForStudent({ slug, phone, name }) {
  const key = phoneKey(phone);
  if (!key || !String(name || '').trim()) return [];
  const { rows } = await q(
    `SELECT s.id, s.result_token, s.student_name, s.answers, s.submitted_at, s.graded_at,
            e.id AS exam_id, e.title, e.subject, e.questions
     FROM submissions s
     JOIN exams e ON e.id = s.exam_id
     JOIN teachers t ON t.id = s.teacher_id
     WHERE t.slug = $1
       AND regexp_replace(s.student_phone,'[^0-9]','','g') = $2
       AND lower(btrim(s.student_name)) = lower(btrim($3))
     ORDER BY s.submitted_at DESC LIMIT 50`,
    [String(slug || '').toLowerCase(), key, String(name).trim()]
  );
  return rows;
}

export async function listSubmissions(examId) {
  const { rows } = await q('SELECT * FROM submissions WHERE exam_id=$1 ORDER BY submitted_at DESC', [examId]);
  return rows.map(shapeSubmission);
}

export async function getSubmission(id, teacherId) {
  const { rows } = await q('SELECT * FROM submissions WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rows[0] ? shapeSubmission(rows[0]) : null;
}

export async function saveAnswers(id, answers) {
  await q('UPDATE submissions SET answers=$2::jsonb, graded_at=now() WHERE id=$1', [id, JSON.stringify(answers)]);
}

function shapeExam(row) {
  return {
    id: row.id,
    _id: row.id,
    teacherId: row.teacher_id,
    title: row.title,
    subject: row.subject,
    grade: row.grade,
    token: row.token,
    questions: row.questions,
    showAnswers: row.show_answers !== false,
    createdAt: row.created_at
  };
}

function shapeSubmission(row) {
  return {
    id: row.id,
    _id: row.id,
    examId: row.exam_id,
    teacherId: row.teacher_id,
    studentName: row.student_name,
    studentPhone: row.student_phone,
    resultToken: row.result_token || null,
    answers: row.answers,
    focusLost: row.focus_lost_count || 0,
    meta: row.submitted_meta || {},
    submittedAt: row.submitted_at,
    gradedAt: row.graded_at
  };
}

/* ---------------- services (builder) ---------------- */

// Prices come from the service_catalog table; this is only the seed order / safety list.
export const SERVICE_CATALOG = [
  { key: 'online_exams', title: 'الامتحانات الأونلاين', icon: '📝', desc: 'امتحان بلينك، تصحيح تلقائي، تقرير للفصل', ready: true },
  { key: 'ai_exam_generator', title: 'مولّد الأسئلة بالـAI', icon: '✨', desc: 'ارفع المنهج أو اكتب الموضوع والـAI يجهّز الأسئلة', ready: true },
  { key: 'announcements', title: 'الإعلانات', icon: '📢', desc: 'إعلان بيوصل لكل طلبة منصتك', ready: true },
  { key: 'courses', title: 'الكورسات والدروس', icon: '📚', desc: 'كورسات بدروس وملفات يذاكر منها الطالب', ready: true },
  { key: 'live_sessions', title: 'الحصص المباشرة', icon: '🎥', desc: 'حصة بموعد ولينك، والطالب يدخل بضغطة والحضور بيتسجل', ready: true },
  { key: 'handout_generator', title: 'مولّد الملازم', icon: '📄', desc: 'ملزمة مرتبة من دروس كورس، بخريطة ذهنية لكل درس', ready: true },
  { key: 'ai_assistant', title: 'مساعد الطالب بالـAI', icon: '🤖', desc: 'مساعد يجاوب الطلبة من موادك', ready: false }
];

export async function catalog() {
  const { rows } = await q('SELECT key, title, icon, descr, price_monthly, included, ready FROM service_catalog ORDER BY sort ASC');
  return rows.map((r) => ({
    key: r.key,
    title: r.title,
    icon: r.icon,
    desc: r.descr,
    price: Number(r.price_monthly),
    included: r.included,
    ready: r.ready
  }));
}

export async function addonTotal(teacherId) {
  const { rows } = await q(
    `SELECT COALESCE(sum(a.price),0)::numeric AS total, COALESCE(array_agg(a.service_key), '{}') AS keys
       FROM tenant_addons a WHERE a.teacher_id=$1 AND a.status='demo_active'`,
    [teacherId]
  );
  return { total: Number(rows[0].total), keys: rows[0].keys || [] };
}

export async function ensureServices(teacherId) {
  const existing = await q('SELECT key, enabled, position, title FROM services WHERE teacher_id=$1', [teacherId]);
  const have = new Set(existing.rows.map((r) => r.key));
  const cat = new Map((await catalog()).map((c) => [c.key, c]));
  let pos = existing.rows.length;
  for (const svc of SERVICE_CATALOG) {
    if (have.has(svc.key)) continue;
    const meta = cat.get(svc.key) || {};
    // a paid add-on starts switched off: nothing is on before it is paid for
    const startOn = !!meta.ready && meta.included !== false;
    await q(
      'INSERT INTO services (id, teacher_id, key, enabled, position, title) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (teacher_id, key) DO NOTHING',
      [newId(), teacherId, svc.key, startOn, pos++, svc.title]
    );
  }
  return listServices(teacherId);
}

export async function listServices(teacherId) {
  const { rows } = await q(
    'SELECT key, enabled, position, title, config FROM services WHERE teacher_id=$1 ORDER BY position ASC, key ASC',
    [teacherId]
  );
  return rows;
}

export async function saveServices(teacherId, items) {
  const cat = await catalog();
  const byKey = new Map(cat.map((c) => [c.key, c]));
  let pos = 0;
  for (const item of items) {
    const meta = byKey.get(item.key);
    if (!meta) continue;
    const enabled = meta.ready ? !!item.enabled : false;
    const title = String(item.title || '').trim().slice(0, 60);
    // entitlement is enforced here, not in the UI, and before anything is written:
    // a paid service can only be on while an active paid record exists for it.
    if (enabled && !meta.included && meta.price > 0) {
      const ok = await hasEntitlement(teacherId, item.key);
      if (!ok) {
        const err = new Error('الخدمة دي مدفوعة — لازم تفعيلها بدفع الأول');
        err.code = 'PAYMENT_REQUIRED';
        err.status = 402;
        err.service = item.key;
        throw err;
      }
    }
    await q(
      `UPDATE services SET enabled=$3, position=$4, title=COALESCE(NULLIF($5,''), title)
        WHERE teacher_id=$1 AND key=$2`,
      [teacherId, item.key, enabled, pos++, title]
    );
    if (!enabled) {
      await q('DELETE FROM tenant_addons WHERE teacher_id=$1 AND service_key=$2', [teacherId, item.key]);
    }
  }
  return listServices(teacherId);
}

/* ---------------- courses ---------------- */

export async function listCourses(teacherId) {
  const { rows } = await q(
    `SELECT c.*, (SELECT count(*)::int FROM lessons l WHERE l.course_id=c.id) AS lessons
       FROM courses c WHERE c.teacher_id=$1 ORDER BY c.created_at DESC`,
    [teacherId]
  );
  return rows;
}

export async function createCourse(teacherId, { title, description, emoji, isFree, price }) {
  const id = newId();
  const { rows } = await q(
    `INSERT INTO courses (id, teacher_id, title, description, emoji, is_free, price)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [id, teacherId, title, description, emoji || '📚', isFree !== false, Number(price) || 0]
  );
  return rows[0];
}

export async function updateCourse(teacherId, id, patch) {
  const { rows } = await q(
    `UPDATE courses SET title=COALESCE($3,title), description=COALESCE($4,description),
            emoji=COALESCE($5,emoji), is_free=COALESCE($6,is_free), price=COALESCE($7,price)
      WHERE id=$1 AND teacher_id=$2 RETURNING *`,
    [id, teacherId, patch.title ?? null, patch.description ?? null, patch.emoji ?? null,
     typeof patch.isFree === 'boolean' ? patch.isFree : null,
     patch.price != null ? Number(patch.price) : null]
  );
  return rows[0] || null;
}

export async function deleteCourse(teacherId, id) {
  const { rowCount } = await q('DELETE FROM courses WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rowCount > 0;
}

export async function getCourseWithLessons(teacherId, id) {
  const { rows } = await q('SELECT * FROM courses WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  if (!rows[0]) return null;
  const lessons = await q('SELECT * FROM lessons WHERE course_id=$1 AND teacher_id=$2 ORDER BY position ASC, created_at ASC', [id, teacherId]);
  return { ...rows[0], lessons: lessons.rows };
}

export async function addLesson(teacherId, courseId, { title, body, videoUrl }) {
  const video = parseVideoRef(videoUrl);
  const owns = await q('SELECT id FROM courses WHERE id=$1 AND teacher_id=$2', [courseId, teacherId]);
  if (!owns.rows[0]) return null;
  const { rows: posRows } = await q('SELECT COALESCE(max(position), -1) + 1 AS p FROM lessons WHERE course_id=$1', [courseId]);
  const { rows } = await q(
    `INSERT INTO lessons (id, teacher_id, course_id, title, body, video_url, video_provider, video_ref, position)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [newId(), teacherId, courseId, title, body || '', videoUrl || '', video.provider, video.ref, posRows[0].p]
  );
  return rows[0];
}

export async function deleteLesson(teacherId, id) {
  const { rowCount } = await q('DELETE FROM lessons WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rowCount > 0;
}

/* ---------------- announcements ---------------- */

export async function listAnnouncements(teacherId, limit = 20) {
  const { rows } = await q(
    'SELECT * FROM announcements WHERE teacher_id=$1 ORDER BY created_at DESC LIMIT $2',
    [teacherId, limit]
  );
  return rows;
}

export async function createAnnouncement(teacherId, { title, body }) {
  const { rows } = await q(
    'INSERT INTO announcements (id, teacher_id, title, body) VALUES ($1,$2,$3,$4) RETURNING *',
    [newId(), teacherId, title, body || '']
  );
  return rows[0];
}

export async function deleteAnnouncement(teacherId, id) {
  const { rowCount } = await q('DELETE FROM announcements WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rowCount > 0;
}

export async function publicCoursesFor(teacherId) {
  const { rows } = await q(
    `SELECT c.id, c.title, c.description, c.emoji, c.is_free, c.price,
            (SELECT count(*)::int FROM lessons l WHERE l.course_id=c.id) AS lessons
       FROM courses c WHERE c.teacher_id=$1 AND c.status='published' ORDER BY c.created_at DESC LIMIT 30`,
    [teacherId]
  );
  return rows;
}


/* ---------------- entitlements (server-side lock) ---------------- */

export async function hasEntitlement(teacherId, serviceKey) {
  const { rows } = await q(
    `SELECT 1 FROM tenant_addons a
       JOIN service_payments p
         ON p.teacher_id = a.teacher_id AND p.service_key = a.service_key AND p.status = 'paid'
      WHERE a.teacher_id=$1 AND a.service_key=$2 AND a.status='demo_active'
      LIMIT 1`,
    [teacherId, serviceKey]
  );
  return rows.length > 0;
}

// Demo payment: writes the record and grants the entitlement. Swapping in a real
// gateway means replacing this function, not the checks that read its records.
export async function purchaseService(teacherId, serviceKey, { provider = 'demo' } = {}) {
  const cat = await catalog();
  const meta = cat.find((c) => c.key === serviceKey);
  if (!meta) {
    const err = new Error('الخدمة مش موجودة');
    err.status = 404;
    throw err;
  }
  if (meta.included || meta.price <= 0) {
    const err = new Error('الخدمة دي مشمولة في خطتك، مش محتاجة دفع');
    err.status = 400;
    throw err;
  }
  if (!meta.ready) {
    const err = new Error('الخدمة دي لسه مش متاحة');
    err.status = 400;
    throw err;
  }
  const id = newId();
  const reference = `${provider.toUpperCase()}-DEMO-${id.slice(0, 8).toUpperCase()}`;
  await q(
    `INSERT INTO service_payments (id, teacher_id, service_key, amount, provider, status, reference)
     VALUES ($1,$2,$3,$4,$5,'paid',$6)`,
    [id, teacherId, serviceKey, meta.price, provider, reference]
  );
  await q(
    `INSERT INTO tenant_addons (teacher_id, service_key, price, status) VALUES ($1,$2,$3,'demo_active')
     ON CONFLICT (teacher_id, service_key) DO UPDATE SET price=$3, status='demo_active'`,
    [teacherId, serviceKey, meta.price]
  );
  return { reference, amount: meta.price, currency: 'EGP', provider, mode: 'demo', serviceKey };
}

export async function activeAddons(teacherId) {
  const { rows } = await q(
    `SELECT a.service_key, a.price, a.created_at FROM tenant_addons a
      WHERE a.teacher_id=$1 AND a.status='demo_active' ORDER BY a.created_at DESC`,
    [teacherId]
  );
  return rows.map((r) => ({ key: r.service_key, price: Number(r.price), since: r.created_at }));
}


// A paid service that is on without an active payment record is switched off on read,
// so an old row or a bug can never leave a paid feature unlocked.
export async function reconcileEntitlements(teacherId) {
  const cat = new Map((await catalog()).map((c) => [c.key, c]));
  const { rows } = await q('SELECT key, enabled FROM services WHERE teacher_id=$1 AND enabled=true', [teacherId]);
  for (const row of rows) {
    const meta = cat.get(row.key);
    if (!meta || meta.included || meta.price <= 0) continue;
    if (!(await hasEntitlement(teacherId, row.key))) {
      await q('UPDATE services SET enabled=false WHERE teacher_id=$1 AND key=$2', [teacherId, row.key]);
    }
  }
}


/* ---------------- live sessions (phase 1: scheduled + external link) ---------------- */

export async function listSessions(teacherId, limit = 50) {
  const { rows } = await q(
    `SELECT s.*, (SELECT count(*)::int FROM session_attendance a WHERE a.session_id=s.id) AS attendees
       FROM live_sessions s WHERE s.teacher_id=$1 ORDER BY s.starts_at DESC LIMIT $2`,
    [teacherId, limit]
  );
  return rows;
}

export async function createSession(teacherId, { title, description, startsAt, durationMin, provider, joinUrl }) {
  const { rows } = await q(
    `INSERT INTO live_sessions (id, teacher_id, title, description, starts_at, duration_min, provider, join_url, provider_ref)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [newId(), teacherId, title, description || '', startsAt, Number(durationMin) || 60,
     provider || 'link', joinUrl || '', '']
  );
  return rows[0];
}

export async function deleteSession(teacherId, id) {
  const { rowCount } = await q('DELETE FROM live_sessions WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rowCount > 0;
}

export async function publicSessionsFor(teacherId, limit = 10) {
  const { rows } = await q(
    `SELECT id, title, description, starts_at, duration_min, provider, join_url
       FROM live_sessions
      WHERE teacher_id=$1 AND status IN ('scheduled','live') AND starts_at > now() - interval '3 hours'
      ORDER BY starts_at ASC LIMIT $2`,
    [teacherId, limit]
  );
  return rows;
}

export async function recordAttendance(teacherId, sessionId, { studentName, studentPhone }) {
  const owns = await q('SELECT id, join_url, title, starts_at FROM live_sessions WHERE id=$1 AND teacher_id=$2', [sessionId, teacherId]);
  if (!owns.rows[0]) return null;
  await q(
    'INSERT INTO session_attendance (id, session_id, teacher_id, student_name, student_phone) VALUES ($1,$2,$3,$4,$5)',
    [newId(), sessionId, teacherId, studentName, studentPhone || '']
  );
  return owns.rows[0];
}

export async function sessionAttendance(teacherId, sessionId) {
  const owns = await q('SELECT id FROM live_sessions WHERE id=$1 AND teacher_id=$2', [sessionId, teacherId]);
  if (!owns.rows[0]) return null;
  const { rows } = await q(
    'SELECT student_name, student_phone, joined_at FROM session_attendance WHERE session_id=$1 ORDER BY joined_at ASC',
    [sessionId]
  );
  return rows;
}


/* ---------------- handouts ---------------- */

export async function saveHandout(teacherId, { courseId, title, subtitle, content }) {
  const id = newId();
  const { rows } = await q(
    'INSERT INTO handouts (id, teacher_id, course_id, title, subtitle, content) VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING *',
    [id, teacherId, courseId || null, title || '', subtitle || '', JSON.stringify(content || {})]
  );
  return rows[0];
}

export async function updateHandout(teacherId, id, { title, subtitle, content }) {
  const { rows } = await q(
    `UPDATE handouts SET title=COALESCE($3,title), subtitle=COALESCE($4,subtitle), content=COALESCE($5::jsonb,content)
      WHERE id=$1 AND teacher_id=$2 RETURNING *`,
    [id, teacherId, title ?? null, subtitle ?? null, content ? JSON.stringify(content) : null]
  );
  return rows[0] || null;
}

export async function listHandouts(teacherId) {
  const { rows } = await q(
    'SELECT id, course_id, title, subtitle, created_at FROM handouts WHERE teacher_id=$1 ORDER BY created_at DESC LIMIT 30',
    [teacherId]
  );
  return rows;
}

export async function getHandout(teacherId, id) {
  const { rows } = await q('SELECT * FROM handouts WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rows[0] || null;
}

export async function deleteHandout(teacherId, id) {
  const { rowCount } = await q('DELETE FROM handouts WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rowCount > 0;
}


/* ---------------- counts for the platform page + teacher overview ---------------- */

export async function publicCounts(teacherId) {
  const { rows } = await q(
    `SELECT
       (SELECT count(*)::int FROM exams WHERE teacher_id=$1) AS exams,
       (SELECT count(*)::int FROM courses WHERE teacher_id=$1) AS courses,
       (SELECT count(*)::int FROM live_sessions WHERE teacher_id=$1) AS sessions,
       (SELECT count(DISTINCT lower(student_name))::int FROM submissions WHERE teacher_id=$1) AS students`,
    [teacherId]
  );
  return rows[0];
}

export async function overview(teacherId) {
  const { rows } = await q(
    `SELECT
       (SELECT count(*)::int FROM exams WHERE teacher_id=$1) AS exams,
       (SELECT count(*)::int FROM submissions WHERE teacher_id=$1) AS submissions,
       (SELECT count(*)::int FROM courses WHERE teacher_id=$1) AS courses,
       (SELECT count(*)::int FROM lessons l JOIN courses c ON c.id=l.course_id WHERE c.teacher_id=$1) AS lessons,
       (SELECT count(DISTINCT lower(student_name))::int FROM submissions WHERE teacher_id=$1) AS students,
       (SELECT count(*)::int FROM live_sessions WHERE teacher_id=$1) AS sessions,
       (SELECT count(*)::int FROM handouts WHERE teacher_id=$1) AS handouts,
       (SELECT count(*)::int FROM announcements WHERE teacher_id=$1) AS announcements,
       (SELECT COALESCE(round(avg(pct)),0) FROM (
          SELECT sum((a->>'score')::numeric) / NULLIF(sum((a->>'maxScore')::numeric),0) * 100 AS pct
            FROM submissions s, jsonb_array_elements(s.answers) a
           WHERE s.teacher_id=$1 AND a->>'score' IS NOT NULL
           GROUP BY s.id
        ) per_student) AS avg_score,
       (SELECT count(*)::int FROM session_attendance WHERE teacher_id=$1) AS attendance`,
    [teacherId]
  );
  return rows[0];
}

/* ---------------- super admin ---------------- */

export async function adminOverview() {
  const { rows } = await q(
    `SELECT t.id, t.name, t.email, t.platform_name, t.slug, t.created_at, t.role,
       (SELECT count(*)::int FROM courses c WHERE c.teacher_id=t.id) AS courses,
       (SELECT count(*)::int FROM exams e WHERE e.teacher_id=t.id) AS exams,
       (SELECT count(DISTINCT lower(s.student_name))::int FROM submissions s WHERE s.teacher_id=t.id) AS students,
       (SELECT count(*)::int FROM submissions s WHERE s.teacher_id=t.id) AS submissions,
       (SELECT count(*)::int FROM services sv WHERE sv.teacher_id=t.id AND sv.enabled) AS services_on
     FROM teachers t
     ORDER BY t.created_at DESC`
  );
  const sum = await q(
    `SELECT
       (SELECT count(*)::int FROM teachers) AS total,
       (SELECT count(*)::int FROM teachers WHERE slug IS NOT NULL) AS platforms,
       (SELECT count(*)::int FROM teachers
          WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo')) AS today`
  );
  return { summary: sum.rows[0], teachers: rows };
}

export async function adminTeacher(id) {
  const { rows } = await q(
    `SELECT id, name, email, slug, platform_name, tagline, brand_color, logo_emoji, role, created_at
       FROM teachers WHERE id=$1`, [id]
  );
  const teacher = rows[0];
  if (!teacher) return null;
  const services = await q('SELECT key, title, enabled FROM services WHERE teacher_id=$1 ORDER BY position', [id]);
  const counts = (await q(
    `SELECT
       (SELECT count(*)::int FROM courses WHERE teacher_id=$1) AS courses,
       (SELECT count(*)::int FROM lessons l JOIN courses c ON c.id=l.course_id WHERE c.teacher_id=$1) AS lessons,
       (SELECT count(*)::int FROM exams WHERE teacher_id=$1) AS exams,
       (SELECT count(*)::int FROM submissions WHERE teacher_id=$1) AS submissions,
       (SELECT count(DISTINCT lower(student_name))::int FROM submissions WHERE teacher_id=$1) AS students,
       (SELECT count(*)::int FROM live_sessions WHERE teacher_id=$1) AS sessions,
       (SELECT count(*)::int FROM handouts WHERE teacher_id=$1) AS handouts`,
    [id]
  )).rows[0];
  const recent = (await q(
    `SELECT student_name, submitted_at FROM submissions WHERE teacher_id=$1 ORDER BY submitted_at DESC LIMIT 5`, [id]
  )).rows;
  return { teacher, services: services.rows, counts, recent };
}
