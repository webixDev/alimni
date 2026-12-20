import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { applyBrand } from '../tenant.js';

export default function TenantHome({ slug }) {
  const [site, setSite] = useState(null);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(null);
  const [who, setWho] = useState({ name: '', phone: '' });
  const [joinErr, setJoinErr] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    api.publicSite(slug)
      .then(({ site }) => {
        setSite(site);
        applyBrand(site.brandColor);
        document.title = `${site.platformName} — امتحانات وكورسات`;
      })
      .catch((e) => setError(e.message));
  }, [slug]);

  const join = async (session) => {
    setJoinErr('');
    try {
      const res = await api.joinSession(session.id, slug, { studentName: who.name, studentPhone: who.phone });
      setJoining(null);
      window.open(res.joinUrl, '_blank', 'noopener');
    } catch (e) { setJoinErr(e.message); }
  };

  const filtered = useMemo(() => {
    if (!site) return { exams: [], courses: [] };
    const term = q.trim();
    const match = (t) => !term || String(t || '').includes(term);
    return {
      exams: site.exams.filter((e) => match(e.title) || match(e.subject)),
      courses: site.courses.filter((c) => match(c.title) || match(c.description))
    };
  }, [site, q]);

  if (error) {
    return (
      <div className="center-screen">
        <div className="card">
          <h2>{error === 'المنصة لسه مش منشورة' ? 'المنصة لسه مش منشورة' : 'المنصة مش موجودة'}</h2>
          <p className="muted">
            {error === 'المنصة لسه مش منشورة'
              ? 'صاحب المنصة لسه بيفعّلها. جرّب تاني بعد شوية.'
              : error}
          </p>
        </div>
      </div>
    );
  }
  if (!site) return <div className="center-screen"><p className="muted">لحظة…</p></div>;

  const on = (key) => site.enabled.includes(key);
  const c = site.counts || {};

  return (
    <div className="site">
      <header className="hero">
        {site.coverUrl && (
          <div
            className="hero__cover"
            aria-hidden="true"
            style={{
              backgroundImage: `url(${site.coverUrl})`,
              backgroundPosition: (site.coverSettings && site.coverSettings.position) || 'center'
            }}
          />
        )}
        <div className="hero__inner">
          <span className="hero__kicker">منصة تعليمية · {site.logoEmoji}</span>
          <h1 className="hero__title">{site.platformName}</h1>
          {site.tagline && <p className="hero__tag">{site.tagline}</p>}
          <p className="hero__proof">
            <bdi>{c.exams || 0}</bdi> امتحان · <bdi>{c.courses || 0}</bdi> كورس · <bdi>{c.students || 0}</bdi> طالب
          </p>
          <a className="hero__results" href={`/p/${slug}/results`}>نتايجي ↗</a>
          <div className="hero__search">
            <input
              className="hero__input"
              placeholder="دوّر على كورس أو امتحان…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
      </header>

      <main className="site__main">
        {on('live_sessions') && site.sessions && site.sessions.length > 0 && (
          <section className="site__section">
            <div className="site__head"><h2>الحصص المباشرة</h2></div>
            <div className="site__list">
              {site.sessions.map((s) => (
                <div key={s.id} className="live">
                  <div className="live__when">
                    {new Date(s.startsAt).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })}
                  </div>
                  <div className="live__body">
                    <strong>{s.title}</strong>
                    {s.description && <p className="meta">{s.description}</p>}
                  </div>
                  {joining === s.id ? (
                    <div className="live__join">
                      <input className="input" placeholder="اسمك" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} />
                      <button className="btn btn--primary btn--sm" disabled={!who.name.trim()} onClick={() => join(s)}>ادخل</button>
                      {joinErr && <span className="error small">{joinErr}</span>}
                    </div>
                  ) : (
                    <button className="btn btn--primary btn--sm" onClick={() => setJoining(s.id)}>احضر الحصة</button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {on('online_exams') && (
          <section className="site__section">
            <div className="site__head">
              <h2>الامتحانات</h2>
              <span className="meta">{filtered.exams.length} متاح</span>
            </div>
            {filtered.exams.length === 0 ? (
              <p className="empty-note">مفيش امتحانات منشورة{ q ? ' تطابق بحثك' : ' لحد الآن'}.</p>
            ) : (
              <div className="cards">
                {filtered.exams.map((exam) => (
                  <a key={exam.token} className="ccard" href={`/exam/${exam.token}`}>
                    <div className="ccard__cover" style={{ background: `${site.brandColor}14` }}>
                      <span className="ccard__emoji">📝</span>
                      <span className="ccard__badge">{exam.questions} سؤال</span>
                    </div>
                    <div className="ccard__body">
                      <h3 className="ccard__title">{exam.title}</h3>
                      <p className="ccard__meta">{exam.subject || 'امتحان'} {exam.grade ? `· ${exam.grade}` : ''}</p>
                      <span className="btn btn--primary btn--sm ccard__cta">ابدأ الامتحان</span>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </section>
        )}

        {on('courses') && (
          <section className="site__section">
            <div className="site__head">
              <h2>الكورسات</h2>
              <span className="meta">{filtered.courses.length} كورس</span>
            </div>
            {filtered.courses.length === 0 ? (
              <p className="empty-note">مفيش كورسات منشورة{ q ? ' تطابق بحثك' : ' لحد الآن'}.</p>
            ) : (
              <div className="cards">
                {filtered.courses.map((course) => (
                  <a key={course.id} className="ccard" href={`/p/${site.slug}/course/${course.id}`}>
                    <div className="ccard__cover" style={{ background: `${site.brandColor}14` }}>
                      <span className="ccard__emoji">{course.emoji}</span>
                      <span className="ccard__badge">{course.lessons} درس</span>
                    </div>
                    <div className="ccard__body">
                      <h3 className="ccard__title">{course.title}</h3>
                      <p className="ccard__meta">{course.description || 'كورس'}</p>
                      <span className="btn btn--primary btn--sm ccard__cta">افتح الكورس</span>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </section>
        )}

        {on('announcements') && site.announcements.length > 0 && (
          <section className="site__section">
            <div className="site__head"><h2>إعلانات</h2></div>
            <div className="site__list">
              {site.announcements.map((a) => (
                <div key={a.id} className="note">
                  <strong>{a.title}</strong>
                  {a.body && <p className="meta">{a.body}</p>}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="site__foot">
        {site.platformName} · مدعومة بـ <strong>علمني</strong> من Webix
      </footer>
    </div>
  );
}
