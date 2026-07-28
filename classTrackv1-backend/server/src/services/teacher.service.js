/**
 * server/src/services/teacher.service.js
 *
 * All business logic for the teacher role.
 * Controllers call these methods — no SQL, no bcrypt, no file I/O in controllers.
 */
const bcrypt   = require('bcryptjs');
const { ApiError } = require('../utils/response.util');
const { effectiveScore } = require('../utils/scoring.util');
const { generateTempPassword } = require('../utils/password.util');
const logger   = require('../utils/logger.util');

const classroomRepo  = require('../repositories/classroom.repository');
const taskRepo       = require('../repositories/task.repository');
const studentRepo    = require('../repositories/student.repository');
const submissionRepo = require('../repositories/submission.repository');
const auditRepo      = require('../repositories/audit.repository');
const notifRepo      = require('../repositories/notification.repository');

// ---------------------------------------------------------------------------
// Classrooms
// ---------------------------------------------------------------------------
async function getMyClassrooms(teacherId) {
  return classroomRepo.listByTeacher(teacherId);
}

async function _requireOwnedClassroom(classroomId, teacherId) {
  const classroom = await classroomRepo.belongsToTeacher(classroomId, teacherId);
  if (!classroom) throw ApiError.notFound('Classroom not found.');
  return classroom;
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------
async function createTask({ classroomId, teacherId, title, description, instructions, maxScore, dueDate, taskDate }) {
  const classroom = await _requireOwnedClassroom(classroomId, teacherId);

  const taskId = await taskRepo.create({
    classroom_id: Number(classroomId),
    teacher_id:   teacherId,
    title:        title.trim(),
    description:  description  || null,
    instructions: instructions || null,
    max_score:    maxScore     || 100,
    due_date:     dueDate      || null,
    task_date:    taskDate     || null,
  });

  // Bulk-notify every enrolled student immediately
  const studentIds = await notifRepo.getActiveStudentIds(Number(classroomId));
  await notifRepo.bulkInsertForClassroom(studentIds, {
    classroomId: Number(classroomId),
    taskId,
    type:    'task_posted',
    title:   `New task: ${title.trim()}`,
    message: `${classroom.name} has a new task${dueDate ? ` due ${dueDate}` : ''}.`,
  });

  logger.info('Task created, students notified', { taskId, classroomId, studentCount: studentIds.length });
  return taskId;
}

async function updateTask({ taskId, teacherId, title, description, maxScore, dueDate }) {
  const task = await taskRepo.belongsToTeacher(taskId, teacherId);
  if (!task) throw ApiError.notFound('Task not found.');

  const updates = {};
  if (title       !== undefined) updates.title       = title;
  if (description !== undefined) updates.description = description;
  if (maxScore    !== undefined) updates.max_score   = maxScore;
  if (dueDate     !== undefined) updates.due_date    = dueDate || null;

  await taskRepo.updateById(taskId, updates);
  logger.info('Task updated', { taskId, teacherId });
}

async function toggleTaskActive(taskId, teacherId) {
  const task = await taskRepo.belongsToTeacher(taskId, teacherId);
  if (!task) throw ApiError.notFound('Task not found.');
  await taskRepo.toggleActive(taskId);
  logger.info('Task visibility toggled', { taskId, teacherId });
}

async function getClassroomTasks(classroomId, teacherId) {
  await _requireOwnedClassroom(classroomId, teacherId);
  return taskRepo.listByClassroomForTeacher(classroomId);
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------
async function getTaskSubmissions(taskId, teacherId) {
  const task = await taskRepo.belongsToTeacher(taskId, teacherId);
  if (!task) throw ApiError.notFound('Task not found.');

  const students    = await studentRepo.listByClassroom(task.classroom_id);
  const submissions = await submissionRepo.listByTask(taskId);

  const byStudent = {};
  submissions.forEach((s) => {
    s.effective_score = effectiveScore(s);
    byStudent[s.student_id] = s;
  });

  return { task, roster: students.map((s) => ({ student: s, submission: byStudent[s.id] || null })) };
}

async function getSubmissionHistory(submissionId, teacherId) {
  const sub = await submissionRepo.belongsToTeacherClassroom(submissionId, teacherId);
  if (!sub) throw ApiError.notFound('Submission not found.');
  return submissionRepo.getVersionHistory(submissionId);
}

async function overrideScore({ submissionId, teacherId, teacherScore, teacherFeedback }) {
  const sub = await submissionRepo.belongsToTeacherClassroom(submissionId, teacherId);
  if (!sub) throw ApiError.notFound('Submission not found.');

  if (teacherScore !== null && teacherScore !== undefined) {
    const score = Number(teacherScore);
    if (Number.isNaN(score) || score < 0 || score > sub.max_score) {
      throw ApiError.badRequest(`Score must be between 0 and ${sub.max_score}.`);
    }
  }

  await submissionRepo.overrideScore(submissionId, teacherId, teacherScore ?? null, teacherFeedback);

  await notifRepo.insertOne({
    recipientType: 'student', recipientId: sub.student_id, taskId: sub.task_id,
    type:    'score_overridden',
    title:   'Your teacher reviewed your grade',
    message: teacherFeedback || 'Your teacher added a note to your submission.',
  });

  await auditRepo.insert({
    actorType: 'teacher', actorId: teacherId,
    action: 'score_overridden', targetType: 'submission', targetId: submissionId,
    details: { teacherScore },
  });

  logger.info('Score overridden', { submissionId, teacherId, teacherScore });
}

// ---------------------------------------------------------------------------
// Student password reset
// ---------------------------------------------------------------------------
async function resetStudentPassword(studentId, teacherId) {
  const [rows] = await require('../database/connection').pool.query(
    `SELECT s.id, s.name FROM students s
     JOIN classrooms c ON c.id = s.classroom_id
     WHERE s.id = ? AND c.teacher_id = ?`,
    [studentId, teacherId]
  );
  if (!rows.length) throw ApiError.notFound('Student not found in your classrooms.');

  const tempPassword = generateTempPassword();
  const hash = await bcrypt.hash(tempPassword, 10);
  await studentRepo.updatePassword(studentId, hash);

  await auditRepo.insert({
    actorType: 'teacher', actorId: teacherId,
    action: 'student_password_reset', targetType: 'student', targetId: studentId,
  });

  logger.info('Student password reset by teacher', { studentId, teacherId });
  return { message: `Password reset for ${rows[0].name}.`, tempPassword };
}

// ---------------------------------------------------------------------------
// Report data builder (shared by PDF + CSV services)
// ---------------------------------------------------------------------------
async function buildClassroomReportData(classroomId, teacherId) {
  const classroom = await _requireOwnedClassroom(classroomId, teacherId);
  const { pool } = require('../database/connection');

  const [tasks]    = await pool.query('SELECT * FROM tasks WHERE classroom_id = ? ORDER BY task_date', [classroomId]);
  const [students] = await pool.query('SELECT * FROM students WHERE classroom_id = ? ORDER BY name', [classroomId]);
  const subs       = await submissionRepo.listForClassroom(classroomId);

  const studentRows = students.map((student) => {
    const submissions = {};
    subs.filter((s) => s.student_id === student.id).forEach((s) => (submissions[s.task_id] = s));
    return { student, submissions };
  });

  return { classroom, tasks, studentRows };
}

module.exports = {
  getMyClassrooms, createTask, updateTask, toggleTaskActive, getClassroomTasks,
  getTaskSubmissions, getSubmissionHistory, overrideScore,
  resetStudentPassword, buildClassroomReportData,
};
