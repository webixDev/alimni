import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { applyBrand } from '../tenant.js';
import VideoPlayer from '../components/VideoPlayer.jsx';

export default function PublicCourse({ slug, id }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    api.publicCourse(id, slug)
      .then((d) => { setData(d); applyBrand(d.site.brandColor); document.title = `${d.course.title} — ${d.site.platformName}`; })
      .catch((e) => setError(e.message));
  }, [slug, id]);

  if (error) return <div className="center-screen"><div className="card"><h2>الكورس مش موجود</h2><p className="muted">{error}</p></div></div>;
  if (!data) return <div className="center-screen"><p className="muted">لحظة…</p></div>;

  return (
    <div className="tenant">
      <header className="tenant__head tenant__head--slim">
        <a className="tenant__back" href={`/p/${data.site.slug}`}>← {data.site.platformName}</a>
        <h1>{data.course.emoji} {data.course.title}</h1>
        {data.course.description && <p className="tenant__tagline">{data.course.description}</p>}
      </header>
      <main className="tenant__body">
        <h2>الدروس</h2>
        {data.course.lessons.length === 0 ? (
          <p className="muted">مفيش دروس في الكورس ده لسه.</p>
        ) : (
          <div className="stack">
            {data.course.lessons.map((l, i) => (
              <div key={l.id} className="card">
                <button className="lesson__head" onClick={() => setOpen(open === l.id ? null : l.id)}>
                  <span className="lesson__num">{i + 1}</span>
                  <strong>{l.title}</strong>
                  <span className="muted small">{open === l.id ? '▲' : '▼'}</span>
                </button>
                {open === l.id && (
                  <div className="lesson__body">
                    {(l.videoRef || l.embedUrl) && (
                      <VideoPlayer provider={l.videoProvider} ref={l.videoRef} embedUrl={l.embedUrl} title={l.title} />
                    )}
                    {l.body && <p style={{ whiteSpace: 'pre-wrap' }}>{l.body}</p>}
                    {!l.videoUrl && !l.body && <p className="muted small">الدرس فاضي.</p>}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
      <footer className="footer">مدعومة بـ <strong>علمني</strong> من Webix</footer>
    </div>
  );
}
