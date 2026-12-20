import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const fmtDate = (iso) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(new Date(iso));
  } catch {
    return '';
  }
};

export default function Students() {
  const [students, setStudents] = useState(null);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(null);
  const [history, setHistory] = useState(null);
  const [q, setQ] = useState('');

  const load = () => api.students().then(({ students }) => setStudents(students)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const openStudent = async (s) => {
    setOpen(s);
    setHistory(null);
    try {
      const data = await api.student(s.id);
      setHistory(data);
    } catch (e) {
      setError(e.message);
    }
  };

  const doImport = async (e) => {
    e.preventDefault();
    setError('');
    setNote('');
    setBusy(true);
    try {
      const res = await api.importStudents(text);
      setNote(`اتضاف ${res.added} طالب${res.skipped ? ` · ${res.skipped} سطر اتخطى` : ''}`);
      setText('');
      setImporting(false);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const list = (students || []).filter((s) => {
    const term = q.trim();
    return !term || s.name.includes(term) || String(s.phone).includes(term);
  });

  return (
    <section>
      <div className="page__head">
        <div>
          <h1>الطلبة</h1>
          <p className="muted small">كل طالب في منصتك، ونتايجه في كل امتحان.</p>
        </div>
        <button className="btn btn--primary" onClick={() => { setImporting((v) => !v); setNote(''); }}>
          {importing ? 'إلغاء' : '+ ضيف طلبة'}
        </button>
      </div>

      {importing && (
        <form className="import" onSubmit={doImport}>
          <label className="field">
            <span>الصق أسماء وأرقام الطلبة — كل طالب في سطر</span>
            <textarea
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'محمد أحمد, 01012345678\nسارة علي, 01123456789\nيوسف حسن 01234567890'}
            />
          </label>
          <p className="muted small">بيتقبل فاصلة أو Tab أو مسافة. الاسم والرقم مطلوبين. لو الرقم موجود قبل كده، الاسم بيتحدّث.</p>
          <button className="btn btn--primary" disabled={busy || !text.trim()}>{busy ? 'بنضيف…' : 'ضيف الطلبة'}</button>
        </form>
      )}

      {note && <p className="ok-note">{note}</p>}
      {error && <p className="error">{error}</p>}

      {students && students.length > 0 && (
        <div className="students__search">
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر باسم أو رقم…" />
        </div>
      )}

      {students && students.length === 0 && !importing && (
        <div className="empty">
          <h2>لسه مفيش طلبة</h2>
          <p className="muted">الطلبة بيظهروا هنا أول ما يمتحنوا، أو ضيفهم بنفسك من «+ ضيف طلبة».</p>
        </div>
      )}

      {list.length > 0 && (
        <table className="table students__table">
          <thead>
            <tr><th>الطالب</th><th>الرقم</th><th>امتحانات</th><th>متوسط الدرجات</th><th>آخر نشاط</th><th /></tr>
          </thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td dir="ltr">{s.phone}</td>
                <td>{s.submissions || 0}</td>
                <td>{Number(s.avg_score) || 0}</td>
                <td className="muted small">{fmtDate(s.last_at) || '—'}</td>
                <td><button className="btn btn--small btn--ghost" onClick={() => openStudent(s)}>تاريخه</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {open && (
        <div className="student-hist">
          <div className="student-hist__head">
            <h2>{open.name}</h2>
            <button className="btn btn--small btn--ghost" onClick={() => { setOpen(null); setHistory(null); }}>إغلاق</button>
          </div>
          <p className="muted small" dir="ltr">{open.phone}</p>
          {!history && <p className="muted">بنحمّل…</p>}
          {history && history.submissions.length === 0 && <p className="muted">مفيش امتحانات مسلّمة لسه.</p>}
          {history && history.submissions.map((s) => (
            <div key={s.id} className="student-hist__row">
              <strong>{s.examTitle}</strong>
              <span className="muted small">{fmtDate(s.submittedAt)}</span>
              <span className="student-hist__score">{s.score} / {s.total}</span>
              <span className={`student-hist__pct ${s.percent >= 50 ? 'is-ok' : 'is-bad'}`}>{s.percent}%</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
