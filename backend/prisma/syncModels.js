/**
 * Adds models from the current lineup (src/config/freeModels.js) that are missing from the
 * database. Safe to run repeatedly:
 *   - never deletes a model (retired models keep their battle history; the app hides them)
 *   - never touches ratings or win/loss counts of existing models
 *   - only updates the display name / provider of existing models if they changed
 *
 *   npm run sync:models -- --dry-run    show what would change, write nothing
 *   npm run sync:models                 apply
 */
import { prisma, pool } from '../src/config/db.js';
import { FREE_MODELS } from '../src/config/freeModels.js';

const dryRun = process.argv.includes('--dry-run');

const existing = await prisma.model.findMany({ select: { id: true, name: true, provider: true, modelId: true } });
const byModelId = new Map(existing.map((m) => [m.modelId, m]));
const lineup = new Set(FREE_MODELS.map((m) => m.modelId));

const toCreate = FREE_MODELS.filter((m) => !byModelId.has(m.modelId));
const toRename = FREE_MODELS.filter((m) => {
  const cur = byModelId.get(m.modelId);
  return cur && (cur.name !== m.name || cur.provider !== m.provider);
});
const retired = existing.filter((m) => !lineup.has(m.modelId));

console.log(`${dryRun ? '[dry run] ' : ''}Lineup: ${FREE_MODELS.length} models. In database: ${existing.length}.`);
console.log(`\nWill add ${toCreate.length}:`);
for (const m of toCreate) console.log(`  + [${m.provider}] ${m.name}  (${m.modelId})`);
console.log(`\nWill update name/provider of ${toRename.length}:`);
for (const m of toRename) console.log(`  ~ ${byModelId.get(m.modelId).name} -> ${m.name}`);
console.log(`\nRetired (kept in the database, hidden by the app): ${retired.length}`);
for (const m of retired) console.log(`  - ${m.name}  (${m.modelId})`);

if (!dryRun) {
  await prisma.$transaction([
    ...toCreate.map((m) => prisma.model.create({ data: { name: m.name, provider: m.provider, modelId: m.modelId } })),
    ...toRename.map((m) => prisma.model.update({ where: { modelId: m.modelId }, data: { name: m.name, provider: m.provider } })),
  ]);
  console.log(`\nDone. Added ${toCreate.length}, updated ${toRename.length}. Nothing was deleted.`);
} else {
  console.log('\nDry run: nothing was written.');
}

await prisma.$disconnect();
await pool.end();
