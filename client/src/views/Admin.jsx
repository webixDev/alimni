import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../App.jsx';
import { applyBrand } from '../tenant.js';

const fmt = (d) => {
  if (!d) return '—';
  try {
    return new Date(d).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return '—'; }
};

export default function Admin() {
  const [data, setData] = useState(null);
  const [requests, setRequests] = useState(null);
  const [reqErr, setReqErr] = useState('');
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    applyBrand('#189161');
    api.adminOverview().then(setData).catch((e) => setErr(e.message));
    api.adminRequests('pending').then(({ requests }) => setRequests(requests)).catch((e) => setReqErr(e.message));
  }, []);

  const decide = async (id, approve) => {
    setReqErr('');
    try {
      await api.decideRequest(id, approve);
      const { requests } = await api.adminRequests('pending');
      setRequests(requests);
      api.adminOverview().then(setData).catch(() => {});
    } catch (e) {
      setReqErr(e.message);
    }
  };

  useEffect(() => {
    if (!openId) { setDetail(null); return; }
    setDetail(null);
    api.adminTeacher(openId).then(setDetail).catch((e) => setErr(e.message));
  }, [openId]);

  if (err) {
    return (
      <div className="admin">
        <div className="admin__bar">
          <h1 className="admin__title">لوحة المشرف</h1>
          <button className="btn btn--ghost" onClick={() => navigate('/dashboard')}>رجوع</button>
        </div>
        <p className="alert alert--warn">{err}</p>
      </div>
    );
  }

  if (!data) return <div className="admin"><p className="muted">لحظة…</p></div>;

  const { summary, teachers } = data;

  return (
    <div className="admin">
      <div className="admin__bar">
        <div>
          <h1 className="admin__title">لوحة المشرف</h1>
          <p className="admin__sub">كل المدرسين المسجلين على المنصة</p>
        </div>
        <button className="btn btn--ghost" onClick={() => navigate('/dashboard')}>رجوع للداشبورد</button>
      </div>

      {requests && (
        <section className="admin__requests">
          <h2 className="admin__h2">طلبات التفعيل {requests.length ? `(${requests.length})` : ''}</h2>
          {reqErr && <p className="error">{reqErr}</p>}
          {requests.length === 0 && <p className="muted">مفيش طلبات مستنية.</p>}
          {requests.map((r) => (
            <div key={r.id} className="admin__req">
              <div className="admin__req-main">
                <strong>{r.teacher.platformName || r.teacher.name}</strong>
                <span className="muted small">{r.teacher.name} · {r.teacher.email}</span>
                {r.note && <span className="muted small">ملاحظة: {r.note}</span>}
              </div>
              <div className="admin__req-side">
                <span className="admin__req-amount">{r.amount} ج.م / شهر</span>
                <div className="admin__req-actions">
                  <button className="btn btn--primary btn--small" onClick={() => decide(r.id, true)}>وافق و فعّل</button>
                  <button className="btn btn--ghost btn--small" onClick={() => decide(r.id, false)}>رفض</button>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      <div className="kpis admin__kpis">
        <div className="kpi">
          <span className="kpi__top"><span className="kpi__ico">👥</span><span className="kpi__label">إجمالي المسجلين</span></span>
          <span className="kpi__value">{summary.total}</span>
        </div>
        <div className="kpi">
          <span className="kpi__top"><span className="kpi__ico">🌐</span><span className="kpi__label">منصات نشطة</span></span>
          <span className="kpi__value">{summary.platforms}</span>
        </div>
        <div className="kpi">
          <span className="kpi__top"><span className="kpi__ico">✨</span><span className="kpi__label">تسجيلات النهاردة</span></span>
          <span className="kpi__value">{summary.today}</span>
        </div>
      </div>

      <div className="panel admin__panel">
        <table className="table admin__table">
          <thead>
            <tr>
              <th>الاسم</th>
              <th>الإيميل</th>
              <th>المنصة</th>
              <th>السلاج</th>
              <th>التسجيل</th>
              <th>كورسات</th>
              <th>طلبة</th>
              <th>امتحانات</th>
              <th>الاشتراك</th>
            </tr>
          </thead>
          <tbody>
            {teachers.map((t) => (
              <tr key={t.id} className={openId === t.id ? 'admin__row admin__row--on' : 'admin__row'} onClick={() => setOpenId(openId === t.id ? null : t.id)}>
                <td><strong>{t.name}</strong>{t.role === 'super_admin' && <span className="tag tag--sm">مشرف</span>}</td>
                <td className="admin__mono">{t.email}</td>
                <td>{t.platform_name || '—'}</td>
                <td className="admin__mono">{t.slug || '—'}</td>
                <td>{fmt(t.created_at)}</td>
                <td className="admin__num">{t.courses}</td>
                <td className="admin__num">{t.students}</td>
                <td className="admin__num">{t.exams}</td>
                <td>{t.slug ? <span className="tag tag--ok">{t.services_on} خدمة</span> : <span className="tag">لسه مظبطش</span>}</td>
              </tr>
            ))}
            {!teachers.length && (
              <tr><td colSpan="9" className="muted">مفيش مدرسين مسجلين لسه.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {openId && (
        <div className="panel admin__detail">
          {!detail ? <p className="muted">بنحمّل التفاصيل…</p> : (
            <>
              <div className="admin__detail-head">
                <div>
                  <h2 className="admin__h2">{detail.teacher.name}</h2>
                  <p className="muted">{detail.teacher.email} · {detail.teacher.platform_name || 'منصة مش متظبطة'} · {detail.teacher.slug || 'بدون سلاج'}</p>
                </div>
                {detail.teacher.slug && (
                  <a className="btn btn--ghost" href={`/p/${detail.teacher.slug}`} target="_blank" rel="noreferrer">افتح المنصة ↗</a>
                )}
              </div>
              <div className="admin__grid">
                <div><span className="admin__k">الكورسات</span><strong>{detail.counts.courses}</strong></div>
                <div><span className="admin__k">الدروس</span><strong>{detail.counts.lessons}</strong></div>
                <div><span className="admin__k">الامتحانات</span><strong>{detail.counts.exams}</strong></div>
                <div><span className="admin__k">التسليمات</span><strong>{detail.counts.submissions}</strong></div>
                <div><span className="admin__k">الطلبة</span><strong>{detail.counts.students}</strong></div>
                <div><span className="admin__k">الحصص</span><strong>{detail.counts.sessions}</strong></div>
                <div><span className="admin__k">الملازم</span><strong>{detail.counts.handouts}</strong></div>
                <div><span className="admin__k">تاريخ التسجيل</span><strong className="admin__small">{fmt(detail.teacher.created_at)}</strong></div>
              </div>
              <h3 className="admin__h3">الخدمات المفعّلة</h3>
              <div className="admin__services">
                {detail.services.filter((s) => s.enabled).map((s) => (
                  <span key={s.key} className="tag tag--ok">{s.title}</span>
                ))}
                {!detail.services.filter((s) => s.enabled).length && <span className="muted">مفيش خدمات مفعّلة.</span>}
              </div>
              <h3 className="admin__h3">آخر التسليمات</h3>
              <ul className="admin__recent">
                {detail.recent.map((r, i) => (
                  <li key={i}><span>{r.student_name}</span><span className="muted">{fmt(r.submitted_at)}</span></li>
                ))}
                {!detail.recent.length && <li className="muted">مفيش تسليمات لسه.</li>}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
