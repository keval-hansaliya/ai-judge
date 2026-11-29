import { z } from 'zod';
import { prisma } from '../config/db.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { generateResponse, streamResponse, msUntilModelAvailable } from '../services/ai.service.js';
import { calculateElo } from '../services/elo.service.js';
import { runWithFallback, pickBattlePair } from '../services/fallback.service.js';
import { ProviderError, publicMessage } from '../services/providers/providerError.js';
import { ARENA_HYPERPARAMETERS, CATEGORY_PRESETS } from '../config/hyperparameters.js';
import { getAiMode, isSimulatedMode } from '../config/aiMode.js';
import { containsSimulatedText } from '../services/battleIntegrity.js';
import { activeModelsWhere, lmarenaNameFor } from '../services/modelCatalog.js';

// ─── Validation ──────────────────────────────────────────────────────────────

const CATEGORIES = Object.keys(CATEGORY_PRESETS);
const MAX_PROMPT_CHARS = 2000;

const promptSchema = z.string().trim().min(1, 'Prompt is required').max(MAX_PROMPT_CHARS, `Prompt exceeds maximum allowed length of ${MAX_PROMPT_CHARS} characters`);

const createBattleSchema = z.object({
  prompt: promptSchema,
  category: z.enum(CATEGORIES).default('General'),
});

const streamBattleSchema = createBattleSchema.extend({
  modelAId: z.union([z.string(), z.number()]).optional(),
  modelBId: z.union([z.string(), z.number()]).optional(),
  options: z.object({
    temperature: z.number().min(0).max(2).optional(),
    top_p: z.number().min(0).max(1).optional(),
    max_tokens: z.number().int().min(16).max(2048).optional(),
  }).default({}),
});

const turnSchema = z.object({ prompt: promptSchema });

function parseBody(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new ApiError(400, result.error.issues.map((i) => i.message).join('; '));
  }
  return result.data;
}

function parseBattleId(raw) {
  const id = Number.parseInt(raw, 10);
  if (Number.isNaN(id) || id <= 0) throw new ApiError(400, 'Invalid battle ID');
  return id;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const modelWait = (m) => msUntilModelAvailable(m.provider, m.modelId);

/** What the client is told about a model once the vote has revealed it. */
const identity = (m) => ({ name: m.name, modelId: m.modelId, provider: m.provider, lmarena: lmarenaNameFor(m.modelId) });

function logSwitch(slot) {
  return (from, to, err) =>
    console.warn(`[fallback] ${slot}: ${from.name} failed (${err.kind}: ${err.message}). Switching to ${to.name}.`);
}

/** Loads a battle that belongs to the current user. 404 (not 403) so ids can't be probed. */
async function loadOwnedBattle(battleId, userId, include) {
  const battle = await prisma.battle.findFirst({ where: { id: battleId, userId }, include });
  if (!battle) throw new ApiError(404, 'Battle not found');
  return battle;
}

function buildHistory(battle, nextPrompt) {
  const turns = Array.isArray(battle.turns)
    ? battle.turns
    : [{ turn: 1, prompt: battle.prompt, responseA: battle.responseA, responseB: battle.responseB }];
  const messagesA = [];
  const messagesB = [];
  for (const t of turns) {
    messagesA.push({ role: 'user', content: t.prompt }, { role: 'assistant', content: t.responseA });
    messagesB.push({ role: 'user', content: t.prompt }, { role: 'assistant', content: t.responseB });
  }
  messagesA.push({ role: 'user', content: nextPrompt });
  messagesB.push({ role: 'user', content: nextPrompt });
  return { turns, messagesA, messagesB };
}

/**
 * Opens an SSE response and returns { send, signal, abort }.
 * - send() is a no-op once the response has ended, so a slot that is still streaming can
 *   never write after end (which would emit an unhandled 'error' on res).
 * - signal is aborted when the client disconnects or abort() is called. That cancels the
 *   in-flight provider requests so they stop spending quota on a battle that won't be saved.
 */
function openSSE(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const controller = new AbortController();
  res.on?.('close', () => {
    if (!res.writableEnded) controller.abort(); // client went away before we finished
  });
  res.on?.('error', (err) => console.warn('[sse] response error:', err.message));

  const send = (event, data) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  return { send, signal: controller.signal, abort: () => controller.abort() };
}

function sseErrorPayload(err) {
  return {
    message: publicMessage(err),
    kind: err instanceof ProviderError ? err.kind : 'internal',
    retryAfterSeconds: err?.retryAfterMs ? Math.ceil(err.retryAfterMs / 1000) : null,
  };
}

/**
 * Runs both blind-battle slots in parallel with fallback, guaranteeing A and B stay distinct.
 * `call(model, slot)` performs the actual generation for one slot.
 */
async function runBlindPair(models, call, { streaming, signal, onSlotDone }) {
  const [primaryA, primaryB] = pickBattlePair(models, modelWait);
  const active = { A: primaryA, B: primaryB };
  const streamed = { A: 0, B: 0 };

  const slot = (name, other) =>
    runWithFallback(
      active[name],
      models,
      (model) => {
        active[name] = model;
        return call(model, name, () => { streamed[name]++; });
      },
      {
        getExcludedIds: () => [active[other].id],
        msUntilAvailable: modelWait,
        // Once text has reached the user we can't silently swap the model.
        canRetry: () => !signal?.aborted && (!streaming || streamed[name] === 0),
        onSwitch: logSwitch(`Model ${name}`),
      }
    );

  // onSlotDone fires when a slot has its FINAL answer (after any fallback switch), so the client
  // can show "A finished" while B is still thinking. It never carries the model's identity.
  const settle = (name, other) => slot(name, other).then((r) => { onSlotDone?.(name); return r; });
  const [a, b] = await Promise.all([settle('A', 'B'), settle('B', 'A')]);
  return { modelA: a.model, resultA: a.result, modelB: b.model, resultB: b.result };
}

// ─── Controllers ─────────────────────────────────────────────────────────────

export const createBattle = asyncHandler(async (req, res) => {
  const { prompt, category } = parseBody(createBattleSchema, req.body);
  // Only the current lineup is picked; retired models keep their history but get no new battles.
  const models = await prisma.model.findMany({ where: activeModelsWhere() });
  const options = CATEGORY_PRESETS[category] || ARENA_HYPERPARAMETERS;

  const { modelA, resultA, modelB, resultB } = await runBlindPair(
    models,
    (model) => generateResponse(model.provider, model.modelId, prompt, options),
    { streaming: false }
  );

  const turns = [{ turn: 1, prompt, responseA: resultA, responseB: resultB }];
  const battle = await prisma.battle.create({
    data: {
      userId: req.user.id,
      prompt,
      category,
      modelAId: modelA.id,
      modelBId: modelB.id,
      responseA: resultA,
      responseB: resultB,
      turns,
    },
  });

  res.status(201).json(
    new ApiResponse(201, { battleId: battle.id, prompt, responseA: resultA, responseB: resultB, turns, aiMode: getAiMode() }, 'Battle initiated. Responses generated anonymously.')
  );
});

export const streamBattle = asyncHandler(async (req, res) => {
  const { prompt, category, modelAId, modelBId, options } = parseBody(streamBattleSchema, req.body);
  // Only the current lineup is picked; retired models keep their history but get no new battles.
  const models = await prisma.model.findMany({ where: activeModelsWhere() });
  if (models.length < 2) throw new ApiError(500, 'Not enough models seeded in the database to run a battle');

  // Named playground mode: the user picked the models, so never swap them behind their back.
  let named = null;
  if (modelAId !== undefined || modelBId !== undefined) {
    const find = (id) => models.find((m) => m.modelId === String(id) || m.id === Number.parseInt(id, 10));
    const a = find(modelAId);
    const b = find(modelBId);
    if (!a || !b) throw new ApiError(400, 'Unknown model selected. Refresh the model list and try again.');
    named = { a, b };
  }

  const { send, signal, abort } = openSSE(res);
  const battleOptions = { ...(CATEGORY_PRESETS[category] || ARENA_HYPERPARAMETERS), ...options, signal };
  send('init', { prompt, category, aiMode: getAiMode() });
  const startedAt = Date.now();
  const slotDone = (slot) => send(slot === 'A' ? 'end_a' : 'end_b', { ms: Date.now() - startedAt });

  let fullA = '';
  let fullB = '';
  const onChunk = (slot, tick) => (text) => {
    tick?.();
    if (slot === 'A') fullA += text; else fullB += text;
    send(slot === 'A' ? 'chunk_a' : 'chunk_b', { text });
  };

  try {
    let modelA;
    let modelB;
    if (named) {
      ({ a: modelA, b: modelB } = named);
      await Promise.all([
        streamResponse(modelA.provider, modelA.modelId, prompt, onChunk('A'), battleOptions).then(() => slotDone('A')),
        streamResponse(modelB.provider, modelB.modelId, prompt, onChunk('B'), battleOptions).then(() => slotDone('B')),
      ]);
    } else {
      ({ modelA, modelB } = await runBlindPair(
        models,
        (model, slot, tick) => streamResponse(model.provider, model.modelId, prompt, onChunk(slot, tick), battleOptions),
        { streaming: true, signal, onSlotDone: slotDone }
      ));
    }

    const turns = [{ turn: 1, prompt, responseA: fullA, responseB: fullB }];
    const battle = await prisma.battle.create({
      data: {
        userId: req.user.id,
        prompt,
        category,
        modelAId: modelA.id,
        modelBId: modelB.id,
        responseA: fullA,
        responseB: fullB,
        turns,
      },
    });

    send('done', { battleId: battle.id, turns });
  } catch (err) {
    // Send the error, then cancel the other slot so it stops streaming and spending quota.
    if (!signal.aborted) console.error('[streamBattle]', err.message);
    send('error', sseErrorPayload(err));
    abort();
  } finally {
    res.end();
  }
});

export const streamTurn = asyncHandler(async (req, res) => {
  const battleId = parseBattleId(req.params.id);
  const { prompt } = parseBody(turnSchema, req.body);
  const battle = await loadOwnedBattle(battleId, req.user.id, { modelA: true, modelB: true });

  if (battle.winner !== null) {
    throw new ApiError(409, 'Cannot add follow-up prompt to a battle that has already been voted on');
  }

  const { turns, messagesA, messagesB } = buildHistory(battle, prompt);
  const { send, signal, abort } = openSSE(res);
  const battleOptions = { ...(CATEGORY_PRESETS[battle.category] || ARENA_HYPERPARAMETERS), signal };
  send('init', { prompt, turn: turns.length + 1 });
  const startedAt = Date.now();
  const slotDone = (slot) => send(slot === 'A' ? 'end_a' : 'end_b', { ms: Date.now() - startedAt });

  let newA = '';
  let newB = '';
  try {
    // Follow-ups must come from the same two models, so there is no fallback here.
    await Promise.all([
      streamResponse(battle.modelA.provider, battle.modelA.modelId, messagesA, (t) => { newA += t; send('chunk_a', { text: t }); }, battleOptions).then(() => slotDone('A')),
      streamResponse(battle.modelB.provider, battle.modelB.modelId, messagesB, (t) => { newB += t; send('chunk_b', { text: t }); }, battleOptions).then(() => slotDone('B')),
    ]);

    const updatedTurns = [...turns, { turn: turns.length + 1, prompt, responseA: newA, responseB: newB }];
    await prisma.battle.update({
      where: { id: battleId },
      data: { turns: updatedTurns, responseA: newA, responseB: newB },
    });
    send('done', { battleId, turns: updatedTurns });
  } catch (err) {
    if (!signal.aborted) console.error('[streamTurn]', err.message);
    send('error', sseErrorPayload(err));
    abort();
  } finally {
    res.end();
  }
});

export const appendTurn = asyncHandler(async (req, res) => {
  const battleId = parseBattleId(req.params.id);
  const { prompt } = parseBody(turnSchema, req.body);
  const battle = await loadOwnedBattle(battleId, req.user.id, { modelA: true, modelB: true });

  if (battle.winner !== null) {
    throw new ApiError(409, 'Cannot add follow-up prompt to a battle that has already been voted on');
  }

  const { turns, messagesA, messagesB } = buildHistory(battle, prompt);
  const battleOptions = CATEGORY_PRESETS[battle.category] || ARENA_HYPERPARAMETERS;

  const [newA, newB] = await Promise.all([
    generateResponse(battle.modelA.provider, battle.modelA.modelId, messagesA, battleOptions),
    generateResponse(battle.modelB.provider, battle.modelB.modelId, messagesB, battleOptions),
  ]);

  const updatedTurns = [...turns, { turn: turns.length + 1, prompt, responseA: newA, responseB: newB }];
  const updated = await prisma.battle.update({
    where: { id: battleId },
    data: { turns: updatedTurns, responseA: newA, responseB: newB },
  });

  res.status(200).json(new ApiResponse(200, { battleId: updated.id, turns: updatedTurns }, 'Follow-up turn generated successfully.'));
});

export const voteBattle = asyncHandler(async (req, res) => {
  const battleId = parseBattleId(req.params.id);
  const { winner } = req.body ?? {}; // Expected: "A", "B", "TIE"

  if (!["A", "B", "TIE"].includes(winner)) {
    throw new ApiError(400, "Winner must be either 'A', 'B', or 'TIE'");
  }

  // Mock / Ollama mode: responses did not come from the real arena models, so a vote must
  // never move the real leaderboard. Return a preview of the Elo change without writing anything.
  if (isSimulatedMode()) {
    const battle = await loadOwnedBattle(battleId, req.user.id, { modelA: true, modelB: true });
    if (battle.winner !== null) throw new ApiError(409, "This battle has already been voted on");
    const { newRatingA, newRatingB } = calculateElo(battle.modelA.elo, battle.modelB.elo, winner);
    return res.status(200).json(
      new ApiResponse(200, {
        battleId,
        winner,
        dryRun: true,
        modelA: { ...identity(battle.modelA), oldElo: battle.modelA.elo, newElo: newRatingA },
        modelB: { ...identity(battle.modelB), oldElo: battle.modelB.elo, newElo: newRatingB },
      }, `AI_MODE=${getAiMode()}: vote preview only, leaderboard not changed`)
    );
  }

  // Execute database updates inside an atomic transaction with row locking
  const result = await prisma.$transaction(async (tx) => {
    // 1. Lock the battle row to prevent duplicate votes from race conditions
    const battles = await tx.$queryRaw`
      SELECT * FROM "Battle" WHERE id = ${battleId} FOR UPDATE
    `;
    const battle = battles[0];

    // Same 404 for "missing" and "not yours" so battle ids can't be probed.
    if (!battle || battle.userId !== req.user.id) {
      throw new ApiError(404, "Battle not found");
    }

    if (battle.winner !== null) {
      throw new ApiError(409, "This battle has already been voted on");
    }

    if (containsSimulatedText(battle)) {
      throw new ApiError(409, "This battle contains simulated responses and cannot be counted on the leaderboard");
    }

    // 2. Lock both model rows in the database to prevent concurrent rating calculation issues
    const models = await tx.$queryRaw`
      SELECT * FROM "Model" WHERE id IN (${battle.modelAId}, ${battle.modelBId}) FOR UPDATE
    `;

    const modelA = models.find(m => m.id === battle.modelAId);
    const modelB = models.find(m => m.id === battle.modelBId);

    if (!modelA || !modelB) {
      throw new ApiError(500, "Associated models for this battle could not be found");
    }

    // 3. Compute the new Elo ratings
    const { newRatingA, newRatingB } = calculateElo(modelA.elo, modelB.elo, winner);

    // 4. Determine wins, losses, and ties modifications
    let winsA = modelA.wins, lossesA = modelA.losses, tiesA = modelA.ties;
    let winsB = modelB.wins, lossesB = modelB.losses, tiesB = modelB.ties;

    if (winner === 'A') {
      winsA++;
      lossesB++;
    } else if (winner === 'B') {
      lossesA++;
      winsB++;
    } else if (winner === 'TIE') {
      tiesA++;
      tiesB++;
    }

    // 5. Update Model A stats & Elo
    await tx.model.update({
      where: { id: modelA.id },
      data: {
        elo: newRatingA,
        wins: winsA,
        losses: lossesA,
        ties: tiesA,
        totalBattles: modelA.totalBattles + 1
      }
    });

    // 6. Update Model B stats & Elo
    await tx.model.update({
      where: { id: modelB.id },
      data: {
        elo: newRatingB,
        wins: winsB,
        losses: lossesB,
        ties: tiesB,
        totalBattles: modelB.totalBattles + 1
      }
    });

    // 7. Update Battle status with the winner and timestamp
    const updatedBattle = await tx.battle.update({
      where: { id: battle.id },
      data: {
        winner,
        votedAt: new Date()
      }
    });

    // 8. Return response containing true model identities now that voting is complete
    return {
      battleId: updatedBattle.id,
      winner: updatedBattle.winner,
      modelA: { ...identity(modelA), oldElo: modelA.elo, newElo: newRatingA },
      modelB: { ...identity(modelB), oldElo: modelB.elo, newElo: newRatingB },
    };
  });

  res.status(200).json(
    new ApiResponse(200, result, "Vote recorded and Elo ratings updated successfully")
  );
});

/**
 * Retrieves paginated list of battles for the authenticated user with optional filters.
 */
export const getBattles = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 10));
  const skip = (page - 1) * limit;
  const { category, winner, search } = req.query;

  const where = {
    userId: req.user.id
  };

  if (category && category !== 'All') {
    where.category = category;
  }

  if (winner) {
    if (winner === 'unvoted') {
      where.winner = null;
    } else {
      where.winner = winner.toUpperCase();
    }
  }

  if (search && search.trim()) {
    where.prompt = {
      contains: search.trim(),
      mode: 'insensitive'
    };
  }

  const [total, battles] = await Promise.all([
    prisma.battle.count({ where }),
    prisma.battle.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        modelA: {
          select: { id: true, name: true, provider: true, modelId: true, elo: true }
        },
        modelB: {
          select: { id: true, name: true, provider: true, modelId: true, elo: true }
        }
      }
    })
  ]);

  const sanitizedBattles = battles.map(b => {
    const isVoted = b.winner !== null;
    return {
      id: b.id,
      prompt: b.prompt,
      category: b.category,
      createdAt: b.createdAt,
      winner: b.winner,
      votedAt: b.votedAt,
      turnsCount: Array.isArray(b.turns) ? b.turns.length : 1,
      modelA: isVoted ? b.modelA : { name: "Model A", provider: "Blind" },
      modelB: isVoted ? b.modelB : { name: "Model B", provider: "Blind" },
      isVoted
    };
  });

  res.status(200).json(
    new ApiResponse(200, {
      battles: sanitizedBattles,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    }, "Battles retrieved successfully")
  );
});

/**
 * Retrieves full conversation turns and details of a specific battle.
 */
export const getBattleById = asyncHandler(async (req, res) => {
  const battleId = parseBattleId(req.params.id);

  const battle = await prisma.battle.findFirst({
    where: {
      id: battleId,
      userId: req.user.id
    },
    include: {
      modelA: true,
      modelB: true
    }
  });

  if (!battle) {
    throw new ApiError(404, "Battle not found");
  }

  const isVoted = battle.winner !== null;

  const result = {
    id: battle.id,
    prompt: battle.prompt,
    category: battle.category,
    responseA: battle.responseA,
    responseB: battle.responseB,
    turns: Array.isArray(battle.turns) ? battle.turns : [
      { turn: 1, prompt: battle.prompt, responseA: battle.responseA, responseB: battle.responseB }
    ],
    winner: battle.winner,
    votedAt: battle.votedAt,
    createdAt: battle.createdAt,
    // Never expose the real model id before the vote: it would break blind evaluation.
    modelA: isVoted ? battle.modelA : { name: "Model A", provider: "Blind" },
    modelB: isVoted ? battle.modelB : { name: "Model B", provider: "Blind" },
    isVoted
  };

  res.status(200).json(
    new ApiResponse(200, result, "Battle details retrieved successfully")
  );
});

/**
 * Deletes a battle record for the authenticated user.
 */
export const deleteBattle = asyncHandler(async (req, res) => {
  const battleId = parseBattleId(req.params.id);
  const battle = await loadOwnedBattle(battleId, req.user.id);

  // A counted vote already moved Elo. Deleting the battle would leave ratings that no
  // longer match the battle history, so voted battles are kept.
  if (battle.winner !== null) {
    throw new ApiError(409, "Voted battles can't be deleted because they are part of the leaderboard history");
  }

  await prisma.battle.delete({
    where: { id: battleId }
  });

  res.status(200).json(
    new ApiResponse(200, { id: battleId }, "Battle deleted successfully")
  );
});

/**
 * Retrieves aggregate personal evaluation statistics for the authenticated user.
 */
export const getBattleStats = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const allBattles = await prisma.battle.findMany({
    where: { userId },
    select: {
      id: true,
      category: true,
      winner: true,
      createdAt: true
    }
  });

  const total = allBattles.length;
  let voted = 0;
  let unvoted = 0;
  let winsA = 0;
  let winsB = 0;
  let ties = 0;
  const categories = {};

  for (const b of allBattles) {
    categories[b.category] = (categories[b.category] || 0) + 1;
    if (b.winner) {
      voted++;
      if (b.winner === 'A') winsA++;
      else if (b.winner === 'B') winsB++;
      else if (b.winner === 'TIE') ties++;
    } else {
      unvoted++;
    }
  }

  let favoriteCategory = 'General';
  let maxCatCount = 0;
  for (const [cat, cnt] of Object.entries(categories)) {
    if (cnt > maxCatCount) {
      maxCatCount = cnt;
      favoriteCategory = cat;
    }
  }

  res.status(200).json(
    new ApiResponse(200, {
      totalBattles: total,
      votedBattles: voted,
      unvotedBattles: unvoted,
      votesDistribution: {
        modelA: winsA,
        modelB: winsB,
        tie: ties
      },
      favoriteCategory,
      categoriesBreakdown: categories
    }, "User battle statistics retrieved successfully")
  );
});
