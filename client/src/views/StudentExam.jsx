import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Logo } from '../App.jsx';

// Deterministic shuffle so the same student always sees the same order (stable on refresh)
function seededShuffle(list, seedText) {
  let seed = 0;
  for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) % 2147483647;
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export default function StudentExam({ token }) {
  const [exam, setExam] = useState(null);
  const [error, setError] = useState('');
  const [student, setStudent] = useState({ name: '', phone: '' });
  const [started, setStarted] = useState(false);
  const [answers, setAnswers] = useState({});
  const [done, setDone] = useState(false);
  const [resultToken, setResultToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [focusLost, setFocusLost] = useState(0);
  const startedAt = useRef(null);

  useEffect(() => {
    api.publicExam(token).then((d) => setExam(d.exam)).catch((e) => setError(e.message));
  }, [token]);

  // integrity signals: tab switches and focus loss are counted, never blocked
  useEffect(() => {
    if (!started || done) return;
    const bump = () => setFocusLost((n) => n + 1);
    const onVis = () => { if (document.hidden) bump(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', bump);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', bump);
    };
  }, [started, done]);

  // copy / paste / right click are blocked on the exam page
  useEffect(() => {
    if (!started || done) return;
    const stop = (e) => e.preventDefault();
    document.addEventListener('copy', stop);
    document.addEventListener('cut', stop);
    document.addEventListener('paste', stop);
    document.addEventListener('contextmenu', stop);
    return () => {
      document.removeEventListener('copy', stop);
      document.removeEventListener('cut', stop);
      document.removeEventListener('paste', stop);
      document.removeEventListener('contextmenu', stop);
    };
  }, [started, done]);

  const seed = `${student.name}|${student.phone}|${token}`;
  const questions = useMemo(() => {
    if (!exam) return [];
    return seededShuffle(exam.questions, seed);
  }, [exam, seed]);
  const optionOrder = useMemo(() => {
    const map = {};
    for (const q of questions) {
      map[q.id] = q.options ? seededShuffle(q.options.map((_, i) => i), seed + q.id) : [];
    }
    return map;
  }, [questions, seed]);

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
          <p className="muted">إجاباتك وصلت للمدرس.</p>
          {resultToken ? (
            <>
              <a className="btn btn--primary btn--block" href={`/result/${resultToken}`}>شوف نتيجتك</a>
              <p className="muted small">اللينك ده بتاعك انت بس — احفظه عشان ترجع لنتيجتك في أي وقت.</p>
            </>
          ) : (
            <p className="muted">النتيجة هتوصلك من المدرس.</p>
          )}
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
            <p className="muted small exam__note">
              اسمك هيظهر كعلامة مائية على كل سؤال، وترتيب الأسئلة مختلف لكل طالب،
              والتنقل بين التابات بيتسجل ويظهر للمدرس في التقرير.
              بصراحة: مفيش تقنية ويب بتمنع تسجيل الشاشة — العلامة المائية والرصد بيخلّوا أي تسريب معروف صاحبه.
            </p>
            <button className="btn btn--primary btn--block" disabled={!student.name.trim()} onClick={() => { startedAt.current = Date.now(); setStarted(true); }}>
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
      const res = await api.submitExam(token, {
        studentName: student.name,
        studentPhone: student.phone,
        focusLost,
        meta: { seconds: Math.round((Date.now() - (startedAt.current || Date.now())) / 1000), order: questions.map((q) => q.id) },
        answers: exam.questions.map((q) => ({
          questionId: q.id,
          selectedIndex: answers[q.id]?.selectedIndex ?? null,
          text: answers[q.id]?.text ?? ''
        }))
      });
      setDone(true);
      if (res?.resultToken) {
        setResultToken(res.resultToken);
        localStorage.setItem('alimni_last_result', res.resultToken);
      }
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

  const mark = `${student.name}${student.phone ? ' · ' + student.phone : ''}`;

  return (
    <div className="student exam" onContextMenu={(e) => e.preventDefault()}>
      <div className="exam__wm" aria-hidden="true">
        {Array.from({ length: 12 }).map((_, i) => <span key={i}>{mark}</span>)}
      </div>
      <div className="student__bar">
        <Logo small />
        <span className="muted small">جاوبت {answered} من {exam.questions.length}</span>
      </div>
      <div className="student__list">
        {questions.map((q, i) => (
          <div key={q.id} className="student__q">
            <div className="qview__head">
              <span className="badge">{i + 1}</span>
              <span className="chip chip--soft">{q.points} درجة</span>
              <span className="exam__mark" aria-hidden="true">{mark}</span>
            </div>
            <p className="qview__text">{q.text}</p>
            {q.type === 'mcq' ? (
              <div className="choices">
                {(optionOrder[q.id] || []).map((oi) => (
                  <label key={oi} className={answers[q.id]?.selectedIndex === oi ? 'choice choice--on' : 'choice'}>
                    <input
                      type="radio"
                      name={q.id}
                      checked={answers[q.id]?.selectedIndex === oi}
                      onChange={() => setAnswers((a) => ({ ...a, [q.id]: { selectedIndex: oi, text: '' } }))}
                    />
                    <span>{q.options[oi]}</span>
                  </label>
                ))}
              </div>
            ) : (
              <textarea
                rows={q.type === 'essay' ? 5 : 3}
                placeholder="اكتب إجابتك هنا…"
                value={answers[q.id]?.text || ''}
                onPaste={(e) => e.preventDefault()}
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
