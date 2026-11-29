import { Router } from 'express';
import { judgeEvaluation, runBenchmark, getBenchmark } from '../controllers/evaluation.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { llmToolLimiter, benchmarkLimiter } from '../middlewares/rateLimiters.js';

const router = Router();

router.post('/judge', verifyJWT, llmToolLimiter, judgeEvaluation);
// Running the benchmark spends dozens of model calls: login required + strict limit.
router.post('/benchmark', verifyJWT, benchmarkLimiter, runBenchmark);
router.get('/benchmark', getBenchmark);

export default router;
