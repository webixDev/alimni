import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../App.jsx';
import CreateExam from './CreateExam.jsx';

export default function Dashboard({ teacher }) {
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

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

  useEffect(() => {
    load();
  }, []);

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
          <h1>أهلاً {teacher.name.replace(/^أ\.\s*/, '')} 👋</h1>
          <p className="muted">اعمل امتحان جديد، وابعت اللينك لطلبتك، وشوف النتيجة.</p>
        </div>
        <button className="btn btn--primary" onClick={() => setCreating(true)}>+ امتحان جديد</button>
      </div>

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
                    try {
                      await navigator.clipboard.writeText(link);
                      alert('اتنسخ لينك الامتحان:\n' + link);
                    } catch {
                      alert(link);
                    }
                  }}
                >
                  لينك الطلبة
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
