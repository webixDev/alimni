import React, { useEffect, useState, useCallback } from 'react';
import { api, getToken, setToken } from './api.js';
import Auth from './views/Auth.jsx';
import Dashboard from './views/Dashboard.jsx';
import ExamDetail from './views/ExamDetail.jsx';
import StudentExam from './views/StudentExam.jsx';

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

  if (loading) {
    return (
      <div className="center-screen">
        <Logo />
        <p className="muted">لحظة…</p>
      </div>
    );
  }

  if (!teacher) return <Auth onAuthed={onAuthed} />;

  const detailMatch = path.match(/^\/dashboard\/exam\/([a-f0-9]{24})\/?$/i);
  if (detailMatch) {
    return (
      <>
        <Header teacher={teacher} onLogout={onLogout} />
        <ExamDetail id={detailMatch[1]} teacher={teacher} />
      </>
    );
  }

  return (
    <>
      <Header teacher={teacher} onLogout={onLogout} />
      <Dashboard teacher={teacher} />
      <footer className="footer">
        علمني — منتج من <strong>Webix</strong> · منصة المدرسين المصرية
      </footer>
    </>
  );
}
