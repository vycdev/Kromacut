/**
 * Test options for the slow golden and parity tests (Auto-paint baselines, dedither parity,
 * the logo 3MF, ΔE budgets, optimizer effort tiers). `npm run test:quick` skips them for a fast
 * local loop; `npm test` and CI always run them.
 *
 *     test('name', slowTest, async () => { ... });
 */
export const slowTest: { skip?: string } =
    process.env.KROMACUT_QUICK_TESTS === '1' ? { skip: 'slow; npm test runs it' } : {};
