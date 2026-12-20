import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../App.jsx';
import CreateExam from './CreateExam.jsx';
import Builder from './Builder.jsx';
import Courses from './Courses.jsx';
import Announcements from './Announcements.jsx';
import LiveSessions from './LiveSessions.jsx';
import Handouts from './Handouts.jsx';
import Students from './Students.jsx';
import { tenantUrl } from '../tenant.js';

export default function Dashboard({ teacher, tab = "exams", onNav }) {
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [ov, setOv] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const { exams } = await api.listExams();
      setExams(exams);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); api.overview().then(({ overview }) => setOv(overview)).catch(() => {}); }, []);

  if (creating) {
    return (
      <main className="page">
        <CreateExam
          onCancel={() => setCreating(false)}
          onCreated={(exam) => {
            setCreating(false);
            navigate(`/dashboard/exam/${exam._id}`);
          }}
        />
      </main>
    );
  }

  return (
    <main className="page">
      <div className="page__head">
        <div>
          <h1>{({ exams: 'الامتحانات', students: 'الطلبة', builder: 'منصتي', courses: 'الكورسات', live: 'الحصص', handouts: 'الملازم', news: 'الإعلانات' })[tab] || 'الامتحانات'}</h1>
          <p className="muted">
            {tab === 'students'
              ? 'كل طالب في منصتك ونتايجه — ضيفهم بنفسك أو سيبهم يظهروا أول ما يمتحنوا.'
              : `أهلاً ${teacher.name.replace(/^أ\.\s*/, '')} — منصتك شغالة، ابنيها زي ما تحب وابعت اللينك لطلبتك.`}
          </p>
        </div>
        {tab === 'exams' && <button className="btn btn--primary" onClick={() => setCreating(true)}>+ امتحان جديد</button>}
      </div>

      <div className="share" style={{ marginBottom: 18 }}>
        <div>
          <strong>{teacher.platformName}</strong>
          <p className="muted small">لينك منصتك لطلبتك:</p>
        </div>
        <div className="share__row">
          <input readOnly value={tenantUrl(teacher.slug)} dir="ltr" onFocus={(e) => e.target.select()} />
          <button className="btn btn--small" onClick={() => navigator.clipboard.writeText(tenantUrl(teacher.slug)).then(() => alert('اتنسخ ✓'))}>نسخ</button>
          <a className="btn btn--small btn--ghost" href={tenantUrl(teacher.slug)} target="_blank" rel="noreferrer">افتح</a>
        </div>
      </div>

      {ov && (
        <div className="kpis">
          {[
            { label: 'الامتحانات', value: ov.exams, icon: '📝' },
            { label: 'التسليمات', value: ov.submissions, icon: '📥' },
            { label: 'الطلبة', value: ov.students, icon: '👥' },
            { label: 'متوسط الدرجات', value: ov.avg_score, icon: '📊' },
            { label: 'الكورسات', value: ov.courses, icon: '📚' },
            { label: 'الدروس', value: ov.lessons, icon: '🎬' },
            { label: 'الحصص', value: ov.sessions, icon: '🎥' },
            { label: 'الملازم', value: ov.handouts, icon: '📄' }
          ].map((k) => (
            <div key={k.label} className="kpi">
              <span className="kpi__top"><span className="kpi__ico" aria-hidden="true">{k.icon}</span><span className="kpi__label">{k.label}</span></span>
              <span className="kpi__value">{k.value ?? 0}</span>
            </div>
          ))}
        </div>
      )}

      {teacher && teacher.status === 'draft' && tab !== 'activate' && (
        <div className="draft-banner">
          <span>منصتك لسه مسودة — الطلبة بيشوفوا «لسه مش منشورة».</span>
          <button className="btn btn--small btn--primary" onClick={() => onNav && onNav('activate')}>فعّلها</button>
        </div>
      )}

      {tab === 'exams' && (
        <>
          {error && <p className="error">{error}</p>}
          {loading ? (
            <p className="muted">بنجيب امتحاناتك…</p>
          ) : exams.length === 0 ? (
            <div className="empty">
              <h3>لسه مفيش امتحانات</h3>
              <p>ابدأ بأول امتحان: ارفع ملف المنهج أو اكتب الدرس، والـAI يجهزلك الأسئلة.</p>
              <button className="btn btn--primary" onClick={() => setCreating(true)}>اعمل أول امتحان</button>
            </div>
          ) : (
            <div className="grid">
              {exams.map((exam) => (
                <article key={exam.id} className="card exam-card">
                  <div className="exam-card__top">
                    <h3>{exam.title}</h3>
                    <span className="chip">{exam.submissions} تسليم</span>
                  </div>
                  <p className="muted small">{exam.subject || 'بدون مادة'} {exam.grade ? `· ${exam.grade}` : ''}</p>
                  <div className="exam-card__actions">
                    <button className="btn btn--small" onClick={() => navigate(`/dashboard/exam/${exam.id}`)}>افتح</button>
                    <button
                      className="btn btn--small btn--ghost"
                      onClick={async () => {
                        const link = `${window.location.origin}/exam/${exam.token}`;
                        try { await navigator.clipboard.writeText(link); alert('اتنسخ لينك الامتحان:\n' + link); }
                        catch { alert(link); }
                      }}
                    >لينك الطلبة</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'builder' && <Builder api={api} />}
      {tab === 'students' && <Students />}
      {tab === 'courses' && <Courses api={api} />}
      {tab === 'live' && <LiveSessions api={api} />}
      {tab === 'handouts' && <Handouts api={api} />}
      {tab === 'news' && <Announcements api={api} />}
    </main>
  );
}
