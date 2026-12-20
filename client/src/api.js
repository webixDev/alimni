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
  adminOverview: () => request('/admin/overview'),
  adminTeacher: (id) => request(`/admin/teachers/${id}`),
  generate: (formData) => request('/generate', { method: 'POST', body: formData, raw: true }),
  createExam: (body) => request('/exams', { method: 'POST', body }),
  listExams: () => request('/exams'),
  getExam: (id) => request(`/exams/${id}`),
  updateExam: (id, body) => request(`/exams/${id}`, { method: 'PATCH', body }),
  deleteExam: (id) => request(`/exams/${id}`, { method: 'DELETE' }),
  report: (id) => request(`/exams/${id}/report`),
  publicExam: (token) => request(`/public/exam/${token}`, { auth: false }),
  publicSite: (slug) => request(`/public/site?slug=${encodeURIComponent(slug)}`, { auth: false }),
  onboarding: (body) => request('/onboarding', { method: 'POST', body }),
  checkSlug: (slug) => request(`/branding/check?slug=${encodeURIComponent(slug)}`, { auth: false }),
  submitExam: (token, body) => request(`/public/exam/${token}/submit`, { method: 'POST', body, auth: false }),
  gradeSubmission: (id) => request(`/submissions/${id}/grade`, { method: 'POST' }),
  overrideAnswer: (id, questionId, body) => request(`/submissions/${id}/answers/${questionId}`, { method: 'PATCH', body }),
  services: () => request('/services'),
  saveServices: (items) => request('/services', { method: 'PATCH', body: { items } }),
  purchaseService: (key) => request(`/services/${key}/purchase`, { method: 'POST', body: { provider: 'demo' } }),
  listCourses: () => request('/courses'),
  createCourse: (body) => request('/courses', { method: 'POST', body }),
  getCourse: (id) => request(`/courses/${id}`),
  updateCourse: (id, body) => request(`/courses/${id}`, { method: 'PATCH', body }),
  deleteCourse: (id) => request(`/courses/${id}`, { method: 'DELETE' }),
  addLesson: (id, body) => request(`/courses/${id}/lessons`, { method: 'POST', body }),
  deleteLesson: (id) => request(`/lessons/${id}`, { method: 'DELETE' }),
  listAnnouncements: () => request('/announcements'),
  createAnnouncement: (body) => request('/announcements', { method: 'POST', body }),
  deleteAnnouncement: (id) => request(`/announcements/${id}`, { method: 'DELETE' }),
  overview: () => request('/overview'),
  listHandouts: () => request('/handouts'),
  createHandout: (body) => request('/handouts', { method: 'POST', body }),
  getHandout: (id) => request(`/handouts/${id}`),
  updateHandout: (id, body) => request(`/handouts/${id}`, { method: 'PATCH', body }),
  deleteHandout: (id) => request(`/handouts/${id}`, { method: 'DELETE' }),
  listSessions: () => request('/sessions'),
  createSession: (body) => request('/sessions', { method: 'POST', body }),
  deleteSession: (id) => request(`/sessions/${id}`, { method: 'DELETE' }),
  sessionAttendance: (id) => request(`/sessions/${id}/attendance`),
  joinSession: (id, slug, body) => request(`/public/session/${id}/join?slug=${encodeURIComponent(slug)}`, { method: 'POST', body, auth: false }),
  publicCourse: (id, slug) => request(`/public/course/${id}?slug=${encodeURIComponent(slug)}`, { auth: false }),
  publicResult: (token) => request(`/public/result/${encodeURIComponent(token)}`, { auth: false }),
  studentResults: (slug, { name, phone }) =>
    request(`/public/site/${encodeURIComponent(slug)}/results?name=${encodeURIComponent(name)}&phone=${encodeURIComponent(phone)}`, { auth: false }),
  activation: () => request('/activation'),
  requestActivation: (note) => request('/activation/request', { method: 'POST', body: { note } }),
  adminRequests: (status = 'pending') => request(`/admin/requests?status=${status}`),
  decideRequest: (id, approve, note = '') => request(`/admin/requests/${id}/decide`, { method: 'POST', body: { approve, note } }),
  students: () => request('/students'),
  student: (id) => request(`/students/${id}`),
  importStudents: (text) => request('/students/import', { method: 'POST', body: { text } }),
  examAnswersVisibility: (id, showAnswers) =>
    request(`/exams/${id}/answers-visibility`, { method: 'PATCH', body: { showAnswers } })
};
