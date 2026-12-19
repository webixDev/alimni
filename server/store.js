import crypto from 'node:crypto';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pool;

export function newId() {
  return crypto.randomBytes(12).toString('hex');
}

export async function getPool() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL غير مضبوط');
  pool = new pg.Pool({
    connectionString,
    ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
    max: 5
  });
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
  return pool;
}

export async function q(text, params) {
  const p = await getPool();
  return p.query(text, params);
}

/* teachers */

export async function createTeacher({ name, email, passwordHash }) {
  const id = newId();
  const { rows } = await q(
    'INSERT INTO teachers (id, name, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING id, name, email',
    [id, name, email, passwordHash]
  );
  return rows[0];
}

export async function findTeacherByEmail(email) {
  const { rows } = await q('SELECT * FROM teachers WHERE email = $1', [email]);
  return rows[0] || null;
}

export async function findTeacherById(id) {
  const { rows } = await q('SELECT id, name, email FROM teachers WHERE id = $1', [id]);
  return rows[0] || null;
}

/* exams */

export async function createExam({ teacherId, title, subject, grade, questions, token }) {
  const id = newId();
  const { rows } = await q(
    `INSERT INTO exams (id, teacher_id, title, subject, grade, token, questions)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *`,
    [id, teacherId, title, subject, grade, token, JSON.stringify(questions)]
  );
  return shapeExam(rows[0]);
}

export async function listExams(teacherId) {
  const { rows } = await q(
    `SELECT e.id, e.title, e.subject, e.grade, e.token, e.created_at,
            (SELECT count(*) FROM submissions s WHERE s.exam_id = e.id)::int AS submissions
       FROM exams e WHERE e.teacher_id = $1 ORDER BY e.created_at DESC LIMIT 100`,
    [teacherId]
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    subject: r.subject,
    grade: r.grade,
    token: r.token,
    createdAt: r.created_at,
    submissions: r.submissions
  }));
}

export async function getExam(id, teacherId) {
  const { rows } = await q('SELECT * FROM exams WHERE id = $1 AND teacher_id = $2', [id, teacherId]);
  return rows[0] ? shapeExam(rows[0]) : null;
}

export async function getExamByToken(token) {
  const { rows } = await q('SELECT * FROM exams WHERE token = $1', [token]);
  return rows[0] ? shapeExam(rows[0]) : null;
}

export async function updateExam(id, teacherId, { title, subject, grade, questions }) {
  const { rowCount } = await q(
    `UPDATE exams SET title=$3, subject=$4, grade=$5, questions=$6::jsonb, updated_at=now()
      WHERE id=$1 AND teacher_id=$2`,
    [id, teacherId, title, subject, grade, JSON.stringify(questions)]
  );
  return rowCount > 0;
}

export async function deleteExam(id, teacherId) {
  await q('DELETE FROM exams WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
}

/* submissions */

export async function createSubmission({ examId, teacherId, studentName, studentPhone, answers }) {
  const id = newId();
  await q(
    `INSERT INTO submissions (id, exam_id, teacher_id, student_name, student_phone, answers)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [id, examId, teacherId, studentName, studentPhone, JSON.stringify(answers)]
  );
  return id;
}

export async function listSubmissions(examId) {
  const { rows } = await q('SELECT * FROM submissions WHERE exam_id=$1 ORDER BY submitted_at DESC', [examId]);
  return rows.map(shapeSubmission);
}

export async function getSubmission(id, teacherId) {
  const { rows } = await q('SELECT * FROM submissions WHERE id=$1 AND teacher_id=$2', [id, teacherId]);
  return rows[0] ? shapeSubmission(rows[0]) : null;
}

export async function saveAnswers(id, answers) {
  await q('UPDATE submissions SET answers=$2::jsonb, graded_at=now() WHERE id=$1', [id, JSON.stringify(answers)]);
}

function shapeExam(row) {
  return {
    id: row.id,
    _id: row.id,
    teacherId: row.teacher_id,
    title: row.title,
    subject: row.subject,
    grade: row.grade,
    token: row.token,
    questions: row.questions,
    createdAt: row.created_at
  };
}

function shapeSubmission(row) {
  return {
    id: row.id,
    _id: row.id,
    examId: row.exam_id,
    teacherId: row.teacher_id,
    studentName: row.student_name,
    studentPhone: row.student_phone,
    answers: row.answers,
    submittedAt: row.submitted_at,
    gradedAt: row.graded_at
  };
}
