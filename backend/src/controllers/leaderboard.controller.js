import { prisma } from '../config/db.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { calculateElo } from '../services/elo.service.js';
import { recommendModelForUseCase } from '../services/recommender.service.js';
import { rateModels } from '../services/bradleyTerry.service.js';
import { containsSimulatedText, isSeededDemoBattle } from '../services/battleIntegrity.js';
import { CATEGORY_PRESETS } from '../config/hyperparameters.js';
import { isActiveModel, lmarenaNameFor } from '../services/modelCatalog.js';

const CATEGORIES = Object.keys(CATEGORY_PRESETS);
const RATING_OPTIONS = { priorSd: 1, bootstrap: 200, seed: 42, ci: 0.95 };

/**
 * Leaderboard computed from the battle history (not from the running Elo stored on Model).
 *
 * - Ranked by Bradley-Terry with 95% bootstrap intervals (see bradleyTerry.service.js).
 * - Battles with simulated text never count.
 * - Demo battles written by prisma/seedRichData.js are hidden unless ?includeDemo=true.
 * - The Elo column is replayed from the SAME filtered battles, in vote order, for comparison.
 * - Every model in the current lineup is returned, including models with no counted votes
 *   (rating: null). Retired models are not listed, but votes against them still inform the
 *   ratings of the active models they played.
 * - `lmarena` is the model's name on the public LMArena leaderboard (or null), so the client
 *   can show the real-world rating next to this arena's.
 */
export const getLeaderboard = asyncHandler(async (req, res) => {
  const { category: rawCategory, includeDemo: rawIncludeDemo } = req.query;
  if (Array.isArray(rawCategory) || Array.isArray(rawIncludeDemo)) {
    throw new ApiError(400, 'Each query parameter may only be given once');
  }
  const category = rawCategory && rawCategory !== 'All' ? rawCategory : null;
  if (category && !CATEGORIES.includes(category)) {
    throw new ApiError(400, `Unknown category. Use one of: All, ${CATEGORIES.join(', ')}`);
  }
  const includeDemo = rawIncludeDemo === 'true';

  const [models, voted] = await Promise.all([
    prisma.model.findMany({
      select: { id: true, name: true, provider: true, modelId: true },
      orderBy: { id: 'asc' },
    }),
    prisma.battle.findMany({
      where: { winner: { not: null }, ...(category ? { category } : {}) },
      select: {
        id: true, modelAId: true, modelBId: true, winner: true, votedAt: true, createdAt: true,
        responseA: true, responseB: true, turns: true,
      },
      orderBy: [{ votedAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  let hiddenDemo = 0;
  let hiddenSimulated = 0;
  let demoIncluded = 0;
  const counted = [];
  for (const b of voted) {
    if (containsSimulatedText(b)) { hiddenSimulated++; continue; }
    if (isSeededDemoBattle(b)) {
      if (!includeDemo) { hiddenDemo++; continue; }
      demoIncluded++;
    }
    counted.push(b);
  }

  const stats = new Map(models.map((m) => [m.id, { elo: 1000, wins: 0, losses: 0, ties: 0, totalBattles: 0 }]));
  for (const b of counted) {
    const a = stats.get(b.modelAId);
    const c = stats.get(b.modelBId);
    if (!a || !c) continue;
    const { newRatingA, newRatingB } = calculateElo(a.elo, c.elo, b.winner);
    a.elo = newRatingA;
    c.elo = newRatingB;
    a.totalBattles++;
    c.totalBattles++;
    if (b.winner === 'A') { a.wins++; c.losses++; }
    else if (b.winner === 'B') { c.wins++; a.losses++; }
    else { a.ties++; c.ties++; }
  }

  const ratings = rateModels(models.map((m) => m.id), counted, {
    ...RATING_OPTIONS,
    rankAmong: models.filter(isActiveModel).map((m) => m.id),
  });

  const active = models.filter(isActiveModel);
  const rows = active
    .map((m) => ({ ...m, ...stats.get(m.id), rating: ratings.get(m.id), lmarena: lmarenaNameFor(m.modelId) }))
    .sort((x, y) => (y.rating?.score ?? -Infinity) - (x.rating?.score ?? -Infinity) || x.name.localeCompare(y.name));

  res.status(200).json(
    new ApiResponse(200, {
      models: rows,
      meta: {
        category: category ?? 'All',
        method: 'bradley-terry',
        priorSd: RATING_OPTIONS.priorSd,
        bootstrapResamples: RATING_OPTIONS.bootstrap,
        ciLevel: RATING_OPTIONS.ci,
        countedVotes: counted.length,
        includeDemo,
        demoVotesIncluded: demoIncluded,
        hiddenDemoVotes: hiddenDemo,
        hiddenSimulatedVotes: hiddenSimulated,
        retiredModelsHidden: models.length - active.length,
      },
    }, `${category ?? 'Global'} leaderboard retrieved successfully`)
  );
});

export const recommendModel = asyncHandler(async (req, res) => {
  const { useCase, priority = 'balanced' } = req.body;

  if (!useCase || typeof useCase !== 'string' || useCase.trim().length < 3) {
    throw new ApiError(400, 'Please provide a valid use case description (at least 3 characters).');
  }

  const recommendation = await recommendModelForUseCase({
    useCase: useCase.trim(),
    priority: priority || 'balanced'
  });

  return res.status(200).json(
    new ApiResponse(200, recommendation, 'Model recommendation generated successfully')
  );
});

