const BASE = process.env.BASE_URL;
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} — ${n}${d ? ' — ' + d : ''}`); };
const json = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { raw: t }; } };
const post = (p, b, h = {}) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b) });

const stamp = Date.now().toString().slice(-6);
const A = await json(await post('/api/auth/signup', { name: 'أ. محمد عبد المقصود', email: `a${stamp}@alimni.test`, password: 'secret123' }));
const B = await json(await post('/api/auth/signup', { name: 'أ. سارة', email: `b${stamp}@alimni.test`, password: 'secret123' }));
check('teacher A signup', !!A.token, A.error || '');
check('teacher B signup', !!B.token, B.error || '');
const loginA = await json(await post('/api/auth/login', { email: `a${stamp}@alimni.test`, password: 'secret123' }));
check('teacher can log in with the same password', !!loginA.token, loginA.error || '');
const badLogin = await json(await post('/api/auth/login', { email: `a${stamp}@alimni.test`, password: 'wrong-pass' }));
check('wrong password is rejected', !badLogin.token);
const authA = { Authorization: `Bearer ${A.token}` };
const authB = { Authorization: `Bearer ${B.token}` };

const gen = await json(await post('/api/generate', { subject: 'أحياء', grade: '3 ثانوي', topic: 'البناء الضوئي', count: 5, difficulty: 'mixed' }, authA));
const questions = gen.questions || [];
check('AI generated questions', questions.length >= 3, `${questions.length} ${gen.error || ''}`);

const created = await json(await post('/api/exams', { title: 'امتحان البناء الضوئي', subject: 'أحياء', grade: '3 ثانوي', questions }, authA));
const exam = created.exam;
check('exam created', !!exam?.id, created.error || '');

check('teacher B cannot read A exam', (await fetch(`${BASE}/api/exams/${exam.id}`, { headers: authB })).status === 404);
check('teacher B cannot read A report', (await fetch(`${BASE}/api/exams/${exam.id}/report`, { headers: authB })).status === 404);
check('teacher B cannot modify A exam', (await fetch(`${BASE}/api/exams/${exam.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authB }, body: JSON.stringify({ title: 'x', questions }) })).status === 404);

const pub = await json(await fetch(`${BASE}/api/public/exam/${exam.token}`));
const raw = JSON.stringify(pub);
check('student view hides answer keys', !/correctIndex|correct_index|modelAnswer|model_answer/.test(raw));
check('student view has no submissions', !/studentName|submissions/.test(raw));

const live = pub.exam.questions;
const answers = live.map((q) => q.type === 'mcq' ? { questionId: q.id, selectedIndex: 1, text: '' } : { questionId: q.id, selectedIndex: null, text: 'في البلاستيدات الخضراء' });
const s1 = await json(await post(`/api/public/exam/${exam.token}/submit`, { studentName: 'يوسف عبد الرحمن', studentPhone: '01000000001', answers }));
check('student submitted', !!s1.submissionId, s1.error || '');
const graded = await json(await post(`/api/submissions/${s1.submissionId}/grade`, {}, authA));
check('AI grading ran', Array.isArray(graded.answers) && graded.answers.every((a) => a.score != null), graded.error || '');

const q0 = live[0];
const ov = await json(await fetch(`${BASE}/api/submissions/${s1.submissionId}/answers/${q0.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authA }, body: JSON.stringify({ score: q0.points, feedback: 'اعتمدتها' }) }));
check('teacher override saved', ov.ok === true, ov.error || '');

const rep = await json(await fetch(`${BASE}/api/exams/${exam.id}/report`, { headers: authA }));
check('report has students', (rep.report?.students || []).length === 1);
check('report has per-question stats', (rep.report?.byQuestion || []).length === live.length);
check('report flags weak students', Array.isArray(rep.report?.behind));

const listB = await json(await fetch(`${BASE}/api/exams`, { headers: authB }));
check('teacher B sees no exams', (listB.exams || []).length === 0);

const html = await (await fetch(BASE + '/')).text();
const asset = (html.match(/\/assets\/[A-Za-z0-9._-]+\.js/) || [])[0];
const bundle = asset ? await (await fetch(BASE + asset)).text() : '';
check('no secrets in browser bundle', !!bundle && !/mongodb\+srv|postgresql:\/\/|GEMINI_API_KEY|AUTH_SECRET|AQ\.Ab8/.test(bundle), `asset ${asset}`);

console.log('\nSUMMARY ' + JSON.stringify({ passed: results.filter((r) => r.ok).length, total: results.length, failures: results.filter((r) => !r.ok).map((r) => r.n) }));
process.exit(results.every((r) => r.ok) ? 0 : 1);
