/**
 * server/src/routes/teacher.routes.js
 */
const { Router } = require('express');
const controller  = require('../controllers/teacher.controller');
const teacherValidator = require('../validators/teacher.validator');
const { authenticate, authorizeRoles } = require('../middleware/auth.middleware');
const { upload, validateFileSignature } = require('../middleware/upload.middleware');
const validate = require('../middleware/validate.middleware');

const router = Router();
router.use(authenticate, authorizeRoles('teacher'));

// Classrooms
router.get('/classrooms',                             controller.getMyClassrooms);
router.get('/classrooms/:classroomId/tasks',          controller.getClassroomTasks);
router.post('/classrooms/:classroomId/tasks',         validate(teacherValidator.createTask),   controller.createTask);
router.get('/classrooms/:classroomId/report',         controller.downloadClassroomReport);
router.get('/classrooms/:classroomId/export-csv',     controller.downloadClassroomCsv);

// Tasks
router.patch('/tasks/:taskId',                        validate(teacherValidator.updateTask),    controller.updateTask);
router.patch('/tasks/:taskId/toggle-active',          controller.toggleTaskActive);
router.get('/tasks/:taskId/submissions',              controller.getTaskSubmissions);

// Submissions
router.get('/submissions/:submissionId/history',      controller.getSubmissionHistory);
router.post('/submissions/:submissionId/reanalyze',   controller.reanalyzeSubmission);
router.patch('/submissions/:submissionId/override-score', validate(teacherValidator.overrideScore), controller.overrideScore);

// Students
router.post('/students/:studentId/reset-password',    controller.resetStudentPassword);

module.exports = router;
