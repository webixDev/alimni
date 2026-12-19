import React, { useEffect, useState } from 'react';

export default function Announcements({ api }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ title: '', body: '' });
  const [error, setError] = useState('');

  const load = () => api.listAnnouncements().then(({ announcements }) => setItems(announcements)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const add = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    try {
      await api.createAnnouncement(form);
      setForm({ title: '', body: '' });
      load();
    } catch (err) { setError(err.message); }
  };

  return (
    <div>
      <h2>الإعلانات</h2>
      <p className="muted small" style={{ marginBottom: 14 }}>أي إعلان هنا بيظهر في أول صفحة منصتك للطلبة.</p>
      <form className="card" onSubmit={add} style={{ marginBottom: 16 }}>
        <input className="input" placeholder="عنوان الإعلان" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <textarea className="input" rows={3} placeholder="نص الإعلان" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} style={{ marginTop: 8 }} />
        <button className="btn btn--primary btn--small" style={{ marginTop: 8 }}>نشر</button>
      </form>
      {error && <p className="error">{error}</p>}
      <div className="stack">
        {items.map((a) => (
          <div key={a.id} className="card">
            <div className="exam-card__top">
              <strong>{a.title}</strong>
              <button className="btn btn--tiny btn--ghost" onClick={async () => { await api.deleteAnnouncement(a.id); load(); }}>حذف</button>
            </div>
            {a.body && <p className="small">{a.body}</p>}
            <p className="muted small">{new Date(a.created_at).toLocaleDateString('ar-EG')}</p>
          </div>
        ))}
        {items.length === 0 && <p className="muted">مفيش إعلانات.</p>}
      </div>
    </div>
  );
}
