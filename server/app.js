import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import { hashPassword, verifyPassword, signToken, requireAuth, newToken } from './auth.js';
import { generateQuestions, gradeAnswer, normalizeQuestion, AiKeyMissing } from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 4 } });

app.use(express.json({ limit: '2mb' }));
app.set('trust proxy', 1);

const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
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
  const teacher = await store.createTeacher({ name, email, passwordHash: hashPassword(password) });
  res.json({ token: signToken({ id: teacher.id }), teacher: { id: teacher.id, name: teacher.name, email: teacher.email } });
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
    teacher: { id: teacher.id, name: teacher.name, email: teacher.email }
  });
}));

app.get('/api/me', requireAuth, wrap(async (req, res) => {
  const teacher = await store.findTeacherById(req.teacherId);
  if (!teacher) return res.status(401).json({ error: 'الحساب مش موجود' });
  res.json({ teacher });
}));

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
    questions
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

  const id = await store.createSubmission({
    examId: exam.id,
    teacherId: exam.teacherId,
    studentName,
    studentPhone,
    answers
  });
  res.json({ ok: true, submissionId: id });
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
