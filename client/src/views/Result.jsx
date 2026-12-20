import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { applyBrand } from '../tenant.js';

const fmtDate = (iso) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  } catch {
    return '';
  }
};

export default function Result({ token }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.publicResult(token)
      .then(({ result }) => {
        setResult(result);
        if (result.platform?.brandColor) applyBrand(result.platform.brandColor);
        document.title = `نتيجة ${result.exam.title}`;
      })
      .catch((e) => setError(e.message));
  }, [token]);

  if (error) {
    return (
      <div className="center-screen">
        <div className="card">
          <h2>النتيجة مش متاحة</h2>
          <p className="muted">{error}</p>
          <p className="muted small">لو اللينك من امتحان تاني، افتح اللينك اللي جالك من مدرسك.</p>
        </div>
      </div>
    );
  }
  if (!result) return <div className="center-screen"><p className="muted">لحظة…</p></div>;

  const { exam, student, platform, score, total, percent, questions, showAnswers, pendingCount } = result;
  const tone = percent >= 75 ? 'high' : percent >= 50 ? 'mid' : 'low';

  return (
    <div className="result">
      <header className="result__head">
        <span className="result__kicker">
          {platform?.logoEmoji || '📘'} {platform?.name || 'منصتك'}
        </span>
        <h1 className="result__title">{exam.title}</h1>
        <p className="result__meta">
          {[exam.subject, exam.grade].filter(Boolean).join(' · ')} · {student.name} · {fmtDate(result.submittedAt)}
        </p>
      </header>

      <section className={`result__score result__score--${tone}`}>
        <div className="result__num">
          <strong>{score}</strong>
          <span>من {total}</span>
        </div>
        <div className="result__pct">
          <span className="result__pct-num">{percent}%</span>
          <span className="result__pct-label">
            {pendingCount > 0
              ? 'في أسئلة مقالية لسه المدرس بيصححها'
              : tone === 'high' ? 'ممتاز، كمل كده' : tone === 'mid' ? 'كويس، محتاج مراجعة بسيطة' : 'محتاج مراجعة جدية'}
          </span>
        </div>
      </section>

      {!showAnswers && (
        <p className="result__note">
          المدرس مخلي الإجابات متعرضة على المنصة. الدرجة فوق هي النتيجة النهائية.
        </p>
      )}

      {showAnswers && questions.length > 0 && (
        <section className="result__list">
          <h2 className="result__h2">إجاباتك</h2>
          {questions.map((q, i) => (
            <article key={q.id} className={`result__q ${q.pending ? 'is-pending' : q.correct ? 'is-ok' : 'is-bad'}`}>
              <div className="result__q-head">
                <span className="result__q-num">{i + 1}</span>
                <p className="result__q-text">{q.text}</p>
                <span className="result__q-score">
                  {q.pending ? 'بيتصحح' : `${q.score ?? 0} / ${q.points}`}
                </span>
              </div>
              {q.type === 'mcq' ? (
                <div className="result__answers">
                  <span className={`result__answer ${q.correct ? 'is-ok' : 'is-bad'}`}>
                    إجابتك: {q.given ?? 'مكتبتش إجابة'}
                  </span>
                  {!q.correct && q.correctAnswer && (
                    <span className="result__answer is-ok">الصح: {q.correctAnswer}</span>
                  )}
                </div>
              ) : (
                <div className="result__answers">
                  <span className="result__answer">إجابتك: {q.given || 'مكتبتش إجابة'}</span>
                  {q.feedback && <span className="result__answer result__answer--fb">ملاحظة المدرس: {q.feedback}</span>}
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      <footer className="result__foot">
        <span className="result__link-label">لينك النتيجة بتاعك — احفظه</span>
        <code className="result__link" dir="ltr">{window.location.href}</code>
        {platform?.slug && (
          <a className="result__back" href={`/p/${platform.slug}/results`}>كل نتايجي على منصة {platform.name}</a>
        )}
      </footer>
    </div>
  );
}
