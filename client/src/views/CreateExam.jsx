import React, { useRef, useState } from 'react';
import { api } from '../api.js';

const MODES = [
  { id: 'topic', label: 'اكتب الموضوع' },
  { id: 'text', label: 'الصق نص المنهج' },
  { id: 'file', label: 'ارفع ملف أو صور' }
];

export default function CreateExam({ onCancel, onCreated }) {
  const [mode, setMode] = useState('topic');
  const [meta, setMeta] = useState({ title: '', subject: '', grade: '', count: 8, difficulty: 'mixed' });
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef(null);

  const set = (key) => (e) => setMeta((m) => ({ ...m, [key]: e.target.value }));

  const generate = async () => {
    setError('');
    if (mode === 'topic' && !topic.trim()) return setError('اكتب موضوع الدرس الأول');
    if (mode === 'text' && text.trim().length < 50) return setError('النص قصير جدًا، الصق محتوى الدرس');
    if (mode === 'file' && files.length === 0) return setError('اختار ملف PDF أو صور المنهج');
    setBusy(true);
    try {
      const form = new FormData();
      form.append('subject', meta.subject);
      form.append('grade', meta.grade);
      form.append('topic', mode === 'topic' ? topic : meta.title);
      form.append('text', mode === 'text' ? text : '');
      form.append('count', String(meta.count));
      form.append('difficulty', meta.difficulty);
      if (mode === 'file') files.forEach((f) => form.append('files', f));
      const { questions } = await api.generate(form);
      setQuestions(questions);
      if (!meta.title) setMeta((m) => ({ ...m, title: topic || (mode === 'file' ? 'امتحان من ملف المنهج' : 'امتحان جديد') }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const updateQuestion = (index, patch) => {
    setQuestions((qs) => qs.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      const { exam } = await api.createExam({
        title: meta.title,
        subject: meta.subject,
        grade: meta.grade,
        questions
      });
      onCreated(exam);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="create">
      <div className="page__head">
        <div>
          <h1>امتحان جديد</h1>
          <p className="muted">اختار طريقة إدخال المنهج، والـAI يكتب الأسئلة.</p>
        </div>
        <button className="btn btn--ghost" onClick={onCancel}>رجوع</button>
      </div>

      <div className="create__grid">
        <div className="card">
          <div className="tabs tabs--sm">
            {MODES.map((m) => (
              <button key={m.id} className={mode === m.id ? 'tab tab--active' : 'tab'} onClick={() => setMode(m.id)}>{m.label}</button>
            ))}
          </div>

          <div className="form">
            <div className="row">
              <label className="field">
                <span>اسم الامتحان</span>
                <input value={meta.title} onChange={set('title')} placeholder="مثال: امتحان البناء الضوئي" />
              </label>
              <label className="field">
                <span>المادة</span>
                <input value={meta.subject} onChange={set('subject')} placeholder="أحياء" />
              </label>
            </div>
            <div className="row">
              <label className="field">
                <span>الصف</span>
                <input value={meta.grade} onChange={set('grade')} placeholder="3 ثانوي" />
              </label>
              <label className="field">
                <span>عدد الأسئلة</span>
                <input type="number" min="3" max="20" value={meta.count} onChange={set('count')} />
              </label>
              <label className="field">
                <span>الصعوبة</span>
                <select value={meta.difficulty} onChange={set('difficulty')}>
                  <option value="mixed">متنوعة</option>
                  <option value="easy">سهل</option>
                  <option value="medium">متوسط</option>
                  <option value="hard">صعب</option>
                </select>
              </label>
            </div>

            {mode === 'topic' && (
              <label className="field">
                <span>الموضوع أو الدرس</span>
                <textarea rows={4} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: البناء الضوئي — أحياء 3 ثانوي، الفصل الثالث" />
              </label>
            )}
            {mode === 'text' && (
              <label className="field">
                <span>نص المنهج</span>
                <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="الصق محتوى الدرس هنا…" />
              </label>
            )}
            {mode === 'file' && (
              <div className="field">
                <span>ملفات المنهج (PDF أو صور، أقصى 8 ميجا للملف)</span>
                <input ref={fileInput} type="file" accept="application/pdf,image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} />
                {files.length > 0 && (
                  <ul className="filelist">
                    {files.map((f) => <li key={f.name}>{f.name} — {(f.size / 1024 / 1024).toFixed(1)} ميجا</li>)}
                  </ul>
                )}
              </div>
            )}

            {error && <p className="error">{error}</p>}
            <button className="btn btn--primary" onClick={generate} disabled={busy}>
              {busy ? 'بنجهز الأسئلة… (ممكن تاخد نص دقيقة)' : 'ولّد الأسئلة'}
            </button>
          </div>
        </div>

        <div className="card">
          <h3>الأسئلة</h3>
          {questions.length === 0 ? (
            <p className="muted small">لسه مفيش أسئلة. اختار طريقة الإدخال واضغط «ولّد الأسئلة».</p>
          ) : (
            <>
              <div className="qlist">
                {questions.map((q, i) => (
                  <div key={q.id} className="qitem">
                    <div className="qitem__head">
                      <span className="badge">{i + 1}</span>
                      <span className="chip">{q.type === 'mcq' ? 'اختيار متعدد' : q.type === 'short' ? 'إجابة قصيرة' : 'مقالي'}</span>
                      <span className="chip chip--soft">{q.difficulty === 'easy' ? 'سهل' : q.difficulty === 'hard' ? 'صعب' : 'متوسط'}</span>
                      <span className="chip chip--soft">{q.points} درجة</span>
                    </div>
                    <textarea
                      rows={2}
                      value={q.text}
                      onChange={(e) => updateQuestion(i, { text: e.target.value })}
                    />
                    {q.type === 'mcq' && (
                      <ol className="opts">
                        {q.options.map((opt, oi) => (
                          <li key={oi} className={oi === q.correctIndex ? 'opt opt--correct' : 'opt'}>
                            <button
                              type="button"
                              className="opt__pick"
                              onClick={() => updateQuestion(i, { correctIndex: oi })}
                              title="حدد الإجابة الصحيحة"
                            >
                              {oi === q.correctIndex ? '✓' : '○'}
                            </button>
                            <input value={opt} onChange={(e) => {
                              const options = q.options.slice();
                              options[oi] = e.target.value;
                              updateQuestion(i, { options });
                            }} />
                          </li>
                        ))}
                      </ol>
                    )}
                    {q.type !== 'mcq' && (
                      <label className="field field--inline">
                        <span>الإجابة النموذجية</span>
                        <textarea rows={2} value={q.modelAnswer} onChange={(e) => updateQuestion(i, { modelAnswer: e.target.value })} />
                      </label>
                    )}
                  </div>
                ))}
              </div>
              <button className="btn btn--primary btn--block" onClick={save} disabled={busy}>
                {busy ? 'بنحفظ…' : 'احفظ الامتحان واعمل لينك الطلبة'}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
