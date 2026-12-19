import React, { useEffect, useState } from 'react';

export default function Builder({ api, onSaved }) {
  const [items, setItems] = useState([]);
  const [drag, setDrag] = useState(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(null);
  const [billing, setBilling] = useState({ mode: 'demo', currency: 'EGP' });

  useEffect(() => {
    api.services()
      .then(({ services, billing }) => { setItems(services); if (billing) setBilling(billing); })
      .catch((e) => setStatus(e.message))
      .finally(() => setLoading(false));
  }, []);

  const total = items
    .filter((s) => s.enabled && !s.included)
    .reduce((sum, s) => sum + Number(s.price || 0), 0);

  const move = (from, to) => {
    if (from === to || to < 0 || to >= items.length) return;
    const next = items.slice();
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    setItems(next);
  };

  const toggle = (key) => {
    const svc = items.find((s) => s.key === key);
    if (!svc) return;
    // a paid add-on asks for a clear confirmation with the amount before it is switched on
    if (!svc.enabled && !svc.included && Number(svc.price) > 0) {
      setConfirming(svc);
      return;
    }
    setItems((list) => list.map((s) => (s.key === key ? { ...s, enabled: !s.enabled } : s)));
  };

  const save = async () => {
    setStatus('بنحفظ…');
    try {
      await api.saveServices(items.map((s, i) => ({ key: s.key, enabled: s.enabled, position: i, title: s.title })));
      setStatus('اتحفظ ✓ — منصتك اتحدثت');
      onSaved && onSaved();
      setTimeout(() => setStatus(''), 2500);
    } catch (e) {
      setStatus(e.message);
    }
  };

  if (loading) return <p className="muted">بنجيب خدمات منصتك…</p>;

  return (
    <div>
      <div className="page__head" style={{ marginBottom: 10 }}>
        <div>
          <h2>خدمات منصتك</h2>
          <p className="muted small">اسحب الخدمة لتغيير ترتيبها على صفحة منصتك، واقفل اللي مش عايزه يظهر.</p>
        </div>
        <button className="btn btn--primary" onClick={save}>حفظ الترتيب</button>
      </div>

      <ul className="builder">
        {items.map((s, i) => (
          <li
            key={s.key}
            className={`builder__item ${s.enabled ? '' : 'builder__item--off'} ${!s.ready ? 'builder__item--soon' : ''}`}
            draggable
            onDragStart={() => setDrag(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => { move(drag, i); setDrag(null); }}
          >
            <span className="builder__handle" aria-hidden="true">⠿</span>
            <span className="builder__icon">{s.icon}</span>
            <div className="builder__text">
              <strong>{s.title}</strong>
              <p className="muted small">{s.desc}</p>
            </div>
            {s.included ? (
              <span className="chip chip--free">مشمولة</span>
            ) : (
              <span className="chip chip--paid">{Number(s.price)} ج/شهر</span>
            )}
            {!s.ready ? (
              <span className="chip chip--soon">قريبًا</span>
            ) : (
              <label className="switch">
                <input type="checkbox" checked={s.enabled} onChange={() => toggle(s.key)} />
                <span>{s.enabled ? 'ظاهرة' : 'مقفولة'}</span>
              </label>
            )}
            <div className="builder__arrows">
              <button className="btn btn--tiny" onClick={() => move(i, i - 1)} disabled={i === 0}>↑</button>
              <button className="btn btn--tiny" onClick={() => move(i, i + 1)} disabled={i === items.length - 1}>↓</button>
            </div>
          </li>
        ))}
      </ul>
      <div className={`addon-total ${total > 0 ? 'addon-total--on' : ''}`}>
        <div>
          <strong>إجمالي الإضافات المدفوعة: {total} ج.م / شهر</strong>
          <p className="muted small">
            {billing.mode === 'demo'
              ? 'دفع تجريبي (demo) — الأرقام والحساب حقيقيين، مفيش أي مبلغ بيتخصم فعليًا.'
              : 'هيتحسب على اشتراكك.'}
          </p>
        </div>
      </div>

      {confirming && (
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal__card">
            <h3>تفعيل {confirming.icon} {confirming.title}</h3>
            <p>الخدمة دي إضافة مدفوعة بسعر <strong>{Number(confirming.price)} ج.م / شهر</strong>.</p>
            <p className="muted small">الإجمالي بعد التفعيل: {total + Number(confirming.price)} ج.م / شهر — دفع تجريبي (demo) في النسخة دي.</p>
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={() => setConfirming(null)}>إلغاء</button>
              <button className="btn btn--primary" onClick={async () => {
                try {
                  const res = await api.purchaseService(confirming.key);
                  setItems((list) => list.map((s) => (s.key === confirming.key ? { ...s, enabled: true } : s)));
                  setStatus(`اتسجل دفع تجريبي (${res.payment.reference}) — الخدمة اتفعّلت`);
                  setConfirming(null);
                } catch (e) {
                  setStatus(e.message);
                  setConfirming(null);
                }
              }}>أكيد، ادفع {Number(confirming.price)} ج.م (demo)</button>
            </div>
          </div>
        </div>
      )}

      {status && <p className="muted small" style={{ marginTop: 10 }}>{status}</p>}
    </div>
  );
}
