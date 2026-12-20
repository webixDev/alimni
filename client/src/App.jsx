import React, { useEffect, useState, useCallback } from 'react';
import { api, getToken, setToken } from './api.js';
import Auth from './views/Auth.jsx';
import Dashboard from './views/Dashboard.jsx';
import Admin from './views/Admin.jsx';
import ExamDetail from './views/ExamDetail.jsx';
import StudentExam from './views/StudentExam.jsx';
import Result from './views/Result.jsx';
import StudentResults from './views/StudentResults.jsx';
import Onboarding from './views/Onboarding.jsx';
import Landing from './views/Landing.jsx';
import Activation from './views/Activation.jsx';
import TenantHome from './views/TenantHome.jsx';
import PublicCourse from './views/PublicCourse.jsx';
import { tenantFromLocation } from './tenant.js';
import Shell from './Shell.jsx';

export function navigate(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onChange = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onChange);
    return () => window.removeEventListener('popstate', onChange);
  }, []);
  return path;
}

export function Logo({ small }) {
  return (
    <div className={`logo ${small ? 'logo--small' : ''}`}>
      <span className="logo__mark">ع</span>
      <span className="logo__text">
        علمني
        <span className="logo__by">منتج من Webix</span>
      </span>
    </div>
  );
}

export function Header({ teacher, onLogout }) {
  return (
    <header className="topbar">
      <a className="topbar__brand" href="/" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
        <Logo small />
      </a>
      {teacher && (
        <div className="topbar__right">
          <span className="topbar__name">{teacher.name}</span>
          <button className="btn btn--ghost" onClick={onLogout}>خروج</button>
        </div>
      )}
    </header>
  );
}

export default function App() {
  const path = useRoute();
  const [teacher, setTeacher] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dashTab, setDashTab] = useState('exams');

  const loadMe = useCallback(async () => {
    if (!getToken()) {
      setTeacher(null);
      setLoading(false);
      return;
    }
    try {
      const { teacher } = await api.me();
      setTeacher(teacher);
    } catch {
      setToken(null);
      setTeacher(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const onAuthed = (data) => {
    setToken(data.token);
    setTeacher(data.teacher);
    navigate('/');
  };

  const onLogout = () => {
    setToken(null);
    setTeacher(null);
    navigate('/');
  };

  const studentMatch = path.match(/^\/exam\/([^/]+)\/?$/);
  if (studentMatch) return <StudentExam token={studentMatch[1]} />;

  // A student's own result, reached only through the private link he was given
  const resultMatch = path.match(/^\/result\/([A-Za-z0-9]+)\/?$/);
  if (resultMatch) return <Result token={resultMatch[1]} />;

  // A student's own results list inside one teacher's platform
  const studentResultsMatch = path.match(/^\/p\/([a-z0-9-]+)\/results\/?$/i);
  if (studentResultsMatch) return <StudentResults slug={studentResultsMatch[1].toLowerCase()} />;

  // A course page inside a teacher's platform: /p/<slug>/course/<id>
  const courseMatch = path.match(/^\/p\/([a-z0-9-]+)\/course\/([^/]+)\/?$/i);
  if (courseMatch) return <PublicCourse slug={courseMatch[1].toLowerCase()} id={courseMatch[2]} />;

  // A teacher's own platform lives on its subdomain (or /p/<slug> before the domain exists)
  const tenant = tenantFromLocation();
  if (tenant) return <TenantHome slug={tenant} />;

  if (loading) {
    return (
      <div className="center-screen">
        <Logo />
        <p className="muted">لحظة…</p>
      </div>
    );
  }

  if (!teacher) {
    if (path === '/login' || path === '/signup') return <Auth onAuthed={onAuthed} initialMode={path === '/signup' ? 'signup' : 'login'} />;
    return <Landing onStart={() => navigate('/signup')} onLogin={() => navigate('/login')} />;
  }

  if (!teacher.slug) {
    return (
      <Onboarding
        teacher={teacher}
        onDone={(updated) => setTeacher(updated)}
      />
    );
  }

  if (path === '/admin') {
    return (
      <Shell teacher={teacher} active="admin" onNav={(k) => { setDashTab(k); navigate('/dashboard'); }} onLogout={onLogout} title="لوحة المشرف">
        <Admin />
      </Shell>
    );
  }

  const detailMatch = path.match(/^\/dashboard\/exam\/([a-f0-9]{24})\/?$/i);
  if (detailMatch) {
    return (
      <Shell teacher={teacher} active="exams" onNav={(k) => { setDashTab(k); navigate('/dashboard'); }} onLogout={onLogout} title="تفاصيل الامتحان">
        <ExamDetail id={detailMatch[1]} teacher={teacher} />
      </Shell>
    );
  }

  return (
    <Shell teacher={teacher} active={dashTab} onNav={setDashTab} onLogout={onLogout} title={teacher.platformName || 'علمني'}>
      {dashTab === 'activate' ? <Activation teacher={teacher} /> : <Dashboard teacher={teacher} tab={dashTab} onNav={setDashTab} />}
    </Shell>
  );
}
