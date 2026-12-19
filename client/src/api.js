const TOKEN_KEY = 'alimni_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, { method = 'GET', body, auth = true, raw = false } = {}) {
  const headers = {};
  if (!raw) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: raw ? body : body != null ? JSON.stringify(body) : undefined
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const error = new Error(data?.error || 'حصل خطأ، جرّب تاني');
    error.status = res.status;
    throw error;
  }
  return data;
}

export const api = {
  signup: (body) => request('/auth/signup', { method: 'POST', body, auth: false }),
  login: (body) => request('/auth/login', { method: 'POST', body, auth: false }),
  me: () => request('/me'),
  generate: (formData) => request('/generate', { method: 'POST', body: formData, raw: true }),
  createExam: (body) => request('/exams', { method: 'POST', body }),
  listExams: () => request('/exams'),
  getExam: (id) => request(`/exams/${id}`),
  updateExam: (id, body) => request(`/exams/${id}`, { method: 'PATCH', body }),
  deleteExam: (id) => request(`/exams/${id}`, { method: 'DELETE' }),
  report: (id) => request(`/exams/${id}/report`),
  publicExam: (token) => request(`/public/exam/${token}`, { auth: false }),
  submitExam: (token, body) => request(`/public/exam/${token}/submit`, { method: 'POST', body, auth: false }),
  gradeSubmission: (id) => request(`/submissions/${id}/grade`, { method: 'POST' }),
  overrideAnswer: (id, questionId, body) => request(`/submissions/${id}/answers/${questionId}`, { method: 'PATCH', body })
};
