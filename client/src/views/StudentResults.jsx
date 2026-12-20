import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { applyBrand } from '../tenant.js';

const fmtDate = (iso) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(new Date(iso));
  } catch {
    return '';
  }
};

export default function StudentResults({ slug }) {
  const [site, setSite] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '' });
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.publicSite(slug)
      .then(({ site }) => {
        setSite(site);
        applyBrand(site.brandColor);
        document.title = `نتايجي — ${site.platformName}`;
      })
      .catch((e) => setError(e.message));
  }, [slug]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { results } = await api.studentResults(slug, form);
      setResults(results);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (error && !site) {
    return (
      <div className="center-screen">
        <div className="card"><h2>المنصة مش موجودة</h2><p className="muted">{error}</p></div>
      </div>
    );
  }
  if (!site) return <div className="center-screen"><p className="muted">لحظة…</p></div>;

  return (
    <div className="result">
      <header className="result__head">
        <span className="result__kicker">{site.logoEmoji} {site.platformName}</span>
        <h1 className="result__title">نتايجي</h1>
        <p className="result__meta">اكتب اسمك ورقمك زي ما كتبتهم في الامتحان، وهتلاقي كل نتايجك.</p>
      </header>

      <form className="result__form" onSubmit={submit}>
        <label className="field">
          <span>اسمك</span>
          <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="زي ما كتبته في الامتحان" required />
        </label>
        <label className="field">
          <span>رقم الموبايل</span>
          <input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="01xxxxxxxxx" dir="ltr" inputMode="tel" required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn btn--primary btn--block" disabled={busy}>{busy ? 'بندوّر…' : 'هات نتايجي'}</button>
      </form>

      {results && (
        <section className="result__list">
          <h2 className="result__h2">{results.length ? `عندك ${results.length} نتيجة` : 'مفيش نتايج بالاسم والرقم دول'}</h2>
          {results.map((r) => (
            <a key={r.token} className="result__row" href={`/result/${r.token}`}>
              <div className="result__row-main">
                <strong>{r.examTitle}</strong>
                <span className="muted small">{[r.subject, fmtDate(r.submittedAt)].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="result__row-score">
                <strong>{r.score}</strong>
                <span className="muted small">من {r.total}</span>
              </div>
              <span className={`result__row-pct ${r.percent >= 50 ? 'is-ok' : 'is-bad'}`}>{r.percent}%</span>
            </a>
          ))}
          {results.length === 0 && (
            <p className="muted small">اتأكد إن الاسم والرقم زي ما سجلت بيهم بالظبط، أو افتح لينك النتيجة اللي جالك بعد التسليم.</p>
          )}
        </section>
      )}

      <footer className="result__foot">
        <a className="result__back" href={`/p/${slug}`}>رجوع لمنصة {site.platformName}</a>
      </footer>
    </div>
  );
}
