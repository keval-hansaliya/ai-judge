import { prisma } from '../config/db.js';
import { generateResponse } from './ai.service.js';
import { evaluateBattle } from './judge.service.js';
import { BENCHMARK_HYPERPARAMETERS } from '../config/hyperparameters.js';
import { FREE_MODELS } from '../config/freeModels.js';
import { activeModelsWhere } from './modelCatalog.js';

// Standardized benchmark prompts covering major core domains
export const BENCHMARK_PROMPTS = [
  {
    id: "gen_1",
    category: "General",
    title: "Explanation & Analogy",
    prompt: "Explain how quantum computing works to a 10-year-old in 3 simple bullet points."
  },
  {
    id: "code_1",
    category: "Coding",
    title: "Algorithm Implementation",
    prompt: "Write a clean Python function that performs binary search on a sorted list. Include docstring and handle empty list edge cases."
  },
  {
    id: "math_1",
    category: "Math",
    title: "Multi-Step Word Problem",
    prompt: "A store has a 20% discount on a $150 jacket. Sales tax of 8% is applied to the discounted price. What is the final price? Show step-by-step calculations."
  },
  {
    id: "reason_1",
    category: "Reasoning",
    title: "Logical Deduction",
    prompt: "Alice, Bob, and Charlie are sitting in a row. Alice is not next to Bob. Charlie is to the right of Alice. Who is sitting in the middle? Explain your logical deduction step by step."
  }
];

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CACHE_FILE = path.join(__dirname, '../../data/latest_benchmark.json');

// In-memory cache for the latest benchmark run, initialized from disk if present
let latestBenchmarkReport = null;
try {
  if (fs.existsSync(CACHE_FILE)) {
    const raw = fs.readFileSync(CACHE_FILE, 'utf-8');
    latestBenchmarkReport = JSON.parse(raw);
    console.log("Loaded cached benchmark report from disk.");
  }
} catch (e) {
  console.warn("Could not load cached benchmark report:", e.message);
}

/**
 * Runs the standardized benchmark suite across all configured models
 * under strictly identical, deterministic hyperparameters (temp=0.0).
 */
export async function runStandardBenchmark() {
  const models = await prisma.model.findMany({ where: activeModelsWhere() });
  const modelsToTest = models.length > 0 ? models : FREE_MODELS.map((m, idx) => ({ ...m, id: idx + 1 }));

  const benchmarkId = `bm_${Date.now()}`;
  const timestamp = new Date().toISOString();

  // Model statistics aggregator
  const modelStats = {};
  for (const m of modelsToTest) {
    modelStats[m.id] = {
      modelId: m.id,
      name: m.name,
      provider: m.provider,
      openRouterModelId: m.modelId,
      scores: {
        accuracy: 0,
        formatting: 0,
        logic: 0,
        conciseness: 0,
        overallScore: 0
      },
      totalTests: 0,
      generatedCount: 0,
      totalLatencyMs: 0,
      totalChars: 0,
      truncationCount: 0,
      evaluations: [] // detail per prompt
    };
  }

  const promptResults = [];

  // Iterate over each standardized prompt
  for (const benchPrompt of BENCHMARK_PROMPTS) {
    const responses = {};

    // 1. Run all models concurrently on this prompt using identical, deterministic BENCHMARK_HYPERPARAMETERS
    await Promise.all(modelsToTest.map(async (m) => {
      try {
        const result = await generateResponse(
          m.provider,
          m.modelId,
          benchPrompt.prompt,
          {
            ...BENCHMARK_HYPERPARAMETERS,
            includeMetadata: true
          }
        );

        const text = typeof result === 'object' ? result.text : result;
        const latencyMs = typeof result === 'object' ? result.latencyMs : 0;
        const isTruncated = typeof result === 'object' ? result.isTruncated : false;

        responses[m.id] = {
          modelId: m.id,
          name: m.name,
          text,
          latencyMs,
          isTruncated
        };

        modelStats[m.id].totalLatencyMs += latencyMs;
        modelStats[m.id].generatedCount += 1;
        modelStats[m.id].totalChars += text.length;
        if (isTruncated) modelStats[m.id].truncationCount++;
      } catch (err) {
        console.error(`Benchmark failed for ${m.name} on ${benchPrompt.id}:`, err.message);
        responses[m.id] = {
          modelId: m.id,
          name: m.name,
          text: '',
          latencyMs: 0,
          isTruncated: false,
          error: err.message
        };
      }
    }));

    // 2. Score each model with the AI Judge against its neighbour.
    //    Failed generations and unavailable judges are recorded but never scored:
    //    a made-up score would be worse than no score.
    const testedModelIds = Object.keys(responses);
    await Promise.all(testedModelIds.map(async (currentId, i) => {
      const curr = responses[currentId];
      const comp = responses[testedModelIds[(i + 1) % testedModelIds.length]];

      const evaluation = {
        promptId: benchPrompt.id,
        category: benchPrompt.category,
        title: benchPrompt.title,
        response: curr.text,
        latencyMs: curr.latencyMs,
        isTruncated: curr.isTruncated,
        score: null,
        judgeReasoning: null,
        status: 'scored'
      };

      if (curr.error) {
        evaluation.status = 'generation_failed';
        evaluation.judgeReasoning = curr.error;
      } else if (comp.error || comp === curr) {
        evaluation.status = 'no_opponent';
        evaluation.judgeReasoning = 'Opponent response unavailable; not scored.';
      } else {
        try {
          const judgeEval = await evaluateBattle(benchPrompt.prompt, curr.text, comp.text);
          const s = judgeEval.modelA;
          modelStats[currentId].scores.accuracy += s.accuracy;
          modelStats[currentId].scores.formatting += s.formatting;
          modelStats[currentId].scores.logic += s.logic;
          modelStats[currentId].scores.conciseness += s.conciseness;
          modelStats[currentId].scores.overallScore += s.overallScore;
          modelStats[currentId].totalTests += 1;
          evaluation.score = s;
          evaluation.judgeReasoning = judgeEval.reasoning;
        } catch (judgeErr) {
          evaluation.status = 'judge_unavailable';
          evaluation.judgeReasoning = judgeErr.message;
        }
      }

      modelStats[currentId].evaluations.push(evaluation);
    }));

    promptResults.push({
      promptId: benchPrompt.id,
      category: benchPrompt.category,
      title: benchPrompt.title,
      prompt: benchPrompt.prompt,
      modelOutputs: responses
    });
  }

  // 3. Compute normalized averages and rankings
  const rankings = Object.values(modelStats).map((stat) => {
    const tests = Math.max(stat.totalTests, 1);
    const scored = stat.totalTests > 0;
    const avgAccuracy = Math.round((stat.scores.accuracy / tests) * 10) / 10;
    const avgFormatting = Math.round((stat.scores.formatting / tests) * 10) / 10;
    const avgLogic = Math.round((stat.scores.logic / tests) * 10) / 10;
    const avgConciseness = Math.round((stat.scores.conciseness / tests) * 10) / 10;
    const avgOverallScore = Math.round((stat.scores.overallScore / tests) * 100) / 100;

    return {
      modelId: stat.modelId,
      name: stat.name,
      provider: stat.provider,
      openRouterModelId: stat.openRouterModelId,
      overallScore: scored ? avgOverallScore : null,
      scoredPrompts: stat.totalTests,
      accuracy: avgAccuracy,
      formatting: avgFormatting,
      logic: avgLogic,
      conciseness: avgConciseness,
      avgLatencyMs: Math.round(stat.totalLatencyMs / Math.max(stat.generatedCount, 1)),
      truncationCount: stat.truncationCount,
      totalPromptsTested: stat.totalTests,
      evaluations: stat.evaluations
    };
  });

  // Sort by overall score descending; unscored models go last.
  rankings.sort((a, b) => (b.overallScore ?? -1) - (a.overallScore ?? -1));

  // Assign rank numbers
  rankings.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const report = {
    benchmarkId,
    timestamp,
    hyperparameters: BENCHMARK_HYPERPARAMETERS,
    totalPrompts: BENCHMARK_PROMPTS.length,
    modelsTestedCount: rankings.length,
    rankings,
    promptResults
  };

  latestBenchmarkReport = report;

  // Persist report to disk so subsequent requests or server restarts load instantly
  try {
    const dir = path.dirname(CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(report, null, 2), 'utf-8');
    console.log("Persisted benchmark report to disk cache:", CACHE_FILE);
  } catch (persistErr) {
    console.warn("Could not persist benchmark report to disk:", persistErr.message);
  }

  return report;
}

/**
 * Retrieves the latest benchmark report (or generates one if none exists).
 */
export function getLatestBenchmarkReport() {
  return latestBenchmarkReport;
}
