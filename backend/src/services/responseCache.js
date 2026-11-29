import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = path.join(__dirname, '../../.cache/ai');

/**
 * Disk cache for AI responses ("record & replay").
 * Spend free quota once on a prompt, then reuse the stored answer for every identical request.
 */
export function createResponseCache(dir = process.env.AI_CACHE_DIR || DEFAULT_DIR) {
  const fileFor = (key) => path.join(dir, `${key}.json`);

  return {
    keyFor({ provider, modelId, messages, options = {} }) {
      const material = JSON.stringify({
        provider,
        modelId,
        messages,
        temperature: options.temperature ?? null,
        top_p: options.top_p ?? null,
        max_tokens: options.max_tokens ?? null,
        expectJson: !!options.expectJson,
      });
      return createHash('sha256').update(material).digest('hex');
    },

    get(key) {
      try {
        return JSON.parse(fs.readFileSync(fileFor(key), 'utf-8'));
      } catch {
        return null;
      }
    },

    set(key, entry) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(fileFor(key), JSON.stringify({ ...entry, recordedAt: new Date().toISOString() }, null, 2));
      } catch (err) {
        console.warn(`[responseCache] could not write ${key}: ${err.message}`);
      }
    },
  };
}

export const responseCache = createResponseCache();
