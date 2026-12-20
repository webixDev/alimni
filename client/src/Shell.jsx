import React from 'react';
import { Logo, navigate } from './App.jsx';
import { applyBrand } from './tenant.js';

export const NAV = [
  { key: 'exams', label: 'الامتحانات', icon: '📝', section: 'الرئيسية' },
  { key: 'students', label: 'الطلبة', icon: '👥', section: 'الرئيسية' },
  { key: 'courses', label: 'الكورسات', icon: '📚', section: 'الرئيسية' },
  { key: 'builder', label: 'منصتي', icon: '🧩', section: 'الرئيسية' },
  { key: 'live', label: 'الحصص', icon: '🎥', section: 'التواصل' },
  { key: 'news', label: 'الإعلانات', icon: '📢', section: 'التواصل' },
  { key: 'handouts', label: 'الملازم', icon: '📄', section: 'التقدم' },
  { key: 'activate', label: 'تفعيل المنصة', icon: '⚡', section: 'التقدم' }
];

export default function Shell({ teacher, active, onNav, onLogout, title, children }) {
  React.useEffect(() => { if (teacher && teacher.brandColor) applyBrand(teacher.brandColor); }, [teacher && teacher.brandColor]);
  return (
    <div className="shell">
      <aside className="shell__side">
        <div className="shell__brand">
          <a href="/" onClick={(e) => { e.preventDefault(); navigate('/'); }}><Logo small /></a>
        </div>
        <nav className="shell__nav">
          {NAV.map((item, i) => (
            <React.Fragment key={item.key}>
              {item.section !== NAV[i - 1]?.section && <span className="shell__sec">{item.section}</span>}
              <button
                className={`shell__link ${active === item.key ? 'shell__link--on' : ''}`}
                onClick={() => onNav(item.key)}
              >
                <span className="shell__ico" aria-hidden="true">{item.icon}</span>
                {item.label}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div className="shell__foot">
          {teacher.role === 'super_admin' && (
            <button className="shell__link" onClick={() => navigate('/admin')}>
              <span className="shell__ico" aria-hidden="true">🛡️</span> لوحة المشرف
            </button>
          )}
          <span className="shell__user">{teacher.name}</span>
          <button className="shell__link" onClick={onLogout}><span className="shell__ico" aria-hidden="true">↩</span> خروج</button>
        </div>
      </aside>
      <div className="shell__body">
        <header className="shell__top">
          <h2 className="shell__title">{title}</h2>
          <div className="shell__top-spacer">
            {teacher.slug && (
              <a className="btn btn--small btn--ghost" href={`/p/${teacher.slug}`} target="_blank" rel="noreferrer">شوف منصتك ↗</a>
            )}
          </div>
        </header>
        <main className="shell__main">
          <div className="shell__wrap">{children}</div>
        </main>
      </div>
    </div>
  );
}
