import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import { hashPassword, verifyPassword, signToken, requireAuth, newToken } from './auth.js';
import { generateQuestions, gradeAnswer, normalizeQuestion, generateHandout, AiKeyMissing } from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 4 } });

app.use(express.json({ limit: '2mb' }));
app.set('trust proxy', 1);

const BASE_DOMAIN = (process.env.BASE_DOMAIN || '').toLowerCase().trim();

// Resolve which teacher's platform a request belongs to, from the Host header.
// Works on a real subdomain (ahmed.alimni.webix-tech.com) and, before the domain
// exists, on /p/<slug> or ?tenant=<slug>.
function tenantSlugFromRequest(req) {
  const host = String(req.hostname || '').toLowerCase();
  if (BASE_DOMAIN && host.endsWith('.' + BASE_DOMAIN)) {
    const sub = host.slice(0, -(BASE_DOMAIN.length + 1));
    if (sub && !sub.includes('.')) return sub;
  }
  const fromQuery = req.query && (req.query.tenant || req.query.slug);
  if (fromQuery) return String(fromQuery).toLowerCase();
  const m = String(req.path || '').match(/^\/p\/([a-z0-9-]+)/i);
  if (m) return m[1].toLowerCase();
  return null;
}

const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message, code: err.code, service: err.service });
  }
  console.error(err);
  const status = err.code === 'AI_KEY_MISSING' ? 503 : 500;
  const message = err.code === 'AI_KEY_MISSING'
    ? 'مفتاح الذكاء الاصطناعي مش متظبط على السيرفر'
    : (err.message || 'حصل خطأ غير متوقع');
  res.status(status).json({ error: message });
});

const clean = (s, max = 500) => String(s ?? '').trim().slice(0, max);
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

/* ---------------- auth ---------------- */

app.post('/api/auth/signup', wrap(async (req, res) => {
  const name = clean(req.body.name, 80);
  const email = clean(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !emailOk(email)) return res.status(400).json({ error: 'اكتب اسمك وإيميل صحيح' });
  if (password.length < 6) return res.status(400).json({ error: 'كلمة السر لازم 6 حروف على الأقل' });
  const exists = await store.findTeacherByEmail(email);
  if (exists) return res.status(409).json({ error: 'الإيميل ده متسجل قبل كده، سجّل الدخول' });
  const created = await store.createTeacher({ name, email, passwordHash: hashPassword(password) });
  const teacher = await store.findTeacherById(created.id);
  res.json({ token: signToken({ id: teacher.id }), teacher: shapeTeacher(teacher) });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = clean(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || '');
  const teacher = await store.findTeacherByEmail(email);
  if (!teacher || !verifyPassword(password, teacher.password_hash)) {
    return res.status(401).json({ error: 'الإيميل أو كلمة السر غلط' });
  }
  res.json({
    token: signToken({ id: teacher.id }),
    teacher: shapeTeacher(teacher)
  });
}));

app.get('/api/me', requireAuth, wrap(async (req, res) => {
  const teacher = await store.findTeacherById(req.teacherId);
  if (!teacher) return res.status(401).json({ error: 'الحساب مش موجود' });
  if (teacher.slug) await store.ensureServices(teacher.id);
  res.json({ teacher: shapeTeacher(teacher) });
}));

/* ---------------- super admin ---------------- */

async function requireSuperAdmin(req, res, next) {
  try {
    const t = await store.findTeacherById(req.teacherId);
    if (!t || t.role !== 'super_admin') {
      return res.status(403).json({ error: 'الصفحة دي للمشرف العام بس', code: 'FORBIDDEN' });
    }
    next();
  } catch (e) { next(e); }
}

app.get('/api/admin/overview', requireAuth, requireSuperAdmin, wrap(async (req, res) => {
  res.json(await store.adminOverview());
}));

app.get('/api/admin/teachers/:id', requireAuth, requireSuperAdmin, wrap(async (req, res) => {
  const data = await store.adminTeacher(req.params.id);
  if (!data) return res.status(404).json({ error: 'المدرس مش موجود' });
  res.json(data);
}));

/* ---------------- tenant / branding ---------------- */

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/;
const RESERVED = new Set(['www', 'app', 'api', 'dashboard', 'admin', 'mail', 'assets', 'static', 'login', 'signup']);

function normalizeSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);
}

app.post('/api/onboarding', requireAuth, wrap(async (req, res) => {
  const platformName = clean(req.body.platformName, 60);
  const slug = normalizeSlug(req.body.slug || platformName);
  const tagline = clean(req.body.tagline, 120);
  const brandColor = /^#[0-9a-f]{6}$/i.test(String(req.body.brandColor || '')) ? req.body.brandColor : '#0f766e';
  const logoEmoji = String(req.body.logoEmoji || '📘').slice(0, 4);
  if (!platformName) return res.status(400).json({ error: 'اكتب اسم المنصة' });
  if (!SLUG_RE.test(slug)) return res.status(400).json({ error: 'الرابط لازم يكون من 3 لـ 30 حرف إنجليزي أو أرقام أو شرطة' });
  if (RESERVED.has(slug)) return res.status(400).json({ error: 'الاسم ده محجوز، اختار غيره' });
  const taken = await store.findTeacherBySlug(slug);
  if (taken && taken.id !== req.teacherId) return res.status(409).json({ error: 'الرابط ده محجوز لمدرس تاني' });
  const coverUrl = typeof req.body.coverUrl === 'string' ? req.body.coverUrl : undefined;
  if (coverUrl && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(coverUrl)) {
    return res.status(400).json({ error: 'صيغة الصورة مش مدعومة' });
  }
  if (coverUrl && coverUrl.length > 1_600_000) {
    return res.status(413).json({ error: 'صورة الكوفر كبيرة — جرّب صورة أصغر' });
  }
  const cs = req.body.coverSettings || {};
  const coverSettings = {
    height: Math.max(120, Math.min(420, Number(cs.height) || 220)),
    position: ['center', 'top', 'bottom'].includes(cs.position) ? cs.position : 'center'
  };
  const teacher = await store.setBranding(req.teacherId, { slug, platformName, tagline, brandColor, logoEmoji, coverUrl, coverSettings });
  await store.ensureServices(teacher.id);
  res.json({ teacher: shapeTeacher(teacher) });
}));

app.get('/api/branding/check', wrap(async (req, res) => {
  const slug = normalizeSlug(req.query.slug);
  if (!SLUG_RE.test(slug)) return res.json({ available: false, reason: 'صيغة غير صحيحة' });
  if (RESERVED.has(slug)) return res.json({ available: false, reason: 'محجوز' });
  const taken = await store.findTeacherBySlug(slug);
  res.json({ available: !taken });
}));

app.get('/api/public/site', wrap(async (req, res) => {
  const slug = req.query.slug ? normalizeSlug(req.query.slug) : tenantSlugFromRequest(req);
  if (!slug) return res.status(404).json({ error: 'المنصة مش موجودة' });
  const teacher = await store.findTeacherBySlug(slug);
  if (!teacher || !teacher.platform_name) return res.status(404).json({ error: 'المنصة مش موجودة' });
  if ((teacher.status || 'published') !== 'published') {
    return res.status(423).json({
      error: 'المنصة لسه مش منشورة',
      code: 'NOT_PUBLISHED',
      platform: { name: teacher.platform_name, logoEmoji: teacher.logo_emoji, brandColor: teacher.brand_color }
    });
  }
  const [exams, services, courses, announcements, sessions] = await Promise.all([
    store.publicExamsFor(teacher.id),
    store.listServices(teacher.id),
    store.publicCoursesFor(teacher.id),
    store.listAnnouncements(teacher.id, 5),
    store.publicSessionsFor(teacher.id)
  ]);
  const enabled = services.filter((s) => s.enabled).map((s) => s.key);
  const counts = await store.publicCounts(teacher.id);
  res.json({
    site: {
      slug: teacher.slug,
      platformName: teacher.platform_name,
      tagline: teacher.tagline,
      brandColor: teacher.brand_color,
      logoEmoji: teacher.logo_emoji,
      teacherName: teacher.name,
      coverUrl: teacher.cover_url || '',
      counts,
      coverSettings: teacher.cover_settings || { height: 220, position: 'center' },
      services: services.map((s) => ({ key: s.key, title: s.title, enabled: s.enabled, position: s.position })),
      enabled,
      exams: enabled.includes('online_exams') ? exams : [],
      courses: enabled.includes('courses') ? courses : [],
      announcements: enabled.includes('announcements') ? announcements : [],
      sessions: enabled.includes('live_sessions')
        ? sessions.map((x) => ({ id: x.id, title: x.title, description: x.description, startsAt: x.starts_at, durationMin: x.duration_min, provider: x.provider }))
        : []
    }
  });
}));

function shapeTeacher(t) {
  return {
    id: t.id,
    name: t.name,
    email: t.email,
    slug: t.slug || null,
    platformName: t.platform_name || '',
    tagline: t.tagline || '',
    brandColor: t.brand_color || '#0f766e',
    logoEmoji: t.logo_emoji || '📘',
    role: t.role || 'teacher',
    status: t.status || 'published',
    createdAt: t.created_at || null,
    coverUrl: t.cover_url || '',
    coverSettings: t.cover_settings || { height: 220, position: 'center' }
  };
}

/* ---------------- AI generation ---------------- */

app.post('/api/generate', requireAuth, upload.array('files', 6), wrap(async (req, res) => {
  const count = Math.min(20, Math.max(3, Number(req.body.count) || 8));
  const difficulty = ['easy', 'medium', 'hard', 'mixed'].includes(req.body.difficulty) ? req.body.difficulty : 'mixed';
  const files = (req.files || []).map((f) => ({ mimeType: f.mimetype, data: f.buffer.toString('base64') }));
  const questions = await generateQuestions({
    subject: clean(req.body.subject, 80),
    grade: clean(req.body.grade, 60),
    topic: clean(req.body.topic, 200),
    text: clean(req.body.text, 60000),
    files,
    count,
    difficulty
  });
  res.json({ questions });
}));

/* ---------------- exams ---------------- */

function examPayload(body) {
  const questions = (body.questions || []).map((q, i) => normalizeQuestion(q, i)).filter((q) => q.text);
  return {
    title: clean(body.title, 120) || 'امتحان جديد',
    subject: clean(body.subject, 80),
    grade: clean(body.grade, 60),
    questions,
    showAnswers: typeof body.showAnswers === 'boolean' ? body.showAnswers : undefined
  };
}

app.post('/api/exams', requireAuth, wrap(async (req, res) => {
  const payload = examPayload(req.body);
  if (!payload.questions.length) return res.status(400).json({ error: 'مفيش أسئلة في الامتحان' });
  const exam = await store.createExam({ ...payload, teacherId: req.teacherId, token: newToken() });
  res.json({ exam });
}));

app.get('/api/exams', requireAuth, wrap(async (req, res) => {
  res.json({ exams: await store.listExams(req.teacherId) });
}));

app.get('/api/exams/:id', requireAuth, wrap(async (req, res) => {
  const exam = await store.getExam(req.params.id, req.teacherId);
  if (!exam) return res.status(404).json({ error: 'الامتحان مش موجود' });
  const submissions = await store.listSubmissions(req.params.id);
  res.json({ exam, submissions });
}));

app.patch('/api/exams/:id', requireAuth, wrap(async (req, res) => {
  const payload = examPayload(req.body);
  const ok = await store.updateExam(req.params.id, req.teacherId, payload);
  if (!ok) return res.status(404).json({ error: 'الامتحان مش موجود' });
  res.json({ ok: true });
}));

app.delete('/api/exams/:id', requireAuth, wrap(async (req, res) => {
  await store.deleteExam(req.params.id, req.teacherId);
  res.json({ ok: true });
}));

/* ---------------- student side ---------------- */

app.get('/api/public/exam/:token', wrap(async (req, res) => {
  const exam = await store.getExamByToken(req.params.token);
  if (!exam) return res.status(404).json({ error: 'الامتحان مش موجود أو اللينك غلط' });
  res.json({
    exam: {
      title: exam.title,
      subject: exam.subject,
      grade: exam.grade,
      questions: (exam.questions || []).map((q) => ({
        id: q.id,
        type: q.type,
        text: q.text,
        options: q.options,
        points: q.points,
        difficulty: q.difficulty
      }))
    }
  });
}));

app.post('/api/public/exam/:token/submit', wrap(async (req, res) => {
  const exam = await store.getExamByToken(req.params.token);
  if (!exam) return res.status(404).json({ error: 'الامتحان مش موجود أو اللينك غلط' });
  const studentName = clean(req.body.studentName, 80);
  const studentPhone = clean(req.body.studentPhone, 30);
  if (!studentName) return res.status(400).json({ error: 'اكتب اسمك الأول' });
  const incoming = new Map((req.body.answers || []).map((a) => [String(a.questionId), a]));

  const answers = (exam.questions || []).map((q) => {
    const given = incoming.get(q.id) || {};
    const isMcq = q.type === 'mcq';
    const selected = isMcq && given.selectedIndex != null ? Number(given.selectedIndex) : null;
    const autoCorrect = isMcq && selected === q.correctIndex;
    return {
      questionId: q.id,
      selectedIndex: selected,
      text: clean(given.text, 4000),
      score: isMcq ? (autoCorrect ? q.points : 0) : null,
      maxScore: q.points,
      feedback: isMcq ? (autoCorrect ? 'إجابة صحيحة' : 'إجابة غلط') : '',
      gradedBy: isMcq ? 'auto' : null
    };
  });

  const { id, resultToken } = await store.createSubmission({
    examId: exam.id,
    teacherId: exam.teacherId,
    studentName,
    studentPhone,
    answers,
    focusLost: req.body.focusLost,
    meta: req.body.meta
  });
  res.json({ ok: true, submissionId: id, resultToken });
}));

app.get('/api/admin/requests', requireAuth, requireSuperAdmin, wrap(async (req, res) => {
  const status = ['pending', 'approved', 'rejected', 'all'].includes(String(req.query.status)) ? String(req.query.status) : 'pending';
  const rows = await store.listActivationRequests({ status });
  res.json({
    requests: rows.map((r) => ({
      id: r.id,
      status: r.status,
      note: r.note,
      amount: Number(r.amount) || 0,
      createdAt: r.created_at,
      decidedAt: r.decided_at,
      teacher: { id: r.teacher_id, name: r.teacher_name, email: r.teacher_email, slug: r.slug, platformName: r.platform_name, brandColor: r.brand_color }
    }))
  });
}));

app.post('/api/admin/requests/:id/decide', requireAuth, requireSuperAdmin, wrap(async (req, res) => {
  const approve = req.body.approve !== false;
  const out = await store.decideActivationRequest(req.params.id, { approve, adminNote: clean(req.body.note, 500) });
  if (!out) return res.status(404).json({ error: 'الطلب مش موجود' });
  res.json({ ok: true, status: out.status });
}));

/* ---------------- activation: draft platform -> live ---------------- */

app.get('/api/activation', requireAuth, wrap(async (req, res) => {
  const teacher = await store.findTeacherById(req.teacherId);
  const request = await store.myActivationState(req.teacherId);
  const services = await store.listServices(req.teacherId);
  const cat = await store.catalog();
  const priceOf = new Map(cat.map((c) => [c.key, Number(c.price_monthly) || 0]));
  const shaped = services.map((s) => ({
    key: s.key,
    title: s.title,
    icon: (cat.find((c) => c.key === s.key) || {}).icon || '•',
    enabled: !!s.enabled,
    price: priceOf.get(s.key) || 0
  }));
  const addons = shaped.filter((s) => s.enabled && s.price > 0);
  const addonTotal = addons.reduce((a, s) => a + s.price, 0);
  res.json({
    status: teacher.status || 'published',
    activatedAt: teacher.activated_at || null,
    request: request ? { id: request.id, status: request.status, note: request.note, createdAt: request.created_at, decidedAt: request.decided_at } : null,
    services: shaped,
    addons,
    addonTotal,
    platformFee: null,
    billing: {
      mode: 'request',
      note: 'التفعيل دلوقتي بطلب بيوافق عليه المشرف — مفيش دفع أونلاين',
      platformNote: 'اشتراك المنصة بيتفق عليه مع الإدارة وقت التفعيل'
    }
  });
}));

app.post('/api/activation/request', requireAuth, wrap(async (req, res) => {
  const teacher = await store.findTeacherById(req.teacherId);
  if (!teacher.slug) return res.status(400).json({ error: 'اعمل منصتك الأول' });
  if ((teacher.status || 'published') === 'published') {
    return res.status(400).json({ error: 'منصتك مفعّلة بالفعل' });
  }
  const cat = await store.catalog();
  const priceOf = new Map(cat.map((c) => [c.key, Number(c.price_monthly) || 0]));
  const services = await store.listServices(req.teacherId);
  const amount = services.filter((s) => s.enabled).reduce((a, s) => a + (priceOf.get(s.key) || 0), 0);
  const created = await store.createActivationRequest(req.teacherId, {
    note: clean(req.body.note, 500),
    amount
  });
  res.json({ ok: true, requestId: created.id, already: created.already });
}));

/* ---------------- students roster (teacher side) ---------------- */

function scoreOfRow(row) {
  const questions = new Map((row.questions || []).map((q) => [q.id, q]));
  let got = 0;
  let max = 0;
  for (const a of row.answers || []) {
    const q = questions.get(a.questionId);
    max += Number(q ? q.points : a.maxScore) || 0;
    got += Number(a.score) || 0;
  }
  const total = Math.round(max * 10) / 10;
  const score = Math.round(got * 10) / 10;
  return { score, total, percent: total > 0 ? Math.round((score / total) * 100) : 0 };
}

app.get('/api/students', requireAuth, wrap(async (req, res) => {
  res.json({ students: await store.listStudents(req.teacherId) });
}));

app.get('/api/students/:id', requireAuth, wrap(async (req, res) => {
  const data = await store.getStudentHistory(req.params.id, req.teacherId);
  if (!data) return res.status(404).json({ error: 'الطالب مش موجود' });
  res.json({
    student: { id: data.student.id, name: data.student.name, phone: data.student.phone, createdAt: data.student.created_at },
    submissions: data.submissions.map((row) => ({
      id: row.id,
      examId: row.exam_id,
      examTitle: row.title,
      submittedAt: row.submitted_at,
      gradedAt: row.graded_at,
      ...scoreOfRow(row)
    }))
  });
}));

// paste "اسم, رقم" per line (comma, tab, or spaces); duplicates update the name
app.post('/api/students/import', requireAuth, wrap(async (req, res) => {
  const raw = String(req.body.text || '').slice(0, 20000);
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const parsed = [];
  const skipped = [];
  for (const line of lines) {
    const parts = line.split(/[,;\t]+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    let name = '';
    let phone = '';
    if (parts.length >= 2) {
      name = parts[0];
      phone = parts.slice(1).join('');
    } else {
      const single = parts[0] || '';
      const m = single.match(/(\+?\d[\d\s-]{6,})/);
      if (m) {
        phone = m[1];
        name = single.replace(m[1], '').trim();
      } else {
        name = single;
      }
    }
    const digits = phone.replace(/[^0-9]/g, '');
    if (!name || digits.length < 8) { skipped.push(line); continue; }
    parsed.push({ name: name.slice(0, 80), phone: digits });
  }
  if (!parsed.length) {
    return res.status(400).json({ error: 'مفيش سطور صالحة — كل سطر لازم يكون «الاسم, رقم الموبايل»' });
  }
  const added = await store.importStudents(req.teacherId, parsed.slice(0, 500));
  res.json({ ok: true, added, skipped: skipped.length, total: parsed.length });
}));

/* ---------------- tiny in-memory rate limit (per lambda instance) ---------------- */

const hitBuckets = new Map();
function tooMany(key, max, windowMs) {
  const now = Date.now();
  const bucket = hitBuckets.get(key);
  if (!bucket || now - bucket.start > windowMs) {
    hitBuckets.set(key, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  if (hitBuckets.size > 5000) hitBuckets.clear();
  return bucket.count > max;
}

/* ---------------- student results (private links) ---------------- */

// What a student may see: his score always; per-question right/wrong only if the teacher allows it.
function shapeResult(row, { includeQuestions = true } = {}) {
  const questions = new Map((row.questions || []).map((q) => [q.id, q]));
  const answers = row.answers || [];
  let score = 0;
  let max = 0;
  const items = [];
  for (const a of answers) {
    const q = questions.get(a.questionId);
    const qMax = q ? q.points : a.maxScore || 0;
    max += Number(qMax) || 0;
    score += Number(a.score) || 0;
    if (!q) continue;
    const isMcq = q.type === 'mcq';
    const correctIndex = isMcq ? q.correctIndex : null;
    const given = isMcq
      ? (a.selectedIndex == null ? null : q.options?.[a.selectedIndex] ?? null)
      : (a.text || '');
    items.push({
      id: q.id,
      text: q.text,
      type: q.type,
      points: Number(qMax) || 0,
      score: a.score == null ? null : Number(a.score),
      pending: a.score == null,
      correct: a.score == null ? null : Number(a.score) >= Number(qMax) && Number(qMax) > 0,
      given,
      correctAnswer: isMcq ? (q.options?.[correctIndex] ?? null) : null,
      feedback: a.feedback || ''
    });
  }
  const total = Math.round(max * 10) / 10;
  const got = Math.round(score * 10) / 10;
  const showAnswers = row.show_answers !== false;
  return {
    exam: { id: row.exam_id, title: row.title, subject: row.subject, grade: row.grade },
    student: { name: row.student_name, phone: row.student_phone },
    platform: row.slug
      ? { slug: row.slug, name: row.platform_name, brandColor: row.brand_color, logoEmoji: row.logo_emoji }
      : null,
    score: got,
    total,
    percent: total > 0 ? Math.round((got / total) * 100) : 0,
    submittedAt: row.submitted_at,
    gradedAt: row.graded_at,
    showAnswers,
    questions: includeQuestions && showAnswers ? items : [],
    pendingCount: items.filter((i) => i.pending).length
  };
}

app.get('/api/public/result/:token', wrap(async (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  if (tooMany(`result:${ip}`, 30, 60_000)) {
    return res.status(429).json({ error: 'محاولات كتير — استنى دقيقة وجرّب تاني' });
  }
  const row = await store.getResultByToken(req.params.token);
  if (!row) return res.status(404).json({ error: 'النتيجة مش موجودة أو اللينك غلط' });
  res.json({ result: shapeResult(row) });
}));

// a student gets his own results back by matching the exact name + phone he submitted with
app.get('/api/public/site/:slug/results', wrap(async (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  if (tooMany(`results:${ip}:${req.params.slug}`, 12, 60_000)) {
    return res.status(429).json({ error: 'محاولات كتير — استنى دقيقة وجرّب تاني' });
  }
  const name = clean(req.query.name, 80);
  const phone = clean(req.query.phone, 30);
  if (!name || !phone) return res.status(400).json({ error: 'اكتب اسمك ورقمك زي ما سجلت في الامتحان' });
  const rows = await store.listResultsForStudent({ slug: req.params.slug, phone, name });
  const results = rows.map((row) => {
    const shaped = shapeResult(row, { includeQuestions: false });
    return {
      token: row.result_token,
      examTitle: shaped.exam.title,
      subject: shaped.exam.subject,
      score: shaped.score,
      total: shaped.total,
      percent: shaped.percent,
      submittedAt: shaped.submittedAt,
      pendingCount: shaped.pendingCount
    };
  });
  res.json({ results });
}));

app.patch('/api/exams/:id/answers-visibility', requireAuth, wrap(async (req, res) => {
  const ok = await store.setExamShowAnswers(req.params.id, req.teacherId, req.body.showAnswers !== false);
  if (!ok) return res.status(404).json({ error: 'الامتحان مش موجود' });
  res.json({ ok: true, showAnswers: req.body.showAnswers !== false });
}));

/* ---------------- grading ---------------- */

function recompute(submission, exam) {
  const questions = new Map((exam.questions || []).map((q) => [q.id, q]));
  let score = 0;
  let max = 0;
  for (const a of submission.answers) {
    const q = questions.get(a.questionId);
    const qMax = q ? q.points : a.maxScore;
    max += qMax;
    score += Number(a.score) || 0;
  }
  return { score: Math.round(score * 10) / 10, max: Math.round(max * 10) / 10 };
}

app.post('/api/submissions/:id/grade', requireAuth, wrap(async (req, res) => {
  const submission = await store.getSubmission(req.params.id, req.teacherId);
  if (!submission) return res.status(404).json({ error: 'التسليم مش موجود' });
  const exam = await store.getExam(submission.examId, req.teacherId);
  if (!exam) return res.status(404).json({ error: 'الامتحان مش موجود' });
  const questions = new Map((exam.questions || []).map((q) => [q.id, q]));

  for (const answer of submission.answers) {
    const question = questions.get(answer.questionId);
    if (!question || question.type === 'mcq') continue;
    if (answer.gradedBy === 'teacher') continue;
    if (answer.score != null && answer.gradedBy === 'ai') continue;
    if (!answer.text) {
      answer.score = 0;
      answer.feedback = 'الطالب مكتبش إجابة';
      answer.gradedBy = 'ai';
      continue;
    }
    const graded = await gradeAnswer({ question, answer: answer.text, maxPoints: question.points });
    answer.score = graded.score;
    answer.feedback = graded.feedback;
    answer.gradedBy = 'ai';
  }

  await store.saveAnswers(submission.id, submission.answers);
  const totals = recompute(submission, exam);
  res.json({ ok: true, answers: submission.answers, totals });
}));

app.patch('/api/submissions/:id/answers/:questionId', requireAuth, wrap(async (req, res) => {
  const submission = await store.getSubmission(req.params.id, req.teacherId);
  if (!submission) return res.status(404).json({ error: 'التسليم مش موجود' });
  const exam = await store.getExam(submission.examId, req.teacherId);
  const answer = submission.answers.find((a) => a.questionId === req.params.questionId);
  if (!answer) return res.status(404).json({ error: 'الإجابة مش موجودة' });
  const question = (exam?.questions || []).find((q) => q.id === req.params.questionId);
  const maxPoints = question ? question.points : answer.maxScore;
  if (req.body.score != null) {
    answer.score = Math.min(maxPoints, Math.max(0, Number(req.body.score) || 0));
  }
  if (req.body.feedback != null) answer.feedback = clean(req.body.feedback, 1000);
  answer.gradedBy = 'teacher';
  await store.saveAnswers(submission.id, submission.answers);
  res.json({ ok: true, answer, totals: recompute(submission, exam) });
}));

/* ---------------- report ---------------- */

app.get('/api/exams/:id/report', requireAuth, wrap(async (req, res) => {
  const exam = await store.getExam(req.params.id, req.teacherId);
  if (!exam) return res.status(404).json({ error: 'الامتحان مش موجود' });
  const submissions = await store.listSubmissions(req.params.id);

  const students = submissions.map((s) => {
    const totals = recompute(s, exam);
    const percent = totals.max ? Math.round((totals.score / totals.max) * 100) : 0;
    return {
      id: s.id,
      name: s.studentName,
      focusLost: s.focusLost || 0,
      phone: s.studentPhone,
      score: totals.score,
      max: totals.max,
      percent,
      submittedAt: s.submittedAt,
      graded: s.answers.every((a) => a.score != null)
    };
  }).sort((a, b) => b.percent - a.percent);

  const byQuestion = (exam.questions || []).map((q) => {
    let sum = 0;
    let count = 0;
    let wrong = 0;
    for (const s of submissions) {
      const a = s.answers.find((x) => x.questionId === q.id);
      if (!a || a.score == null) continue;
      sum += a.score;
      count += 1;
      if (a.score < q.points) wrong += 1;
    }
    return {
      id: q.id,
      text: q.text,
      points: q.points,
      answers: count,
      average: count ? Math.round((sum / count) * 10) / 10 : null,
      percent: count ? Math.round((sum / (count * q.points)) * 100) : null,
      wrong
    };
  });

  const classAverage = students.length
    ? Math.round(students.reduce((acc, s) => acc + s.percent, 0) / students.length)
    : null;
  const behind = students.filter((s) => s.percent < 50);

  res.json({ report: { students, byQuestion, classAverage, behind } });
}));

/* ---------------- static ---------------- */

const dist = path.join(__dirname, '..', 'dist');
app.use(express.static(dist, { index: false }));

/* ---------------- builder: services ---------------- */

app.get('/api/services', requireAuth, wrap(async (req, res) => {
  await store.ensureServices(req.teacherId);
  await store.reconcileEntitlements(req.teacherId);
  const rows = await store.listServices(req.teacherId);
  const cat = await store.catalog();
  const byKey = new Map(cat.map((s) => [s.key, s]));
  const { total } = await store.addonTotal(req.teacherId);
  res.json({
    billing: { mode: 'demo', currency: 'EGP', note: 'دفع تجريبي — مفيش أي مبلغ بيتخصم فعليًا' },
    addonTotal: total,
    services: rows.map((r) => {
      const meta = byKey.get(r.key) || {};
      return {
        key: r.key,
        enabled: r.enabled,
        position: r.position,
        title: r.title || meta.title || r.key,
        icon: meta.icon || '•',
        desc: meta.desc || '',
        ready: !!meta.ready,
        included: meta.included !== false,
        price: Number(meta.price || 0)
      };
    })
  });
}));

// Demo checkout: writes a payment record, then the entitlement check lets the service on.
app.post('/api/services/:key/purchase', requireAuth, wrap(async (req, res) => {
  const payment = await store.purchaseService(req.teacherId, String(req.params.key), { provider: 'demo' });
  const { total } = await store.addonTotal(req.teacherId);
  res.json({ payment, addonTotal: total, billing: { mode: 'demo', currency: 'EGP' } });
}));

app.patch('/api/services', requireAuth, wrap(async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 30) : [];
  const rows = await store.saveServices(req.teacherId, items);
  const { total, keys } = await store.addonTotal(req.teacherId);
  res.json({
    services: rows.map((r) => ({ key: r.key, enabled: r.enabled, position: r.position, title: r.title })),
    addonTotal: total,
    activeAddons: keys,
    billing: { mode: 'demo', currency: 'EGP' }
  });
}));

/* ---------------- courses (tenant-scoped) ---------------- */

app.get('/api/courses', requireAuth, wrap(async (req, res) => {
  res.json({ courses: await store.listCourses(req.teacherId) });
}));

app.post('/api/courses', requireAuth, wrap(async (req, res) => {
  const title = clean(req.body.title, 90);
  if (!title) return res.status(400).json({ error: 'اكتب اسم الكورس' });
  const course = await store.createCourse(req.teacherId, {
    title,
    description: clean(req.body.description, 600),
    emoji: String(req.body.emoji || '📚').slice(0, 4),
    isFree: req.body.isFree !== false,
    price: req.body.price
  });
  res.json({ course });
}));

app.get('/api/courses/:id', requireAuth, wrap(async (req, res) => {
  const course = await store.getCourseWithLessons(req.teacherId, req.params.id);
  if (!course) return res.status(404).json({ error: 'الكورس مش موجود' });
  res.json({ course });
}));

app.patch('/api/courses/:id', requireAuth, wrap(async (req, res) => {
  const course = await store.updateCourse(req.teacherId, req.params.id, {
    title: req.body.title != null ? clean(req.body.title, 90) : null,
    description: req.body.description != null ? clean(req.body.description, 600) : null,
    emoji: req.body.emoji != null ? String(req.body.emoji).slice(0, 4) : null,
    isFree: req.body.isFree,
    price: req.body.price
  });
  if (!course) return res.status(404).json({ error: 'الكورس مش موجود' });
  res.json({ course });
}));

app.delete('/api/courses/:id', requireAuth, wrap(async (req, res) => {
  const ok = await store.deleteCourse(req.teacherId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'الكورس مش موجود' });
  res.json({ deleted: true });
}));

app.post('/api/courses/:id/lessons', requireAuth, wrap(async (req, res) => {
  const title = clean(req.body.title, 90);
  if (!title) return res.status(400).json({ error: 'اكتب عنوان الدرس' });
  const lesson = await store.addLesson(req.teacherId, req.params.id, {
    title,
    body: clean(req.body.body, 20000),
    videoUrl: clean(req.body.videoUrl, 500)
  });
  if (!lesson) return res.status(404).json({ error: 'الكورس مش موجود' });
  res.json({ lesson });
}));

app.delete('/api/lessons/:id', requireAuth, wrap(async (req, res) => {
  const ok = await store.deleteLesson(req.teacherId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'الدرس مش موجود' });
  res.json({ deleted: true });
}));

/* ---------------- announcements ---------------- */

app.get('/api/announcements', requireAuth, wrap(async (req, res) => {
  res.json({ announcements: await store.listAnnouncements(req.teacherId) });
}));

app.post('/api/announcements', requireAuth, wrap(async (req, res) => {
  const title = clean(req.body.title, 120);
  if (!title) return res.status(400).json({ error: 'اكتب عنوان الإعلان' });
  res.json({ announcement: await store.createAnnouncement(req.teacherId, { title, body: clean(req.body.body, 2000) }) });
}));

app.delete('/api/announcements/:id', requireAuth, wrap(async (req, res) => {
  const ok = await store.deleteAnnouncement(req.teacherId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'الإعلان مش موجود' });
  res.json({ deleted: true });
}));

/* ---------------- public: a tenant's course ---------------- */

app.get('/api/public/course/:id', wrap(async (req, res) => {
  const slug = req.query.slug ? normalizeSlug(req.query.slug) : tenantSlugFromRequest(req);
  if (!slug) return res.status(404).json({ error: 'المنصة مش موجودة' });
  const teacher = await store.findTeacherBySlug(slug);
  if (!teacher || !teacher.platform_name) return res.status(404).json({ error: 'المنصة مش موجودة' });
  if ((teacher.status || 'published') !== 'published') {
    return res.status(423).json({
      error: 'المنصة لسه مش منشورة',
      code: 'NOT_PUBLISHED',
      platform: { name: teacher.platform_name, logoEmoji: teacher.logo_emoji, brandColor: teacher.brand_color }
    });
  }
  const course = await store.getCourseWithLessons(teacher.id, req.params.id);
  if (!course) return res.status(404).json({ error: 'الكورس مش موجود' });
  res.json({
    course: {
      id: course.id,
      title: course.title,
      description: course.description,
      emoji: course.emoji,
      lessons: course.lessons.map((l) => ({
        id: l.id, title: l.title, body: l.body, position: l.position,
        videoProvider: l.video_provider || '', videoRef: l.video_ref || '',
        embedUrl: l.video_provider === 'youtube' ? `https://www.youtube-nocookie.com/embed/${l.video_ref}` : (l.video_provider === 'url' ? l.video_ref : '')
      }))
    },
    site: {
      slug: teacher.slug,
      platformName: teacher.platform_name,
      brandColor: teacher.brand_color,
      logoEmoji: teacher.logo_emoji
    }
  });
}));


/* ---------------- live sessions (phase 1) ---------------- */

const PROVIDERS = new Set(['link', 'zoom', 'meet', 'youtube', 'livekit']);

app.get('/api/sessions', requireAuth, wrap(async (req, res) => {
  res.json({ sessions: await store.listSessions(req.teacherId) });
}));

app.post('/api/sessions', requireAuth, wrap(async (req, res) => {
  const title = clean(req.body.title, 120);
  const startsAt = String(req.body.startsAt || '').trim();
  if (!title) return res.status(400).json({ error: 'اكتب عنوان الحصة' });
  const when = new Date(startsAt);
  if (!startsAt || Number.isNaN(when.getTime())) return res.status(400).json({ error: 'اختار ميعاد صحيح' });
  const provider = PROVIDERS.has(String(req.body.provider)) ? String(req.body.provider) : 'link';
  const joinUrl = clean(req.body.joinUrl, 500);
  if (provider !== 'livekit' && !/^https?:\/\//i.test(joinUrl)) {
    return res.status(400).json({ error: 'حط لينك الحصة (يبدأ بـ https://)' });
  }
  const session = await store.createSession(req.teacherId, {
    title,
    description: clean(req.body.description, 600),
    startsAt: when.toISOString(),
    durationMin: req.body.durationMin,
    provider,
    joinUrl
  });
  res.json({ session });
}));

app.delete('/api/sessions/:id', requireAuth, wrap(async (req, res) => {
  const ok = await store.deleteSession(req.teacherId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'الحصة مش موجودة' });
  res.json({ deleted: true });
}));

app.get('/api/sessions/:id/attendance', requireAuth, wrap(async (req, res) => {
  const rows = await store.sessionAttendance(req.teacherId, req.params.id);
  if (!rows) return res.status(404).json({ error: 'الحصة مش موجودة' });
  res.json({ attendance: rows });
}));

// A student taps join: the attendance row is written first, then the link is handed back.
app.post('/api/public/session/:id/join', wrap(async (req, res) => {
  const slug = req.query.slug ? normalizeSlug(req.query.slug) : tenantSlugFromRequest(req);
  if (!slug) return res.status(404).json({ error: 'المنصة مش موجودة' });
  const teacher = await store.findTeacherBySlug(slug);
  if (!teacher || !teacher.platform_name) return res.status(404).json({ error: 'المنصة مش موجودة' });
  if ((teacher.status || 'published') !== 'published') {
    return res.status(423).json({
      error: 'المنصة لسه مش منشورة',
      code: 'NOT_PUBLISHED',
      platform: { name: teacher.platform_name, logoEmoji: teacher.logo_emoji, brandColor: teacher.brand_color }
    });
  }
  const name = clean(req.body.studentName, 80);
  if (!name) return res.status(400).json({ error: 'اكتب اسمك الأول' });
  const session = await store.recordAttendance(teacher.id, req.params.id, {
    studentName: name,
    studentPhone: clean(req.body.studentPhone, 30)
  });
  if (!session) return res.status(404).json({ error: 'الحصة مش موجودة' });
  res.json({ joinUrl: session.join_url, title: session.title, startsAt: session.starts_at });
}));


/* ---------------- handouts (paid add-on) ---------------- */

app.get('/api/handouts', requireAuth, wrap(async (req, res) => {
  res.json({ handouts: await store.listHandouts(req.teacherId) });
}));

app.post('/api/handouts', requireAuth, wrap(async (req, res) => {
  const ok = await store.hasEntitlement(req.teacherId, 'handout_generator');
  if (!ok) {
    return res.status(402).json({
      error: 'مولّد الملازم إضافة مدفوعة — لازم تفعيلها الأول',
      code: 'PAYMENT_REQUIRED',
      service: 'handout_generator'
    });
  }
  const course = await store.getCourseWithLessons(req.teacherId, String(req.body.courseId || ''));
  if (!course) return res.status(404).json({ error: 'الكورس مش موجود' });
  if (!course.lessons.length) return res.status(400).json({ error: 'الكورس مفيهوش دروس — ضيف دروس الأول' });
  const content = await generateHandout({
    courseTitle: course.title,
    subject: course.description,
    lessons: course.lessons
  });
  const saved = await store.saveHandout(req.teacherId, {
    courseId: course.id,
    title: content.title,
    subtitle: content.subtitle,
    content
  });
  res.json({ handout: saved });
}));

app.patch('/api/handouts/:id', requireAuth, wrap(async (req, res) => {
  const updated = await store.updateHandout(req.teacherId, req.params.id, {
    title: req.body.title,
    subtitle: req.body.subtitle,
    content: req.body.content
  });
  if (!updated) return res.status(404).json({ error: 'الملزمة مش موجودة' });
  res.json({ handout: updated });
}));

app.get('/api/handouts/:id', requireAuth, wrap(async (req, res) => {
  const handout = await store.getHandout(req.teacherId, req.params.id);
  if (!handout) return res.status(404).json({ error: 'الملزمة مش موجودة' });
  res.json({ handout });
}));

app.delete('/api/handouts/:id', requireAuth, wrap(async (req, res) => {
  const ok = await store.deleteHandout(req.teacherId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'الملزمة مش موجودة' });
  res.json({ deleted: true });
}));

app.get('/api/overview', requireAuth, wrap(async (req, res) => {
  res.json({ overview: await store.overview(req.teacherId) });
}));

app.get('/health', (req, res) => res.json({ ok: true }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(dist, 'index.html'));
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'الملف أكبر من 4 ميجا' : 'مشكلة في رفع الملف' });
  }
  console.error(err);
  res.status(500).json({ error: err.message || 'خطأ في السيرفر' });
});


export default app;
