const MODEL_CANDIDATES = () => [
  process.env.GEMINI_MODEL,
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-lite-latest'
].filter(Boolean);

export class AiKeyMissing extends Error {
  constructor() {
    super('AI_KEY_MISSING');
    this.code = 'AI_KEY_MISSING';
  }
}

async function callGemini({ parts, schema, temperature = 0.4 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiKeyMissing();
  let lastError = null;
  const tried = new Set();
  for (const model of MODEL_CANDIDATES()) {
    if (tried.has(model)) continue;
    tried.add(model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
        ...(schema ? { responseSchema: schema } : {})
      }
    };
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch (err) {
      lastError = err;
      continue;
    }
    if (res.ok) {
      const json = await res.json();
      const text = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      if (!text) throw new Error('رد الموديل فاضي');
      return text;
    }
    const detail = (await res.text()).slice(0, 400);
    lastError = new Error(`Gemini ${res.status}: ${detail}`);
    if (![404, 429, 500, 502, 503].includes(res.status)) break;
  }
  throw lastError || new Error('تعذر الاتصال بموديل الذكاء الاصطناعي');
}

const QUESTIONS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING', enum: ['mcq', 'short', 'essay'] },
          text: { type: 'STRING' },
          options: { type: 'ARRAY', items: { type: 'STRING' } },
          correct_index: { type: 'INTEGER' },
          model_answer: { type: 'STRING' },
          points: { type: 'INTEGER' },
          difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] }
        },
        required: ['type', 'text', 'points', 'difficulty']
      }
    }
  },
  required: ['questions']
};

export async function generateQuestions({ subject, grade, topic, text, files, count, difficulty }) {
  const parts = [];
  const brief = [
    `المادة: ${subject || 'غير محددة'}`,
    `الصف: ${grade || 'غير محدد'}`,
    topic ? `الدرس/الموضوع: ${topic}` : '',
    `عدد الأسئلة المطلوب: ${count}`,
    `مستوى الصعوبة المطلوب: ${difficulty === 'mixed' ? 'متنوع بين سهل ومتوسط وصعب' : difficulty}`
  ].filter(Boolean).join('\n');

  parts.push({
    text: `أنت مدرس مصري خبير في إعداد الامتحانات. اقرأ المنهج المرفق أو النص، واكتب ${count} أسئلة امتحان من المادة نفسها باللهجة العربية الفصحى المبسطة.\n\n${brief}\n\nقواعد مهمة:\n- اكتب كل الأسئلة من محتوى المنهج المرفق فقط، وممنوع تأليف معلومات من بره المنهج.\n- نوع السؤال: "mcq" لسؤال اختيار من متعدد (لازم 4 اختيارات و correct_index من 0 لـ 3)، أو "short" لسؤال إجابة قصيرة (اكتب model_answer)، أو "essay" لسؤال مقالي (اكتب model_answer نموذجية).\n- خلط الأنواع: حوالي 60% اختيار من متعدد، والباقي إجابة قصيرة ومقالي.\n- كل سؤال له points (من 1 لـ 5) و difficulty.\n- الأسئلة تكون واضحة وقابلة للتصحيح آليًا.\n- اكتب كل النصوص بالعربي.\n\n${text ? `نص المنهج:\n${text}` : ''}`
  });

  for (const file of files || []) {
    parts.push({ inline_data: { mime_type: file.mimeType, data: file.data } });
  }

  const raw = await callGemini({ parts, schema: QUESTIONS_SCHEMA, temperature: 0.5 });
  const parsed = JSON.parse(raw);
  const questions = (parsed.questions || []).slice(0, count).map((q, i) => normalizeQuestion(q, i));
  if (!questions.length) throw new Error('الموديل رجّع بدون أسئلة، جرّب تاني');
  return questions;
}

export function normalizeQuestion(q, index = 0) {
  const type = ['mcq', 'short', 'essay'].includes(q.type) ? q.type : 'short';
  const options = type === 'mcq' ? (q.options || []).map(String).slice(0, 4) : [];
  const points = Math.min(10, Math.max(1, Number(q.points) || (type === 'mcq' ? 1 : 3)));
  const correctIndex = q.correctIndex ?? q.correct_index ?? 0;
  const modelAnswer = q.modelAnswer ?? q.model_answer ?? '';
  return {
    id: q.id || `q${index + 1}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    text: String(q.text || '').trim(),
    options,
    correctIndex: type === 'mcq' ? Math.min(Math.max(0, Number(correctIndex) || 0), Math.max(0, options.length - 1)) : null,
    modelAnswer: String(modelAnswer).trim(),
    points,
    difficulty: ['easy', 'medium', 'hard'].includes(q.difficulty) ? q.difficulty : 'medium'
  };
}

const GRADE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    score: { type: 'NUMBER' },
    feedback: { type: 'STRING' },
    verdict: { type: 'STRING', enum: ['correct', 'partial', 'wrong'] }
  },
  required: ['score', 'feedback', 'verdict']
};

export async function gradeAnswer({ question, answer, maxPoints }) {
  const parts = [{
    text: `أنت مصحح امتحانات مصري دقيق وعادل.\n\nالسؤال: ${question.text}\nالإجابة النموذجية: ${question.modelAnswer || 'غير متاحة'}\nدرجة السؤال الكاملة: ${maxPoints}\nإجابة الطالب: ${answer || '(لم يجب)'}\n\nقيّم إجابة الطالب. score رقم من 0 لـ ${maxPoints} (يجوز كسر عشري). feedback جملة أو جملتين بالعربي تشرح للطالب إيه الصح وإيه الناقص. verdict واحد من correct / partial / wrong.\nلو الطالب جاوب بمعنى صحيح بكلمات مختلفة اعتبرها صح.`
  }];
  const raw = await callGemini({ parts, schema: GRADE_SCHEMA, temperature: 0.2 });
  const parsed = JSON.parse(raw);
  const score = Math.min(maxPoints, Math.max(0, Number(parsed.score) || 0));
  return {
    score: Math.round(score * 2) / 2,
    feedback: String(parsed.feedback || '').trim(),
    verdict: ['correct', 'partial', 'wrong'].includes(parsed.verdict) ? parsed.verdict : 'partial'
  };
}

/* ---------------- handout (ملزمة) generator ---------------- */

const HANDOUT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    subtitle: { type: 'STRING' },
    lessons: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          points: { type: 'ARRAY', items: { type: 'STRING' } },
          mindMap: {
            type: 'OBJECT',
            properties: {
              center: { type: 'STRING' },
              branches: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    label: { type: 'STRING' },
                    children: { type: 'ARRAY', items: { type: 'STRING' } }
                  },
                  required: ['label']
                }
              }
            },
            required: ['center', 'branches']
          }
        },
        required: ['title', 'points', 'mindMap']
      }
    }
  },
  required: ['title', 'lessons']
};

export async function generateHandout({ courseTitle, subject, lessons }) {
  const outline = lessons
    .map((l, i) => `${i + 1}. ${l.title}\n${String(l.body || '').slice(0, 900)}`)
    .join('\n\n');
  const text = await callGemini({
    parts: [{
      text: `أنت مدرس خبير. اعمل ملزمة مراجعة عربية (مصر) لكورس "${courseTitle}"${subject ? ` — مادة ${subject}` : ''}.
الدروس بالترتيب:
${outline}

المطلوب لكل درس: ٣–٦ نقاط أساسية مختصرة (سطر واحد كل نقطة)، وخريطة ذهنية بعنوان مركزي و٣–٥ فروع، كل فرع له ١–٣ عناصر فرعية.
العنوان الكلي للملزمة والعنوان الفرعي (سطر واحد). اكتب بالعربي الفصيح المبسط، بدون حشو.`
    }],
    schema: HANDOUT_SCHEMA,
    temperature: 0.35
  });
  const parsed = JSON.parse(text);
  return {
    title: String(parsed.title || courseTitle || 'ملزمة').slice(0, 140),
    subtitle: String(parsed.subtitle || '').slice(0, 200),
    lessons: (parsed.lessons || []).slice(0, 40).map((l) => ({
      title: String(l.title || '').slice(0, 160),
      points: (l.points || []).slice(0, 8).map((p) => String(p).slice(0, 300)),
      mindMap: {
        center: String(l.mindMap?.center || l.title || '').slice(0, 80),
        branches: (l.mindMap?.branches || []).slice(0, 6).map((b) => ({
          label: String(b.label || '').slice(0, 80),
          children: (b.children || []).slice(0, 4).map((c) => String(c).slice(0, 80))
        }))
      }
    }))
  };
}
