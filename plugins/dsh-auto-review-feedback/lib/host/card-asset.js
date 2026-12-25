/** Locate and hash the built browser bundle so another host can render it. */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
let cached;
/**
 * Resolve the client bundle in both the compiled (`lib/host`) and source
 * (`src/host`) layouts, so development and installed packages behave alike.
 * @returns the bundle source and its content hash, or undefined when absent.
 */
export function loadCardAsset() {
    cached ??= readCandidate().catch(() => undefined);
    return cached;
}
async function readCandidate() {
    for (const candidate of [
        new URL('../client.js', import.meta.url),
        new URL('../../lib/client.js', import.meta.url),
    ]) {
        try {
            const source = await readFile(fileURLToPath(candidate), 'utf8');
            if (source.trim() === '')
                continue;
            return {
                source,
                hash: createHash('sha256').update(source).digest('hex'),
            };
        }
        catch {
            // Try the next layout.
        }
    }
    return undefined;
}
/** Forget the cached bundle (tests and reloads). */
export function clearCardAssetCache() {
    cached = undefined;
}
//# sourceMappingURL=card-asset.js.map