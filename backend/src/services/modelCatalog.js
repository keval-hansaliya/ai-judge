import { FREE_MODELS } from '../config/freeModels.js';

/**
 * Which database models are "active" (in the current lineup).
 * Retired models keep their rows and battle history, but are never picked for new battles.
 */
export const ACTIVE_MODEL_IDS = FREE_MODELS.map((m) => m.modelId);

/** Prisma `where` clause selecting only active models. */
export const activeModelsWhere = () => ({ modelId: { in: ACTIVE_MODEL_IDS } });

export const isActiveModel = (model) => ACTIVE_MODEL_IDS.includes(model?.modelId);

/** Exact model name on the public LMArena leaderboard, or null when it is not listed. */
export const lmarenaNameFor = (modelId) => FREE_MODELS.find((m) => m.modelId === modelId)?.lmarena ?? null;
