import React, { useState } from 'react';
import { api } from '../api.js';
import { Logo } from '../App.jsx';

export default function Auth({ onAuthed, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = mode === 'login'
        ? await api.login({ email: form.email, password: form.password })
        : await api.signup(form);
      onAuthed(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <section className="auth__hero">
        <Logo />
        <h1>امتحاناتك جاهزة في دقايق</h1>
        <p>ارفع المنهج أو سجّل فويس، والذكاء الاصطناعي يطلعلك أسئلة متدرجة، لينك للطلبة، تصحيح تلقائي، وتقرير يقولك مين متأخر وفي أي سؤال.</p>
        <ul className="auth__points">
          <li>أسئلة اختيار من متعدد ومقالية من منهجك نفسه</li>
          <li>لينك امتحان يفتح من أي موبايل بدون تحميل</li>
          <li>تصحيح فوري وتقدر تعدّل أي درجة</li>
          <li>تقرير فصل: متوسط الدرجات وأضعف سؤال</li>
        </ul>
        <span className="auth__badge">منتج من Webix</span>
      </section>

      <section className="auth__card">
        <div className="tabs">
          <button className={mode === 'login' ? 'tab tab--active' : 'tab'} onClick={() => { setMode('login'); setError(''); }}>تسجيل الدخول</button>
          <button className={mode === 'signup' ? 'tab tab--active' : 'tab'} onClick={() => { setMode('signup'); setError(''); }}>حساب جديد</button>
        </div>
        <form onSubmit={submit} className="form">
          {mode === 'signup' && (
            <label className="field">
              <span>اسمك</span>
              <input value={form.name} onChange={set('name')} placeholder="مثال: أ. محمد عبد المقصود" required />
            </label>
          )}
          <label className="field">
            <span>الإيميل</span>
            <input type="email" value={form.email} onChange={set('email')} placeholder="you@example.com" required dir="ltr" />
          </label>
          <label className="field">
            <span>كلمة السر</span>
            <input type="password" value={form.password} onChange={set('password')} placeholder="6 حروف على الأقل" required minLength={6} dir="ltr" />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn btn--primary btn--block" disabled={busy}>
            {busy ? 'لحظة…' : mode === 'login' ? 'دخول' : 'أنشئ الحساب'}
          </button>
        </form>
        <p className="muted small">بالدخول أنت موافق على استخدام المنصة في إعداد امتحانات لطلبتك.</p>
      </section>
    </div>
  );
}
