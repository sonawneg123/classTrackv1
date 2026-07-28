/**
 * server/src/validators/teacher.validator.js
 */
const Joi = require('joi');

const createTask = {
  body: Joi.object({
    title:        Joi.string().min(2).max(200).required(),
    description:  Joi.string().max(2000).allow('', null).optional(),
    instructions: Joi.string().max(2000).allow('', null).optional(),
    maxScore:     Joi.number().integer().min(1).max(10000).default(100),
    dueDate:      Joi.string().isoDate().allow('', null).optional(),
    taskDate:     Joi.string().isoDate().allow('', null).optional(),
  }),
};

const updateTask = {
  body: Joi.object({
    title:       Joi.string().min(2).max(200).optional(),
    description: Joi.string().max(2000).allow('', null).optional(),
    maxScore:    Joi.number().integer().min(1).max(10000).optional(),
    dueDate:     Joi.string().isoDate().allow('', null).optional(),
  }),
  params: Joi.object({ taskId: Joi.number().integer().positive().required() }),
};

const overrideScore = {
  body: Joi.object({
    teacherScore:    Joi.number().min(0).max(10000).allow(null).optional(),
    teacherFeedback: Joi.string().max(1000).allow('', null).optional(),
  }),
  params: Joi.object({ submissionId: Joi.number().integer().positive().required() }),
};

module.exports = { createTask, updateTask, overrideScore };
