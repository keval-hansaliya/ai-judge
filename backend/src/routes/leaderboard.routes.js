import { Router } from 'express';
import { getLeaderboard, recommendModel } from '../controllers/leaderboard.controller.js';
import { llmToolLimiter } from '../middlewares/rateLimiters.js';

const router = Router();

router.get('/', getLeaderboard);
// Public (the matchmaker works logged-out) but each call may hit an LLM, so it is limited.
router.post('/recommend', llmToolLimiter, recommendModel);

export default router;
