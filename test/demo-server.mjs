import EmbeddedPostgres from 'embedded-postgres';
import { spawn } from 'node:child_process';

const pgmem = new EmbeddedPostgres({ databaseDir: '/tmp/pgdata-'+Date.now(), user: 'postgres', password: 'postgres', port: 5433, persistent: false });
await pgmem.initialise();
await pgmem.start();
await pgmem.createDatabase('alimni');
const uri = 'postgresql://postgres:postgres@localhost:5433/alimni';
const port = process.env.PORT || 3000;

const server = spawn('node', ['server/index.js'], {
  env: { ...process.env, DATABASE_URL: uri, PGSSL: 'disable', AUTH_SECRET: process.env.AUTH_SECRET || 'demo-secret-alimni', PORT: String(port) },
  stdio: 'inherit'
});

const BASE = `http://127.0.0.1:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body, token) => {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body)
  });
  return res.json();
};

for (let i = 0; i < 60; i++) {
  try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {}
  await wait(500);
}

const demo = await post('/api/auth/signup', { name: 'أ. محمد عبد المقصود', email: 'demo@alimni.webix', password: 'Webix1234' });
console.log('demo teacher:', demo.teacher?.email || demo.error);

const questions = [
  { id: 'd1', type: 'mcq', text: 'أي غاز يمتصه النبات من الهواء أثناء البناء الضوئي؟', options: ['الأكسجين', 'ثاني أكسيد الكربون', 'النيتروجين', 'بخار الماء'], correctIndex: 1, points: 1, difficulty: 'easy', modelAnswer: '' },
  { id: 'd2', type: 'mcq', text: 'في أي عضية تحدث عملية البناء الضوئي؟', options: ['الميتوكوندريا', 'البلاستيدة الخضراء', 'الرايبوسوم', 'الفجوة العصارية'], correctIndex: 1, points: 1, difficulty: 'easy', modelAnswer: '' },
  { id: 'd3', type: 'mcq', text: 'ناتج عملية البناء الضوئي الذي يخرج للهواء هو:', options: ['ثاني أكسيد الكربون', 'الأكسجين', 'الجلوكوز', 'الكلوروفيل'], correctIndex: 1, points: 1, difficulty: 'medium', modelAnswer: '' },
  { id: 'd4', type: 'short', text: 'اذكر أهمية صبغة الكلوروفيل في البناء الضوئي.', options: [], correctIndex: null, points: 3, difficulty: 'medium', modelAnswer: 'الكلوروفيل يabsorb الضوء ويحوله لطاقة كيميائية تستخدم في تفاعلات البناء الضوئي.' },
  { id: 'd5', type: 'essay', text: 'اشرح الفرق بين التفاعلات الضوئية والتفاعلات اللاضوئية في البناء الضوئي.', options: [], correctIndex: null, points: 4, difficulty: 'hard', modelAnswer: 'التفاعلات الضوئية تحدث في الغرانا وتحتاج ضوء لتكوين ATP وNADPH، أما اللاضوئية ففي الستروما وتثبت ثاني أكسيد الكربون لتكوين الجلوكوز ولا تحتاج ضوء مباشر.' }
];

const created = await post('/api/exams', { title: 'امتحان البناء الضوئي', subject: 'أحياء', grade: '3 ثانوي', questions }, demo.token);
const exam = created.exam;
const { Client } = await import('pg');
const mc = new Client({ connectionString: uri });
await mc.connect();
await mc.query('UPDATE exams SET token=$1 WHERE id=$2', ['demo', exam.id]);
await mc.end();
exam.token = 'demo';
console.log('exam token: demo');

const students = [
  { name: 'يوسف عبد الرحمن', phone: '01011112222', picks: [1, 1, 1], shorts: ['الكلوروفيل يمتص الضوء ويحوله لطاقة', 'الضوئية في الغرانا واللاضوئية في الستروما'] },
  { name: 'مريم سامي', phone: '01033334444', picks: [1, 0, 1], shorts: ['صبغة خضراء', ''] },
  { name: 'أحمد فتحي', phone: '01055556666', picks: [0, 1, 2], shorts: ['', ''] }
];

for (const s of students) {
  const answers = exam.questions.map((q, i) => q.type === 'mcq'
    ? { questionId: q.id, selectedIndex: s.picks[i], text: '' }
    : { questionId: q.id, selectedIndex: null, text: s.shorts[i] || '' });
  const sub = await post(`/api/public/exam/${exam.token}/submit`, { studentName: s.name, studentPhone: s.phone, answers });

  if (s.name !== 'أحمد فتحي') {
    await post(`/api/submissions/${sub.submissionId}/grade`, {}, demo.token);
  }
}
console.log('seeded. open:', `${BASE}/exam/${exam.token}`);
console.log('teacher login: demo@alimni.webix / Webix1234');
