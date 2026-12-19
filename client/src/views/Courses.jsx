import React, { useEffect, useState } from 'react';

export default function Courses({ api }) {
  const [courses, setCourses] = useState([]);
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState({ title: '', description: '', emoji: '📚' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.listCourses().then(({ courses }) => setCourses(courses)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setBusy(true);
    try {
      const { course } = await api.createCourse(form);
      setForm({ title: '', description: '', emoji: '📚' });
      await load();
      setOpen(course.id);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div>
      <h2>الكورسات</h2>
      <p className="muted small" style={{ marginBottom: 14 }}>كل كورس بيظهر على منصتك بدروسه، والطالب يذاكر منه من غير ما يعمل حساب.</p>

      <form className="card" onSubmit={create} style={{ marginBottom: 18 }}>
        <div className="row">
          <input className="input" placeholder="اسم الكورس (مثال: الأحياء — الفصل الأول)" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input className="input input--emoji" value={form.emoji} maxLength={4}
            onChange={(e) => setForm({ ...form, emoji: e.target.value })} />
          <button className="btn btn--primary" disabled={busy}>+ كورس</button>
        </div>
        <input className="input" placeholder="وصف قصير (اختياري)" value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })} style={{ marginTop: 8 }} />
      </form>

      {error && <p className="error">{error}</p>}

      {courses.length === 0 ? (
        <p className="muted">لسه مفيش كورسات. اعمل أول كورس من فوق.</p>
      ) : (
        <div className="grid">
          {courses.map((c) => (
            <article key={c.id} className="card">
              <div className="exam-card__top">
                <h3>{c.emoji} {c.title}</h3>
                <span className="chip">{c.lessons} درس</span>
              </div>
              {c.description && <p className="muted small">{c.description}</p>}
              <div className="exam-card__actions">
                <button className="btn btn--small" onClick={() => setOpen(open === c.id ? null : c.id)}>
                  {open === c.id ? 'اقفل' : 'الدروس'}
                </button>
                <button className="btn btn--small btn--ghost" onClick={async () => {
                  if (!confirm('تحذف الكورس بدروسه؟')) return;
                  await api.deleteCourse(c.id); load();
                }}>حذف</button>
              </div>
              {open === c.id && <Lessons api={api} courseId={c.id} onChange={load} />}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function Lessons({ api, courseId, onChange }) {
  const [course, setCourse] = useState(null);
  const [form, setForm] = useState({ title: '', body: '', videoUrl: '' });
  const [error, setError] = useState('');

  const load = () => api.getCourse(courseId).then(({ course }) => setCourse(course)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [courseId]);

  const add = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    try {
      await api.addLesson(courseId, form);
      setForm({ title: '', body: '', videoUrl: '' });
      await load(); onChange && onChange();
    } catch (err) { setError(err.message); }
  };

  if (!course) return <p className="muted small">بنجيب الدروس…</p>;

  return (
    <div className="lessons">
      <ul className="lessons__list">
        {course.lessons.map((l, i) => (
          <li key={l.id}>
            <span className="muted small">{i + 1}.</span> {l.title}
            <button className="btn btn--tiny btn--ghost" onClick={async () => { await api.deleteLesson(l.id); load(); onChange && onChange(); }}>حذف</button>
          </li>
        ))}
        {course.lessons.length === 0 && <li className="muted small">مفيش دروس لسه.</li>}
      </ul>
      <form onSubmit={add} className="lessons__form">
        <input className="input" placeholder="عنوان الدرس" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <input className="input" placeholder="لينك فيديو (اختياري)" dir="ltr" value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} />
        <textarea className="input" rows={3} placeholder="نص الدرس أو الملخص" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        <button className="btn btn--small btn--primary">+ درس</button>
      </form>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
