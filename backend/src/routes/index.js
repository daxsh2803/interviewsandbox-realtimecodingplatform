const express = require('express');
const healthRoutes = require('./healthRoutes');
const { checkLiveness } = require('../controllers/healthController');
const authRoutes = require('./authRoutes');
const problemRoutes = require('./problemRoutes');
const interviewRoutes = require('./interviewRoutes');

const router = express.Router();

const executionRoutes = require('./executionRoutes');

router.get('/live', checkLiveness);
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/problems', problemRoutes);
router.use('/interviews', interviewRoutes);
router.use('/executions', executionRoutes);

module.exports = router;
