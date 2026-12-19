import EmbeddedPostgres from 'embedded-postgres';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const KEY = process.env.GEMINI_API_KEY;
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ' — ' + detail : ''}`);
};

const json = async (res) => {
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { raw: text }; }
};

async function main() {
  let pgmem = null;
  let uri = process.env.DATABASE_URL;
  if (!uri) {
    pgmem = new EmbeddedPostgres({ databaseDir: '/tmp/pgdata-' + Date.now(), user: 'postgres', password: 'postgres', port: 5433, persistent: false });
    await pgmem.initialise();
    await pgmem.start();
    await pgmem.createDatabase('alimni');
    uri = 'postgresql://postgres:postgres@localhost:5433/alimni';
  } else {
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: uri, ssl: { rejectUnauthorized: false } });
    await c.connect();
    await c.query('DROP TABLE IF EXISTS submissions, exams, teachers CASCADE');
    await c.end();
    console.log('using external DATABASE_URL, tables reset');
  }
  console.log('mongo up');

  const server = spawn('node', ['server/index.js'], {
    env: { ...process.env, DATABASE_URL: uri, PGSSL: 'disable', AUTH_SECRET: 'test-secret', GEMINI_API_KEY: KEY, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stderr.on('data', (d) => process.stderr.write('[server] ' + d));

  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }

  const A = await json(await fetch(`${BASE}/api/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'أ. محمد عبد المقصود', email: 'teacher.a@example.com', password: 'secret123' }) }));
  const B = await json(await fetch(`${BASE}/api/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'أ. سارة', email: 'teacher.b@example.com', password: 'secret123' }) }));
  check('teacher A signup', !!A.token, A.error || '');
  check('teacher B signup', !!B.token, B.error || '');
  const loginA = await json(await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'teacher.a@example.com', password: 'secret123' }) }));
  check('teacher can log in with the same password', !!loginA.token, loginA.error || '');
  const authA = { 'Content-Type': 'application/json', Authorization: `Bearer ${A.token}` };
  const authB = { 'Content-Type': 'application/json', Authorization: `Bearer ${B.token}` };

  let questions = [];
  if (KEY) {
    const gen = await json(await fetch(`${BASE}/api/generate`, {
      method: 'POST', headers: authA,
      body: JSON.stringify({ subject: 'أحياء', grade: '3 ثانوي', topic: 'البناء الضوئي — أحياء 3 ثانوي، الفصل الثالث', count: 5, difficulty: 'mixed' })
    }));
    questions = gen.questions || [];
    check('AI generated questions', questions.length >= 3, `${questions.length} questions ${gen.error || ''}`);
  } else {
    check('AI generation skipped (no key)', false, 'GEMINI_API_KEY missing');
  }
  if (!questions.length) {
    questions = [
      { id: 'q1', type: 'mcq', text: 'أي غاز يمتصه النبات في البناء الضوئي؟', options: ['الأكسجين', 'ثاني أكسيد الكربون', 'النيتروجين', 'الهيدروجين'], correctIndex: 1, points: 1, difficulty: 'easy', modelAnswer: '' },
      { id: 'q2', type: 'short', text: 'اذكر مكان حدوث البناء الضوئي في الورقة.', options: [], correctIndex: null, points: 3, difficulty: 'medium', modelAnswer: 'في البلاستيدات الخضراء داخل خلايا النسيج العمادي' }
    ];
  }

  const created = await json(await fetch(`${BASE}/api/exams`, { method: 'POST', headers: authA, body: JSON.stringify({ title: 'امتحان البناء الضوئي', subject: 'أحياء', grade: '3 ثانوي', questions }) }));
  const exam = created.exam;
  check('exam created', !!exam?._id, created.error || '');
  const token = exam.token;

  const crossRead = await fetch(`${BASE}/api/exams/${exam._id}`, { headers: authB });
  check('teacher B cannot read teacher A exam', crossRead.status === 404, `status ${crossRead.status}`);
  const crossReport = await fetch(`${BASE}/api/exams/${exam._id}/report`, { headers: authB });
  check('teacher B cannot read A report', crossReport.status === 404, `status ${crossReport.status}`);
  const crossPatch = await fetch(`${BASE}/api/exams/${exam._id}`, { method: 'PATCH', headers: authB, body: JSON.stringify({ title: 'hacked', questions }) });
  check('teacher B cannot modify A exam', crossPatch.status === 404, `status ${crossPatch.status}`);

  const pub = await json(await fetch(`${BASE}/api/public/exam/${token}`));
  const pubRaw = JSON.stringify(pub);
  const leaksKey = /correctIndex|correct_index|modelAnswer|model_answer/.test(pubRaw);
  check('student view hides answer keys', !leaksKey, leaksKey ? 'LEAK' : 'clean');
  check('student view has no submissions', !/studentName|submissions/.test(pubRaw));

  const liveQuestions = pub.exam.questions;
  const answers1 = liveQuestions.map((q, i) => q.type === 'mcq'
    ? { questionId: q.id, selectedIndex: q.correctIndex ?? 0, text: '' }
    : { questionId: q.id, selectedIndex: null, text: i === 1 ? 'في البلاستيدات الخضراء داخل الورقة' : 'إجابة قصيرة' });
  const s1 = await json(await fetch(`${BASE}/api/public/exam/${token}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentName: 'يوسف عبد الرحمن', studentPhone: '01000000001', answers: answers1 }) }));
  check('student 1 submitted', !!s1.submissionId, s1.error || '');
  const s2 = await json(await fetch(`${BASE}/api/public/exam/${token}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentName: 'مريم سامي', studentPhone: '01000000002', answers: [] }) }));
  check('student 2 submitted (empty answers)', !!s2.submissionId, s2.error || '');

  if (KEY) {
    const graded = await json(await fetch(`${BASE}/api/submissions/${s1.submissionId}/grade`, { method: 'POST', headers: authA }));
    check('AI grading ran', Array.isArray(graded.answers) && graded.answers.every((a) => a.score != null), graded.error || JSON.stringify(graded.totals || {}));
  } else {
    check('AI grading skipped (no key)', false);
  }

  const firstQ = liveQuestions[0];
  const ov = await json(await fetch(`${BASE}/api/submissions/${s1.submissionId}/answers/${firstQ.id}`, { method: 'PATCH', headers: authA, body: JSON.stringify({ score: firstQ.points, feedback: 'اعتمدتها بعد المراجعة' }) }));
  check('teacher override saved', ov.ok === true, ov.error || '');

  const rep = await json(await fetch(`${BASE}/api/exams/${exam._id}/report`, { headers: authA }));
  const r = rep.report || {};
  check('report has students', (r.students || []).length === 2, `students=${(r.students || []).length}`);
  check('report has per-question stats', (r.byQuestion || []).length === liveQuestions.length);
  check('report identifies weak students', Array.isArray(r.behind), `behind=${(r.behind || []).length}`);

  const listB = await json(await fetch(`${BASE}/api/exams`, { headers: authB }));
  check('teacher B sees no exams', (listB.exams || []).length === 0, `count=${(listB.exams || []).length}`);

  const distDir = path.join(process.cwd(), 'dist', 'assets');
  const bundle = fs.readdirSync(distDir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(distDir, f), 'utf8')).join('\n');
  const secretLeak = (KEY && bundle.includes(KEY.slice(0, 12))) || /mongodb\+srv|GEMINI_API_KEY|AUTH_SECRET/.test(bundle);
  check('no secrets in browser bundle', !secretLeak);

  console.log('\nSUMMARY ' + JSON.stringify({ passed: results.filter((x) => x.ok).length, total: results.length, failures: results.filter((x) => !x.ok).map((x) => x.name) }));
  server.kill();
  if (pgmem) await pgmem.stop();
  process.exit(results.every((x) => x.ok) ? 0 : 1);
}

main().catch((err) => { console.error('TEST ERROR', err); process.exit(1); });
