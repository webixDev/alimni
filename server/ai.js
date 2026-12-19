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
  return {
    id: q.id || `q${index + 1}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    text: String(q.text || '').trim(),
    options,
    correctIndex: type === 'mcq' ? Math.min(Math.max(0, Number(q.correct_index) || 0), Math.max(0, options.length - 1)) : null,
    modelAnswer: String(q.model_answer || '').trim(),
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
