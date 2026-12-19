import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Logo } from '../App.jsx';

export default function StudentExam({ token }) {
  const [exam, setExam] = useState(null);
  const [error, setError] = useState('');
  const [student, setStudent] = useState({ name: '', phone: '' });
  const [started, setStarted] = useState(false);
  const [answers, setAnswers] = useState({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.publicExam(token).then((d) => setExam(d.exam)).catch((e) => setError(e.message));
  }, [token]);

  if (error) {
    return (
      <div className="student">
        <div className="student__card">
          <Logo />
          <h2>الامتحان مش متاح</h2>
          <p className="muted">{error}</p>
        </div>
      </div>
    );
  }

  if (!exam) return <div className="center-screen"><p className="muted">بنجهز الامتحان…</p></div>;

  if (done) {
    return (
      <div className="student">
        <div className="student__card student__card--done">
          <div className="tick">✓</div>
          <h2>تم تسليم الامتحان</h2>
          <p className="muted">إجاباتك وصلت للمدرس. النتيجة هتوصلك منه.</p>
          <p className="muted small">شكرًا يا {student.name.split(' ')[0]}.</p>
        </div>
      </div>
    );
  }

  if (!started) {
    return (
      <div className="student">
        <div className="student__card">
          <Logo />
          <h2>{exam.title}</h2>
          <p className="muted small">{exam.subject} {exam.grade ? `· ${exam.grade}` : ''} · {exam.questions.length} سؤال</p>
          <div className="form">
            <label className="field">
              <span>اسمك</span>
              <input value={student.name} onChange={(e) => setStudent({ ...student, name: e.target.value })} placeholder="الاسم بالكامل" />
            </label>
            <label className="field">
              <span>رقم الموبايل (اختياري)</span>
              <input value={student.phone} onChange={(e) => setStudent({ ...student, phone: e.target.value })} placeholder="01xxxxxxxxx" dir="ltr" />
            </label>
            {!student.name.trim() && <p className="muted small">اكتب اسمك الأول عشان تبدأ.</p>}
            <button className="btn btn--primary btn--block" disabled={!student.name.trim()} onClick={() => setStarted(true)}>
              ابدأ الامتحان
            </button>
          </div>
        </div>
      </div>
    );
  }

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await api.submitExam(token, {
        studentName: student.name,
        studentPhone: student.phone,
        answers: exam.questions.map((q) => ({
          questionId: q.id,
          selectedIndex: answers[q.id]?.selectedIndex ?? null,
          text: answers[q.id]?.text ?? ''
        }))
      });
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const answered = exam.questions.filter((q) => {
    const a = answers[q.id];
    return a && (a.selectedIndex != null || (a.text && a.text.trim()));
  }).length;

  return (
    <div className="student">
      <div className="student__bar">
        <Logo small />
        <span className="muted small">جاوبت {answered} من {exam.questions.length}</span>
      </div>
      <div className="student__list">
        {exam.questions.map((q, i) => (
          <div key={q.id} className="student__q">
            <div className="qview__head">
              <span className="badge">{i + 1}</span>
              <span className="chip chip--soft">{q.points} درجة</span>
            </div>
            <p className="qview__text">{q.text}</p>
            {q.type === 'mcq' ? (
              <div className="choices">
                {q.options.map((opt, oi) => (
                  <label key={oi} className={answers[q.id]?.selectedIndex === oi ? 'choice choice--on' : 'choice'}>
                    <input
                      type="radio"
                      name={q.id}
                      checked={answers[q.id]?.selectedIndex === oi}
                      onChange={() => setAnswers((a) => ({ ...a, [q.id]: { selectedIndex: oi, text: '' } }))}
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            ) : (
              <textarea
                rows={q.type === 'essay' ? 5 : 3}
                placeholder="اكتب إجابتك هنا…"
                value={answers[q.id]?.text || ''}
                onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: { selectedIndex: null, text: e.target.value } }))}
              />
            )}
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="student__foot">
        <button className="btn btn--primary btn--block" onClick={submit} disabled={busy}>
          {busy ? 'بنبعت…' : 'سلّم الامتحان'}
        </button>
      </div>
    </div>
  );
}
