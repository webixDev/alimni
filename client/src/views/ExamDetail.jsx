import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { navigate } from '../App.jsx';

const typeLabel = (t) => (t === 'mcq' ? 'اختيار متعدد' : t === 'short' ? 'إجابة قصيرة' : 'مقالي');

export default function ExamDetail({ id }) {
  const [exam, setExam] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [tab, setTab] = useState('questions');
  const [report, setReport] = useState(null);
  const [openSubmission, setOpenSubmission] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const data = await api.getExam(id);
      setExam(data.exam);
      setSubmissions(data.submissions);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { load(); }, [id]);

  const loadReport = async () => {
    try {
      const data = await api.report(id);
      setReport(data.report);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => { if (tab === 'report') loadReport(); }, [tab]);

  const shareLink = exam ? `${window.location.origin}/exam/${exam.token}` : '';

  const grade = async (submissionId) => {
    setBusy(submissionId);
    setError('');
    try {
      await api.gradeSubmission(submissionId);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const gradeAll = async () => {
    const pending = submissions.filter((s) => s.answers.some((a) => a.score == null));
    for (const s of pending) {
      await grade(s._id);
    }
  };

  const override = async (submissionId, questionId, score, feedback) => {
    try {
      await api.overrideAnswer(submissionId, questionId, { score: Number(score), feedback });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  if (!exam) return <main className="page"><p className="muted">{error || 'بنحمّل الامتحان…'}</p></main>;

  const totalPoints = exam.questions.reduce((a, q) => a + q.points, 0);
  const pending = submissions.filter((s) => s.answers.some((a) => a.score == null));

  return (
    <main className="page">
      <div className="page__head">
        <div>
          <button className="btn btn--ghost btn--small" onClick={() => navigate('/')}>→ كل الامتحانات</button>
          <h1>{exam.title}</h1>
          <p className="muted small">
            {exam.subject || 'بدون مادة'} {exam.grade ? `· ${exam.grade}` : ''} · {exam.questions.length} سؤال · {totalPoints} درجة
          </p>
        </div>
      </div>

      <div className="share">
        <div>
          <strong>لينك الامتحان للطلبة</strong>
          <p className="muted small">أي طالب يفتح اللينك ده من موبايله ويمتحن، بدون تسجيل.</p>
        </div>
        <div className="share__row">
          <input readOnly value={shareLink} dir="ltr" onFocus={(e) => e.target.select()} />
          <button className="btn btn--small" onClick={() => navigator.clipboard.writeText(shareLink).then(() => alert('اتنسخ ✓'))}>نسخ</button>
          <a className="btn btn--small btn--ghost" target="_blank" rel="noreferrer" href={shareLink}>افتح</a>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="answers-toggle">
        <label>
          <input
            type="checkbox"
            checked={exam.showAnswers !== false}
            onChange={async (e) => {
              const on = e.target.checked;
              setExam((ex) => ({ ...ex, showAnswers: on }));
              try { await api.examAnswersVisibility(exam.id, on); }
              catch (err) { setError(err.message); setExam((ex) => ({ ...ex, showAnswers: !on })); }
            }}
          />
          <span>
            الطالب يشوف إجاباته الصح والغلط بعد التسليم
            <small>لو قفلتها، الطالب بيشوف درجته بس من غير ما يعرف أنهي سؤال غلط.</small>
          </span>
        </label>
      </div>

      <div className="tabs">
        <button className={tab === 'questions' ? 'tab tab--active' : 'tab'} onClick={() => setTab('questions')}>الأسئلة</button>
        <button className={tab === 'submissions' ? 'tab tab--active' : 'tab'} onClick={() => setTab('submissions')}>
          التسليمات ({submissions.length})
        </button>
        <button className={tab === 'report' ? 'tab tab--active' : 'tab'} onClick={() => setTab('report')}>التقرير</button>
      </div>

      {tab === 'questions' && (
        <div className="card">
          {exam.questions.map((q, i) => (
            <div key={q.id} className="qview">
              <div className="qview__head">
                <span className="badge">{i + 1}</span>
                <span className="chip">{typeLabel(q.type)}</span>
                <span className="chip chip--soft">{q.points} درجة</span>
              </div>
              <p className="qview__text">{q.text}</p>
              {q.type === 'mcq' ? (
                <ul className="qview__opts">
                  {q.options.map((o, oi) => (
                    <li key={oi} className={oi === q.correctIndex ? 'correct' : ''}>
                      {oi === q.correctIndex ? '✓ ' : ''}{o}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">الإجابة النموذجية: {q.modelAnswer || '—'}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'submissions' && (
        <div className="card">
          <div className="row row--between">
            <p className="muted small">التصحيح الآلي بيصحح الاختيار من متعدد فورًا، والـAI بيصحح المقالي لما تضغط «صحّح».</p>
            {pending.length > 0 && (
              <button className="btn btn--small btn--primary" onClick={gradeAll} disabled={!!busy}>
                {busy ? 'بنصحح…' : `صحّح الكل (${pending.length})`}
              </button>
            )}
          </div>
          {submissions.length === 0 ? (
            <p className="muted">لسه محدش سلّم. ابعت اللينك للطلبة.</p>
          ) : (
            <table className="table">
              <thead>
                <tr><th>الطالب</th><th>الدرجة</th><th>الحالة</th><th>لينك النتيجة</th><th /></tr>
              </thead>
              <tbody>
                {submissions.map((s) => {
                  const score = s.answers.reduce((a, x) => a + (Number(x.score) || 0), 0);
                  const isPending = s.answers.some((a) => a.score == null);
                  return (
                    <tr key={s._id}>
                      <td>
                        <strong>{s.studentName}</strong>
                        <div className="muted small" dir="ltr">{s.studentPhone}</div>
                      </td>
                      <td><span className="score" dir="rtl">{score} من {totalPoints}</span></td>
                      <td>{isPending ? <span className="chip chip--warn">محتاج تصحيح</span> : <span className="chip chip--ok">مصحح</span>}</td>
                      <td>
                        {s.resultToken ? (
                          <button
                            className="btn btn--small btn--ghost"
                            onClick={() => {
                              const url = `${window.location.origin}/result/${s.resultToken}`;
                              navigator.clipboard.writeText(url).then(() => alert('لينك النتيجة اتنسخ — ابعته للطالب ✓'));
                            }}
                          >
                            نسخ اللينك
                          </button>
                        ) : (
                          <span className="muted small">—</span>
                        )}
                      </td>
                      <td className="row-actions">
                        {isPending && <button className="btn btn--small" onClick={() => grade(s._id)} disabled={!!busy}>{busy === s._id ? '…' : 'صحّح'}</button>}
                        <button className="btn btn--small btn--ghost" onClick={() => setOpenSubmission(openSubmission === s._id ? null : s._id)}>
                          {openSubmission === s._id ? 'اقفل' : 'راجع'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {openSubmission && (() => {
            const s = submissions.find((x) => x._id === openSubmission);
            if (!s) return null;
            return (
              <div className="review">
                <h3>مراجعة إجابات {s.studentName}</h3>
                {exam.questions.map((q) => {
                  const a = s.answers.find((x) => x.questionId === q.id) || {};
                  return (
                    <div key={q.id} className="review__item">
                      <p className="qview__text">{q.text}</p>
                      <p className="muted small">
                        إجابة الطالب: {q.type === 'mcq'
                          ? (a.selectedIndex != null ? q.options[a.selectedIndex] : '(لم يجب)')
                          : (a.text || '(لم يجب)')}
                      </p>
                      {q.type === 'mcq' && (
                        <p className="muted small">الإجابة الصحيحة: {q.options[q.correctIndex]}</p>
                      )}
                      {q.type !== 'mcq' && <p className="muted small">النموذجية: {q.modelAnswer || '—'}</p>}
                      {a.feedback && <p className="feedback">{a.feedback}</p>}
                      <div className="grade-row">
                        <label className="field field--inline">
                          <span>الدرجة من {q.points}</span>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max={q.points}
                            defaultValue={a.score ?? 0}
                            onBlur={(e) => override(s._id, q.id, e.target.value, a.feedback || '')}
                          />
                        </label>
                        <span className="chip chip--soft">
                          {a.gradedBy === 'teacher' ? 'تعديل المدرس' : a.gradedBy === 'ai' ? 'تصحيح AI' : a.gradedBy === 'auto' ? 'تصحيح آلي' : 'لسه'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {tab === 'report' && (
        <div className="card">
          {!report ? <p className="muted">بنجهز التقرير…</p> : (
            <>
              <div className="stats">
                <div className="stat"><span>متوسط الفصل</span><strong>{report.classAverage ?? '—'}%</strong></div>
                <div className="stat"><span>عدد التسليمات</span><strong>{report.students.length}</strong></div>
                <div className="stat"><span>متأخرين (أقل من 50%)</span><strong>{report.behind.length}</strong></div>
              </div>

              <h3>مين متأخر</h3>
              {report.behind.length === 0 ? <p className="muted small">مفيش حد متأخر — الفصل كله فوق 50%.</p> : (
                <ul className="behind">
                  {report.behind.map((s) => (
                    <li key={s.id}><strong>{s.name}</strong> <span className="muted">— {s.percent}%</span></li>
                  ))}
                </ul>
              )}

              <h3>أداء الأسئلة</h3>
              <div className="qbars">
                {report.byQuestion.map((q, i) => (
                  <div key={q.id} className="qbar">
                    <div className="qbar__label">
                      <span>س{i + 1}: {q.text.slice(0, 60)}{q.text.length > 60 ? '…' : ''}</span>
                      <span className="muted small">{q.percent == null ? '—' : `${q.percent}%`}</span>
                    </div>
                    <div className="bar"><div className="bar__fill" style={{ width: `${q.percent || 0}%` }} /></div>
                  </div>
                ))}
              </div>

              <h3>ترتيب الطلبة</h3>
              <table className="table">
                <thead><tr><th>الطالب</th><th>الدرجة</th><th>النسبة</th></tr></thead>
                <tbody>
                  {report.students.map((s) => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td><span className="score" dir="rtl">{s.score} من {s.max}</span></td>
                      <td>{s.percent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </main>
  );
}
