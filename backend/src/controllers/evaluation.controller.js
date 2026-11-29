import { prisma } from '../config/db.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { evaluateBattle } from '../services/judge.service.js';
import { runStandardBenchmark, getLatestBenchmarkReport } from '../services/benchmark.service.js';
import { isSimulatedMode } from '../config/aiMode.js';

/**
 * Judges one of the current user's battles. Only a battleId is accepted: taking raw
 * prompt/response text would turn this endpoint into a free LLM proxy.
 */
export const judgeEvaluation = asyncHandler(async (req, res) => {
  const battleId = Number.parseInt(req.body?.battleId, 10);
  if (Number.isNaN(battleId) || battleId <= 0) {
    throw new ApiError(400, 'A valid battleId is required for AI Judge evaluation');
  }

  const battle = await prisma.battle.findFirst({ where: { id: battleId, userId: req.user.id } });
  if (!battle) throw new ApiError(404, 'Battle not found');

  // The judge's verdict must never be able to influence the human vote, so in live mode it is
  // only available after the vote. (In mock/Ollama mode a vote is only a preview and never sets
  // `winner`, so this rule would make the judge unusable there.)
  if (!isSimulatedMode() && battle.winner === null) {
    throw new ApiError(409, 'Vote first: the AI judge is available after your vote so it cannot influence it');
  }

  if (!battle.prompt || !battle.responseA || !battle.responseB) {
    throw new ApiError(409, 'This battle has no complete responses to evaluate');
  }

  // Judge the latest turn, which is what responseA/responseB hold.
  const turns = Array.isArray(battle.turns) ? battle.turns : [];
  const prompt = turns.length ? turns[turns.length - 1].prompt : battle.prompt;

  const evaluation = await evaluateBattle(prompt, battle.responseA, battle.responseB);
  res.status(200).json(new ApiResponse(200, evaluation, 'AI Judge evaluation completed'));
});

let benchmarkRunning = false;

export const runBenchmark = asyncHandler(async (req, res) => {
  // One run spends (models × prompts) generations plus as many judge calls.
  // Never run two at once.
  if (benchmarkRunning) throw new ApiError(409, 'A benchmark run is already in progress');
  benchmarkRunning = true;
  try {
    const report = await runStandardBenchmark();
    res.status(200).json(new ApiResponse(200, report, 'Standardized benchmark suite executed'));
  } finally {
    benchmarkRunning = false;
  }
});

export const getBenchmark = asyncHandler(async (req, res) => {
  const report = getLatestBenchmarkReport();
  res.status(200).json(
    new ApiResponse(200, report, report ? 'Latest benchmark report retrieved successfully' : 'No benchmark report available yet')
  );
});
