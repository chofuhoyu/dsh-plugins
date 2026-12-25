import type { ReviewCardAsset } from '../shared/types.js';
/**
 * Resolve the client bundle in both the compiled (`lib/host`) and source
 * (`src/host`) layouts, so development and installed packages behave alike.
 * @returns the bundle source and its content hash, or undefined when absent.
 */
export declare function loadCardAsset(): Promise<ReviewCardAsset | undefined>;
/** Forget the cached bundle (tests and reloads). */
export declare function clearCardAssetCache(): void;
