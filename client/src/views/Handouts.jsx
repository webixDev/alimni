import React, { useEffect, useState } from 'react';
import MindMap from '../components/MindMap.jsx';

export default function Handouts({ api }) {
  const [courses, setCourses] = useState([]);
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [courseId, setCourseId] = useState('');

  const load = async () => {
    try {
      const [c, h] = await Promise.all([api.listCourses(), api.listHandouts()]);
      setCourses(c.courses);
      setItems(h.handouts);
      if (!courseId && c.courses[0]) setCourseId(c.courses[0].id);
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { load(); }, []);

  const generate = async () => {
    setBusy(true); setError('');
    try {
      const { handout } = await api.createHandout({ courseId });
      await load();
      setOpen(handout.id);
    } catch (e) {
      setError(e.code === 'PAYMENT_REQUIRED' || /مدفوعة/.test(e.message)
        ? 'مولّد الملازم إضافة مدفوعة (٧٩ ج/شهر) — فعّلها من تبويب «منصتي» الأول.'
        : e.message);
    } finally { setBusy(false); }
  };

  return (
    <div>
      <h2>مولّد الملازم</h2>
      <p className="muted small" style={{ marginBottom: 14 }}>
        ملزمة مرتبة من دروس كورس: غلاف، ولكل درس نقاطه الأساسية وخريطة ذهنية مرسومة. تراجعها وتعدّلها قبل الطبع.
      </p>

      <div className="card row" style={{ marginBottom: 16 }}>
        <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)} style={{ maxWidth: 320 }}>
          {courses.length === 0 && <option value="">مفيش كورسات لسه</option>}
          {courses.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.title}</option>)}
        </select>
        <button className="btn btn--primary" disabled={!courseId || busy} onClick={generate}>
          {busy ? 'بنعمل الملزمة…' : 'اعمل ملزمة'}
        </button>
      </div>

      {error && <p className="error">{error}</p>}

      {items.length > 0 && (
        <div className="stack" style={{ marginBottom: 16 }}>
          {items.map((h) => (
            <div key={h.id} className="card row" style={{ justifyContent: 'space-between' }}>
              <span>{h.title}</span>
              <span className="row">
                <button className="btn btn--small" onClick={async () => {
                  const { handout } = await api.getHandout(h.id);
                  setOpen(handout);
                }}>افتح</button>
                <button className="btn btn--small btn--ghost" onClick={async () => {
                  if (!confirm('تحذف الملزمة؟')) return;
                  await api.deleteHandout(h.id); load();
                }}>حذف</button>
              </span>
            </div>
          ))}
        </div>
      )}

      {open && (
        <HandoutView
          api={api}
          handout={open}
          onClose={() => setOpen(null)}
          onSaved={(h) => setOpen(h)}
        />
      )}
    </div>
  );
}

function HandoutView({ api, handout, onClose, onSaved }) {
  const [data, setData] = useState(handout.content || {});
  const [title, setTitle] = useState(handout.title);
  const [subtitle, setSubtitle] = useState(handout.subtitle || '');
  const [busy, setBusy] = useState(false);

  const setLesson = (i, patch) => {
    const lessons = (data.lessons || []).map((l, idx) => (idx === i ? { ...l, ...patch } : l));
    setData({ ...data, lessons });
  };

  const save = async () => {
    setBusy(true);
    try {
      const { handout: updated } = await api.updateHandout(handout.id, { title, subtitle, content: { ...data, title, subtitle } });
      onSaved(updated);
    } finally { setBusy(false); }
  };

  return (
    <section className="handout">
      <div className="handout__bar">
        <button className="btn btn--small btn--ghost" onClick={onClose}>← رجوع</button>
        <button className="btn btn--small" onClick={save} disabled={busy}>{busy ? 'بنحفظ…' : 'احفظ التعديلات'}</button>
        <button className="btn btn--small btn--primary" onClick={() => window.print()}>تصدير PDF / طباعة</button>
      </div>

      <div className="sheet">
        <header className="sheet__cover">
          <input className="sheet__title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="sheet__subtitle" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="سطر تحت العنوان" />
        </header>

        {(data.lessons || []).map((l, i) => (
          <article key={i} className="sheet__lesson">
            <h3 className="sheet__h">{i + 1}. {l.title}</h3>
            <div className="sheet__grid">
              <ul className="sheet__points">
                {(l.points || []).map((p, pi) => (
                  <li key={pi}>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => {
                        const points = (l.points || []).map((x, xi) => (xi === pi ? e.target.textContent.trim() : x));
                        setLesson(i, { points });
                      }}
                    >{p}</span>
                  </li>
                ))}
              </ul>
              <MindMap center={l.mindMap?.center || l.title} branches={l.mindMap?.branches || []} />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
