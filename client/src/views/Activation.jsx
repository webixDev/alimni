import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tenantUrl } from '../tenant.js';

export default function Activation({ teacher }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [justLive, setJustLive] = useState(false);

  const load = () => api.activation().then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const request = async () => {
    setErr('');
    setBusy(true);
    try {
      const res = await api.requestActivation(note);
      setSent(true);
      if (res.published) setJustLive(true);
      load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (err && !data) return <main className="page"><p className="error">{err}</p></main>;
  if (!data) return <main className="page"><p className="muted">لحظة…</p></main>;

  const isLive = data.status === 'published';
  const pending = data.request && data.request.status === 'pending';

  return (
    <main className="page">
      <div className="page__head">
        <div>
          <h1>تفعيل المنصة</h1>
          <p className="muted small">
            {isLive
              ? 'منصتك مفعّلة وطلبتك يقدروا يدخلوا عليها.'
              : 'منصتك اتعملت وهي مسودة — الطلبة بيشوفوا «لسه مش منشورة» لحد ما تتفعّل.'}
          </p>
        </div>
        <span className={`state-pill ${isLive ? 'is-live' : 'is-draft'}`}>{isLive ? 'مفعّلة' : 'مسودة'}</span>
      </div>

      <div className="activate">
        <div className="activate__summary">
          <h2>اشتراكك الشهري</h2>
          <ul className="activate__list">
            {data.services.filter((s) => s.enabled).map((s) => (
              <li key={s.key}>
                <span>{s.icon} {s.title}</span>
                <span>{s.price > 0 ? `${s.price} ج.م / شهر` : 'مجانًا'}</span>
              </li>
            ))}
          </ul>
          <div className="activate__total">
            <span>إضافات مدفوعة</span>
            <strong>{data.addonTotal ? `${data.addonTotal} ج.م / شهر` : 'مفيش'}</strong>
          </div>
          <div className="activate__total">
            <span>اشتراك المنصة</span>
            <strong>{data.platformFee ? `${data.platformFee} ج.م / شهر` : 'بيتفق عليه مع الإدارة'}</strong>
          </div>
          <p className="muted small">{data.billing.note}</p>
        </div>

        <div className="activate__action">
          <h2>{isLive ? 'منصتك شغالة' : pending ? 'طلبك وصل' : 'اطلب تفعيل'}</h2>
          {isLive && (
            <>
              <p className="muted">أي طالب يفتح لينك منصتك ويلاقيها شغالة.</p>
              <a className="btn btn--primary" href={tenantUrl(teacher.slug)} target="_blank" rel="noreferrer">افتح منصتي ↗</a>
            </>
          )}
          {!isLive && pending && (
            <p className="muted">
              طلبك مستني موافقة الإدارة. هنبلغك أول ما يتفعّل.
              {data.request.note ? <><br /><span className="small">ملاحظتك: {data.request.note}</span></> : null}
            </p>
          )}
          {!isLive && !pending && (
            <>
              <label className="field">
                <span>ملاحظة للإدارة (اختياري)</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: محتاج التفعيل قبل بداية الترم" />
              </label>
              <button className="btn btn--primary btn--block" disabled={busy} onClick={request}>
                {busy ? 'بنفعّل…' : 'فعّل منصتي'}
              </button>
              <p className="muted small">التفعيل بيتم فورًا في النسخة التجريبية. الدفع مش أونلاين دلوقتي.</p>
            </>
          )}
          {justLive && <p className="ok-note">منصتك اتفعّلت ✓ — اللينك بقى شغال لطلبتك</p>}
          {sent && !justLive && <p className="ok-note">وصلنا طلبك ✓</p>}
          {err && <p className="error">{err}</p>}
        </div>
      </div>
    </main>
  );
}
