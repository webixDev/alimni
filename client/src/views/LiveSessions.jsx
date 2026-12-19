import React, { useEffect, useState } from 'react';

const PROVIDERS = [
  { key: 'zoom', label: 'Zoom' },
  { key: 'meet', label: 'Google Meet' },
  { key: 'youtube', label: 'YouTube Live' },
  { key: 'link', label: 'لينك تاني' }
];

export default function LiveSessions({ api }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ title: '', startsAt: '', durationMin: 60, provider: 'zoom', joinUrl: '', description: '' });
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [attendance, setAttendance] = useState([]);

  const load = () => api.listSessions().then(({ sessions }) => setItems(sessions)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api.createSession(form);
      setForm({ title: '', startsAt: '', durationMin: 60, provider: 'zoom', joinUrl: '', description: '' });
      load();
    } catch (err) { setError(err.message); }
  };

  const showAttendance = async (id) => {
    setOpen(id);
    try {
      const { attendance } = await api.sessionAttendance(id);
      setAttendance(attendance);
    } catch (e) { setError(e.message); }
  };

  return (
    <div>
      <h2>الحصص المباشرة</h2>
      <p className="muted small" style={{ marginBottom: 14 }}>
        حصة بموعد ولينك (Zoom / Meet / YouTube Live). الطالب بيدخل من منصتك بضغطة، والحضور بيتسجل تلقائي.
      </p>

      <form className="card" onSubmit={create} style={{ marginBottom: 18, display: 'grid', gap: 8 }}>
        <input className="input" placeholder="عنوان الحصة (مثال: مراجعة الوحدة الأولى)" value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <div className="row">
          <input className="input" type="datetime-local" value={form.startsAt}
            onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
          <input className="input" type="number" min="15" max="300" step="15" value={form.durationMin}
            onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })} style={{ width: 110 }} />
          <select className="input" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} style={{ width: 150 }}>
            {PROVIDERS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </div>
        <input className="input" dir="ltr" placeholder="https://zoom.us/j/..." value={form.joinUrl}
          onChange={(e) => setForm({ ...form, joinUrl: e.target.value })} />
        <button className="btn btn--primary btn--small" style={{ justifySelf: 'start' }}>+ حصة</button>
      </form>

      {error && <p className="error">{error}</p>}

      {items.length === 0 ? (
        <p className="muted">مفيش حصص مجدولة.</p>
      ) : (
        <div className="stack">
          {items.map((s) => (
            <article key={s.id} className="card">
              <div className="exam-card__top">
                <strong>{s.title}</strong>
                <span className="chip">{s.attendees} حاضر</span>
              </div>
              <p className="muted small">
                {new Date(s.starts_at).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })}
                {' · '}{s.duration_min} دقيقة · {PROVIDERS.find((p) => p.key === s.provider)?.label || s.provider}
              </p>
              <div className="exam-card__actions">
                <button className="btn btn--small" onClick={() => showAttendance(s.id)}>الحضور</button>
                <a className="btn btn--small btn--ghost" href={s.join_url} target="_blank" rel="noreferrer">افتح اللينك</a>
                <button className="btn btn--small btn--ghost" onClick={async () => {
                  if (!confirm('تحذف الحصة؟')) return;
                  await api.deleteSession(s.id); load();
                }}>حذف</button>
              </div>
              {open === s.id && (
                <div className="lessons">
                  {attendance.length === 0 ? <p className="muted small">محدش دخل لسه.</p> : (
                    <ul className="lessons__list">
                      {attendance.map((a, i) => (
                        <li key={i}><span className="muted small">{i + 1}.</span> {a.student_name}
                          <span className="muted small">{new Date(a.joined_at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
