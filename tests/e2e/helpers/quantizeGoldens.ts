/**
 * SHA-256 of RGBA pixels shared by the K-means Node test (tests/kmeansDeterminism.test.ts) and
 * the browser smoke test (tests/e2e/quantize-determinism.spec.ts). The Node test recomputes both;
 * if K-means or the Auto step changes on purpose, update them here and say so in the changelog.
 */

/** tests/assets/rocco__source.png as decoded (same in Node and the browser). */
export const ROCCO_INPUT = 'ed195776ae54e7a2e50876471e1c69dd0cc77072ddcec3021b45e03307cb002f';

/** Rocco after Apply with K-means, Auto palette, 16 colors (automatic Weight 64, Ward merge). */
export const ROCCO_KMEANS_16 = '98fb76343cc80af18d8e6ebb9113e6548b7dde1dd0834ea7f3cbf1f3ca784a2b';
