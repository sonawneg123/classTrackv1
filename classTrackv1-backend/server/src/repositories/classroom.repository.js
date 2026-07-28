/**
 * server/src/repositories/classroom.repository.js
 */
const BaseRepository = require('./base.repository');

class ClassroomRepository extends BaseRepository {
  constructor() { super('classrooms'); }

  async findByCode(classCode) {
    return this.findOneBy('class_code', classCode.trim().toUpperCase());
  }

  async existsByCode(classCode) {
    return (await this.countBy('class_code', classCode.trim().toUpperCase())) > 0;
  }

  async listByTeacher(teacherId) {
    const [rows] = await this.pool.query(
      `SELECT c.id, c.name, c.subject, c.section, c.class_code, c.created_at,
              COUNT(DISTINCT s.id) AS student_count,
              COUNT(DISTINCT t.id) AS task_count
       FROM classrooms c
       LEFT JOIN students s ON s.classroom_id = c.id
       LEFT JOIN tasks t    ON t.classroom_id = c.id
       WHERE c.teacher_id = ?
       GROUP BY c.id
       ORDER BY c.created_at DESC`,
      [teacherId]
    );
    return rows;
  }

  async listWithTeacher({ limit, offset }) {
    const [rows] = await this.pool.query(
      `SELECT c.id, c.name, c.subject, c.section, c.class_code, c.is_active, c.created_at,
              t.id AS teacher_id, t.name AS teacher_name,
              COUNT(DISTINCT s.id) AS student_count
       FROM classrooms c
       JOIN teachers t ON t.id = c.teacher_id
       LEFT JOIN students s ON s.classroom_id = c.id
       GROUP BY c.id
       ORDER BY c.created_at DESC
       LIMIT ? OFFSET ?`,
      [limit, offset]
    );
    const total = await this.count();
    return { rows, total };
  }

  async belongsToTeacher(classroomId, teacherId) {
    const [rows] = await this.pool.query(
      'SELECT * FROM classrooms WHERE id = ? AND teacher_id = ?',
      [classroomId, teacherId]
    );
    return rows[0] || null;
  }
}

module.exports = new ClassroomRepository();
