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

const post = (p, body, headers = {}) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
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
    env: { ...process.env, DATABASE_URL: uri, PGSSL: 'disable', AUTH_SECRET: 'test-secret', GEMINI_API_KEY: KEY, PORT: String(PORT), BASE_DOMAIN: 'alimni.test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stderr.on('data', (d) => process.stderr.write('[server] ' + d));

  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }

  // direct DB handle only for setup steps the admin would do by hand (activation)
  const { default: pgClient } = await import('pg');
  const db = new pgClient.Client({ connectionString: uri, ssl: uri.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined });
  await db.connect();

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

  // ---- multi-tenant: onboarding, slug uniqueness, host routing ----
  const onA = await json(await post('/api/onboarding', { platformName: 'أكاديمية النور', slug: 'elnour', brandColor: '#1d4ed8', logoEmoji: '🧪', tagline: 'أحياء 3 ثانوي' }, authA));
  check('teacher A onboarding sets slug', onA.teacher?.slug === 'elnour', onA.error || '');
  const onB = await json(await post('/api/onboarding', { platformName: 'منصة سارة', slug: 'sara', brandColor: '#be123c', logoEmoji: '📐' }, authB));
  check('teacher B onboarding sets its own slug', onB.teacher?.slug === 'sara', onB.error || '');

  // the funnel: a new platform is a draft until it is activated (auto-approved in this build)
  const draftPublic = await json(await fetch(`${BASE}/api/public/site?slug=elnour`));
  check('a fresh platform is not live for students', draftPublic.code === 'NOT_PUBLISHED', `status ${draftPublic.error || 'live'}`);
  const actA = await json(await post('/api/activation/request', { note: 'test' }, authA));
  check('teacher can activate the platform', actA.ok === true && actA.published === true, JSON.stringify(actA).slice(0, 80));
  const actAgain = await json(await post('/api/activation/request', { note: 'again' }, authA));
  check('an already live platform refuses another activation', actAgain.error != null, JSON.stringify(actAgain).slice(0, 80));
  const queueBlocked = await fetch(`${BASE}/api/admin/requests`, { headers: authA });
  check('activation queue is admin only', queueBlocked.status === 403);
  const liveNow = await json(await fetch(`${BASE}/api/public/site?slug=elnour`));
  check('an activated platform goes live', liveNow.site?.slug === 'elnour', liveNow.error || '');
  await post('/api/activation/request', { note: 'test' }, authB);

  const dup = await json(await post('/api/onboarding', { platformName: 'محاولة', slug: 'elnour' }, authB));
  check('a taken slug is refused for another teacher', dup.error != null, dup.error || 'accepted (bad)');
  const reserved = await json(await post('/api/onboarding', { platformName: 'x', slug: 'www' }, authB));
  check('reserved slug refused', reserved.error != null);

  const siteA = await json(await fetch(`${BASE}/api/public/site?slug=elnour`));
  check('public site renders A platform', siteA.site?.platformName === 'أكاديمية النور', siteA.error || '');
  check('A platform lists only A exams', (siteA.site?.exams || []).length === 1);
  const hostGet = (host) => new Promise((resolve, reject) => {
    import('node:http').then(({ default: http }) => {
      const req = http.request({ host: '127.0.0.1', port: PORT, path: '/api/public/site', headers: { Host: host } }, (r) => {
        let data = '';
        r.on('data', (c) => (data += c));
        r.on('end', () => { try { resolve({ status: r.statusCode, body: JSON.parse(data) }); } catch { resolve({ status: r.statusCode, body: {} }); } });
      });
      req.on('error', reject);
      req.end();
    });
  });
  const siteByHost = (await hostGet('elnour.alimni.test')).body;
  check('subdomain Host resolves to the right platform', siteByHost.site?.slug === 'elnour', JSON.stringify(siteByHost).slice(0, 80));
  const siteBHost = (await hostGet('sara.alimni.test')).body;
  check('other subdomain resolves to the other platform', siteBHost.site?.slug === 'sara');
  check('unknown subdomain 404s', (await hostGet('ghost.alimni.test')).status === 404);
  const siteB = await json(await fetch(`${BASE}/api/public/site?slug=sara`));
  check('B platform lists none of A exams', (siteB.site?.exams || []).length === 0);
  const crossSite = await json(await fetch(`${BASE}/api/exams`, { headers: authB }));
  check('B dashboard still empty after onboarding', (crossSite.exams || []).length === 0);


  // ---- builder: functional services, tenant scoped ----
  const svcA = await json(await fetch(`${BASE}/api/services`, { headers: authA }));
  check('A gets the service catalog', (svcA.services || []).length === 7, JSON.stringify(svcA).slice(0, 60));
  check('free services are live, paid and unready ones start off',
    (svcA.services || []).filter((s) => s.enabled).length === 4
      && svcA.services.find((s) => s.key === 'ai_assistant')?.ready === false
      && svcA.services.find((s) => s.key === 'courses')?.enabled === false);

  // A buys the courses add-on through the demo checkout before using it
  const buyA = await json(await post('/api/services/courses/purchase', { provider: 'demo' }, authA));
  check('A pays for the courses add-on (demo)', !!buyA.payment?.reference, JSON.stringify(buyA).slice(0, 60));
  await fetch(`${BASE}/api/services`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authA },
    body: JSON.stringify({ items: svcA.services.map((s) => ({ key: s.key, enabled: s.included || s.key === 'courses', position: s.position, title: s.title })) })
  });

  const courseA = await json(await post('/api/courses', { title: 'الأحياء — الفصل الأول', description: 'منهج كامل', emoji: '🧬' }, authA));
  check('A creates a course', !!courseA.course?.id, courseA.error || '');
  const lessonA = await json(await post(`/api/courses/${courseA.course.id}/lessons`, { title: 'البناء الضوئي', body: 'شرح مبسط', videoUrl: 'https://example.com/v' }, authA));
  check('A adds a lesson', !!lessonA.lesson?.id, lessonA.error || '');
  const annA = await json(await post('/api/announcements', { title: 'امتحان السبت', body: 'الوحدة الأولى' }, authA));
  check('A posts an announcement', !!annA.announcement?.id);

  const siteA2 = await json(await fetch(`${BASE}/api/public/site?slug=elnour`));
  check('A platform shows its course', (siteA2.site?.courses || []).length === 1);
  check('A platform shows its announcement', (siteA2.site?.announcements || []).length === 1);
  const pubCourse = await json(await fetch(`${BASE}/api/public/course/${courseA.course.id}?slug=elnour`));
  check('student can open A course lessons', (pubCourse.course?.lessons || []).length === 1, JSON.stringify(pubCourse).slice(0, 60));
  const pubCourseWrongTenant = await fetch(`${BASE}/api/public/course/${courseA.course.id}?slug=sara`);
  check('A course is not reachable through another tenant slug', pubCourseWrongTenant.status === 404);

  const courseCrossRead = await fetch(`${BASE}/api/courses/${courseA.course.id}`, { headers: authB });
  check('B cannot open A course by id', courseCrossRead.status === 404);
  const courseCrossDelete = await fetch(`${BASE}/api/courses/${courseA.course.id}`, { method: 'DELETE', headers: authB });
  check('B cannot delete A course', courseCrossDelete.status === 404);
  const lessonCross = await fetch(`${BASE}/api/lessons/${lessonA.lesson.id}`, { method: 'DELETE', headers: authB });
  check('B cannot delete A lesson', lessonCross.status === 404);
  const annCross = await fetch(`${BASE}/api/announcements/${annA.announcement.id}`, { method: 'DELETE', headers: authB });
  check('B cannot delete A announcement', annCross.status === 404);

  const siteB2 = await json(await fetch(`${BASE}/api/public/site?slug=sara`));
  check('B platform has none of A content', (siteB2.site?.courses || []).length === 0 && (siteB2.site?.announcements || []).length === 0);

  // A closes the courses service -> it disappears from A's public platform, B keeps its own settings
  const svcOff = await json(await fetch(`${BASE}/api/services`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authA },
    body: JSON.stringify({ items: svcA.services.map((s) => ({ key: s.key, enabled: s.included, position: s.position, title: s.title })) })
  }));
  check('A saves builder state', svcOff.services?.find((s) => s.key === 'courses')?.enabled === false, JSON.stringify(svcOff).slice(0, 80));
  const siteA3 = await json(await fetch(`${BASE}/api/public/site?slug=elnour`));
  check('closed service is hidden on the platform', (siteA3.site?.courses || []).length === 0);
  const svcB = await json(await fetch(`${BASE}/api/services`, { headers: authB }));
  check('B builder state is untouched by A', svcB.services?.find((s) => s.key === 'courses')?.enabled === false);
  const aiOn = await json(await fetch(`${BASE}/api/services`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authB },
    body: JSON.stringify({ items: svcB.services.map((s) => ({ key: s.key, enabled: s.included, position: s.position, title: s.title })) })
  }));
  check('an unready service cannot be switched on', aiOn.services?.find((s) => s.key === 'ai_assistant')?.enabled === false);
  check('paid services start switched off', svcB.services.find((s) => s.key === 'courses')?.enabled === false);

  // ---- add-on pricing: real numbers from the catalog, demo billing ----
  const priced = await json(await fetch(`${BASE}/api/services`, { headers: authB }));
  const coursesSvc = priced.services.find((s) => s.key === 'courses');
  check('catalog carries a real price for the paid add-on', coursesSvc.price === 99 && coursesSvc.included === false, JSON.stringify(coursesSvc));
  check('billing is labelled demo', priced.billing?.mode === 'demo');
  // turning a paid service on WITHOUT paying must be refused by the server
  const unpaid = await fetch(`${BASE}/api/services`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authB },
    body: JSON.stringify({ items: priced.services.map((s) => ({ key: s.key, enabled: s.key === 'courses', position: s.position, title: s.title })) })
  });
  const unpaidBody = await json(unpaid);
  check('paid service cannot be enabled without payment', unpaid.status === 402 && unpaidBody.code === 'PAYMENT_REQUIRED', `${unpaid.status} ${JSON.stringify(unpaidBody).slice(0, 60)}`);
  const stillOff = await json(await fetch(`${BASE}/api/services`, { headers: authB }));
  check('the unpaid service stayed off', stillOff.services.find((s) => s.key === 'courses')?.enabled === false, JSON.stringify(stillOff.services.find((s) => s.key === 'courses')));

  const paid = await json(await post('/api/services/courses/purchase', { provider: 'demo' }, authB));
  check('demo checkout writes a payment record', !!paid.payment?.reference && paid.payment.amount === 99, JSON.stringify(paid).slice(0, 80));
  check('demo checkout is labelled demo', paid.payment?.mode === 'demo' && paid.payment?.provider === 'demo');
  const addOn = await json(await fetch(`${BASE}/api/services`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authB },
    body: JSON.stringify({ items: priced.services.map((s) => ({ key: s.key, enabled: s.key === 'courses', position: s.position, title: s.title })) })
  }));
  check('after paying, the service turns on', addOn.services?.find((s) => s.key === 'courses')?.enabled === true, JSON.stringify(addOn).slice(0, 80));
  check('enabling the paid add-on totals its price', addOn.addonTotal === 99, String(addOn.addonTotal));
  const addOff = await json(await fetch(`${BASE}/api/services`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authB },
    body: JSON.stringify({ items: priced.services.map((s) => ({ key: s.key, enabled: false, position: s.position, title: s.title })) })
  }));
  check('switching it off clears the total', addOff.addonTotal === 0, String(addOff.addonTotal));

  // ---- video lessons: provider-neutral (youtube today) ----
  const ytLesson = await json(await post(`/api/courses/${courseA.course.id}/lessons`, {
    title: 'فيديو البناء الضوئي', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  }, authA));
  check('youtube link is stored as provider + ref', !!ytLesson.lesson?.id);
  const pubCourse2 = await json(await fetch(`${BASE}/api/public/course/${courseA.course.id}?slug=elnour`));
  const yt = (pubCourse2.course?.lessons || []).find((l) => l.videoProvider === 'youtube');
  check('public course exposes a youtube embed url', !!yt && yt.videoRef === 'dQw4w9WgXcQ' && yt.embedUrl.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'), JSON.stringify(yt || {}).slice(0, 80));

  // ---- live sessions (phase 1): scheduled, joinable, attendance recorded ----
  const soon = new Date(Date.now() + 3600_000).toISOString();
  const sessA = await json(await post('/api/sessions', { title: 'مراجعة الوحدة الأولى', startsAt: soon, durationMin: 60, provider: 'zoom', joinUrl: 'https://zoom.us/j/123' }, authA));
  check('A schedules a live session', !!sessA.session?.id, sessA.error || '');
  const badUrl = await fetch(`${BASE}/api/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...authA }, body: JSON.stringify({ title: 'x', startsAt: soon, provider: 'zoom', joinUrl: 'not-a-url' }) });
  check('a session without a real link is refused', badUrl.status === 400);
  const siteSess = await json(await fetch(`${BASE}/api/public/site?slug=elnour`));
  check('the platform lists the upcoming session', (siteSess.site?.sessions || []).length >= 1);
  const join = await json(await post(`/api/public/session/${sessA.session.id}/join?slug=elnour`, { studentName: 'يوسف', studentPhone: '0100' }));
  check('student join returns the link', join.joinUrl === 'https://zoom.us/j/123', JSON.stringify(join).slice(0, 60));
  const att = await json(await fetch(`${BASE}/api/sessions/${sessA.session.id}/attendance`, { headers: authA }));
  check('attendance is recorded for the teacher', (att.attendance || []).length === 1 && att.attendance[0].student_name === 'يوسف');
  const attB = await fetch(`${BASE}/api/sessions/${sessA.session.id}/attendance`, { headers: authB });
  check('another teacher cannot read the attendance', attB.status === 404);
  const joinB = await post(`/api/public/session/${sessA.session.id}/join?slug=sara`, { studentName: 'x' });
  check('a session cannot be joined through another tenant slug', joinB.status === 404);
  const delCross = await fetch(`${BASE}/api/sessions/${sessA.session.id}`, { method: 'DELETE', headers: authB });
  check('another teacher cannot delete the session', delCross.status === 404);

  // ---- handout generator: paid add-on, real AI content, tenant scoped ----
  const handNoPay = await fetch(`${BASE}/api/handouts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authB },
    body: JSON.stringify({ courseId: courseA.course.id })
  });
  check('handout generator is locked without payment', handNoPay.status === 402 || handNoPay.status === 404, `status ${handNoPay.status}`);
  await post('/api/services/handout_generator/purchase', { provider: 'demo' }, authA);
  const handA = await json(await post('/api/handouts', { courseId: courseA.course.id }, authA));
  check('handout generated for A course', !!handA.handout?.id, handA.error || '');
  const hContent = handA.handout?.content || {};
  check('handout has a lesson with points and a mind map', !!hContent.lessons?.[0]?.points?.length && !!hContent.lessons?.[0]?.mindMap?.branches?.length, JSON.stringify(hContent).slice(0, 80));
  const handCross = await fetch(`${BASE}/api/handouts/${handA.handout.id}`, { headers: authB });
  check('another teacher cannot open the handout', handCross.status === 404);
  const handEdit = await json(await fetch(`${BASE}/api/handouts/${handA.handout.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authA },
    body: JSON.stringify({ title: 'ملزمة معدلة' })
  }));
  check('teacher edits the handout before printing', handEdit.handout?.title === 'ملزمة معدلة');

  const examFull = await json(await fetch(`${BASE}/api/exams/${exam.id}`, { headers: authA }));
  const mcqSaved = (examFull.exam.questions || []).filter((q) => q.type === 'mcq');
  check('MCQ answer keys survive save (camelCase)', mcqSaved.every((q) => q.correctIndex != null && q.options.length > 0), JSON.stringify(mcqSaved[0] || {}).slice(0, 120));
  check('model answers survive save', (examFull.exam.questions || []).filter((q) => q.type !== 'mcq').every((q) => !!q.modelAnswer));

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
  const s1 = await json(await fetch(`${BASE}/api/public/exam/${token}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentName: 'يوسف عبد الرحمن', studentPhone: '01000000001',
        focusLost: 2, answers: answers1 }) }));
  check('student 1 submitted', !!s1.submissionId, s1.error || '');
  const s2 = await json(await fetch(`${BASE}/api/public/exam/${token}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentName: 'مريم سامي', studentPhone: '01000000002',
        focusLost: 3, answers: [] }) }));
  check('student 2 submitted (empty answers)', !!s2.submissionId, s2.error || '');

  if (KEY) {
    const graded = await json(await fetch(`${BASE}/api/submissions/${s1.submissionId}/grade`, { method: 'POST', headers: authA }));
    check('AI grading ran', Array.isArray(graded.answers) && graded.answers.every((a) => a.score != null), graded.error || JSON.stringify(graded.totals || {}));
  } else {
    check('AI grading skipped (no key)', false);
  }

  // results: only the per-submission link works; the name+phone lookup is gone
  check('submission carries its own result link', typeof s1.resultToken === 'string' && s1.resultToken.length >= 32, String(s1.resultToken || '').slice(0, 8));
  const res1 = await json(await fetch(`${BASE}/api/public/result/${s1.resultToken}`));
  check('a result link resolves for its own submission', res1.result?.student?.name === 'يوسف عبد الرحمن', res1.error || '');
  const badToken = await fetch(`${BASE}/api/public/result/${'a'.repeat(32)}`);
  check('an unknown result token 404s', badToken.status === 404);
  const portal = await fetch(`${BASE}/api/public/site/elnour/results?name=${encodeURIComponent('يوسف عبد الرحمن')}&phone=01000000001`);
  check('the name + phone lookup is closed', portal.status === 410, `status ${portal.status}`);
  const otherResult = await json(await fetch(`${BASE}/api/public/result/${s2.resultToken}`));
  check('one link never returns another student', otherResult.result?.student?.name === 'مريم سامي', otherResult.error || '');

  const firstQ = liveQuestions[0];
  const ov = await json(await fetch(`${BASE}/api/submissions/${s1.submissionId}/answers/${firstQ.id}`, { method: 'PATCH', headers: authA, body: JSON.stringify({ score: firstQ.points, feedback: 'اعتمدتها بعد المراجعة' }) }));
  check('teacher override saved', ov.ok === true, ov.error || '');

  const rep = await json(await fetch(`${BASE}/api/exams/${exam._id}/report`, { headers: authA }));
  const r = rep.report || {};
  check('report has students', (r.students || []).length === 2, `students=${(r.students || []).length}`);
  check('report has per-question stats', (r.byQuestion || []).length === liveQuestions.length);
  check('tab switches are recorded per student', (r.students || []).some((st) => st.focusLost >= 2), JSON.stringify((r.students || []).map((x) => x.focusLost)));
  check('report identifies weak students', Array.isArray(r.behind), `behind=${(r.behind || []).length}`);

  const listB = await json(await fetch(`${BASE}/api/exams`, { headers: authB }));
  check('teacher B sees no exams', (listB.exams || []).length === 0, `count=${(listB.exams || []).length}`);

  // ---- super admin ----
  const noAdmin = await fetch(`${BASE}/api/admin/overview`, { headers: authA });
  check('admin overview blocked for normal teacher', noAdmin.status === 403, 'status=' + noAdmin.status);
  const noAdminDetail = await fetch(`${BASE}/api/admin/teachers/${A.teacher.id}`, { headers: authA });
  check('admin teacher detail blocked for normal teacher', noAdminDetail.status === 403, 'status=' + noAdminDetail.status);

  const { default: pgAdmin } = await import('pg');
  const adm = new pgAdmin.Client({ connectionString: uri, ssl: uri.includes('localhost') ? false : { rejectUnauthorized: false } });
  await adm.connect();
  await adm.query("UPDATE teachers SET role='super_admin' WHERE email='teacher.a@example.com'");
  await adm.end();

  const ovA = await json(await fetch(`${BASE}/api/admin/overview`, { headers: authA }));
  check('admin overview lists every teacher', (ovA.teachers || []).length >= 2, 'n=' + (ovA.teachers || []).length);
  check('admin summary has totals', !!(ovA.summary && ovA.summary.total >= 2 && typeof ovA.summary.platforms === 'number' && typeof ovA.summary.today === 'number'), JSON.stringify(ovA.summary));
  check('admin rows carry counts and signup date', (ovA.teachers || []).every((t) => t.created_at && typeof t.exams === 'number' && typeof t.students === 'number'));

  const detailA = await json(await fetch(`${BASE}/api/admin/teachers/${A.teacher.id}`, { headers: authA }));
  check('admin teacher detail returns platform and services', !!(detailA.teacher && detailA.counts && Array.isArray(detailA.services)), detailA.error || '');
  const stillBlocked = await fetch(`${BASE}/api/admin/overview`, { headers: authB });
  check('other teachers stay blocked', stillBlocked.status === 403, 'status=' + stillBlocked.status);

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
