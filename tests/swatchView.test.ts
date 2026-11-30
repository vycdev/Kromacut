import assert from 'node:assert/strict';
import test from 'node:test';

if (!('localStorage' in globalThis)) {
    const store: Record<string, string> = {};
    Object.defineProperty(globalThis, 'localStorage', {
        value: {
            getItem: (key: string) => store[key] ?? null,
            setItem: (key: string, value: string) => {
                store[key] = value;
            },
            removeItem: (key: string) => {
                delete store[key];
            },
            clear: () => {
                for (const key of Object.keys(store)) delete store[key];
            },
        },
    });
}

const {
    DEFAULT_SWATCH_VIEW,
    SWATCH_VIEW_STORAGE_KEY,
    formatShare,
    loadSwatchViewPrefs,
    orderSwatches,
    saveSwatchViewPrefs,
} = await import('../src/lib/swatchView.ts');

const sw = (hex: string, count: number, a = 255) => ({
    hex,
    a,
    count,
    isTransparent: a === 0,
});

test('Most used puts the largest share first and the transparent bucket last', () => {
    const swatches = [
        sw('#0000ff', 10),
        sw('#000000', 500, 0),
        sw('#ff0000', 300),
        sw('#00ff00', 90),
        sw('#ffffff', 100),
    ];
    const ordered = orderSwatches(swatches, 'share');
    assert.deepEqual(
        ordered.map((o) => o.swatch.hex + ':' + o.swatch.a),
        ['#ff0000:255', '#ffffff:255', '#00ff00:255', '#0000ff:255', '#000000:0']
    );
    // Shares are of opaque pixels only (500 opaque), bars use a square-root scale.
    assert.equal(ordered[0].share, 0.6);
    assert.equal(ordered[3].share, 0.02);
    assert.equal(ordered[0].bar, 1);
    assert.equal(ordered[3].bar, Math.sqrt(10 / 300));
    assert.equal(ordered[4].share, 0);
    assert.equal(ordered[4].bar, 0);
});

test('equal shares are ordered by hex, so the order never depends on input order', () => {
    const a = [sw('#bbbbbb', 5), sw('#aaaaaa', 5), sw('#cccccc', 5)];
    const b = [sw('#cccccc', 5), sw('#bbbbbb', 5), sw('#aaaaaa', 5)];
    const hexes = (list: ReturnType<typeof orderSwatches>) => list.map((o) => o.swatch.hex);
    assert.deepEqual(hexes(orderSwatches(a, 'share')), ['#aaaaaa', '#bbbbbb', '#cccccc']);
    assert.deepEqual(hexes(orderSwatches(b, 'share')), hexes(orderSwatches(a, 'share')));
});

test('Hue order is the same whatever order the swatches arrive in', () => {
    // useQuantize and useSwatches used to hand over opposite hue orders.
    const colors = [
        sw('#ff0000', 1),
        sw('#00ff00', 2),
        sw('#0000ff', 3),
        sw('#808080', 4),
        sw('#ffff00', 5),
        sw('#800000', 6),
    ];
    const forward = orderSwatches(colors, 'hue').map((o) => o.swatch.hex);
    const reversed = orderSwatches(colors.slice().reverse(), 'hue').map((o) => o.swatch.hex);
    assert.deepEqual(forward, reversed);
    // Blue before green before yellow before reds (hue descending), grays (hue 0, s 0) last.
    assert.deepEqual(forward, ['#0000ff', '#00ff00', '#ffff00', '#808080', '#800000', '#ff0000']);
});

test('ordering never mutates the shared swatches array', () => {
    // Frozen: any in-place sort or edit throws instead of passing silently.
    const swatches = Object.freeze(
        [sw('#0000ff', 1), sw('#ff0000', 9), sw('#00ff00', 5), sw('#000000', 3, 0)].map((s) =>
            Object.freeze(s)
        )
    );
    const copy = swatches.map((s) => ({ ...s }));
    orderSwatches(swatches, 'share', { cap: 2, nontransparentPixels: 100 });
    assert.deepEqual(swatches, copy);
    orderSwatches(swatches, 'hue', { cap: 2, nontransparentPixels: 100 });
    assert.deepEqual(swatches, copy);
});

test('shares count against the whole image, not just the listed colors', () => {
    // Swatch lists are capped: 10,000 of 100,000 nontransparent pixels is 10%, whatever is listed.
    const listed = [sw('#ff0000', 10_000), sw('#00ff00', 1), sw('#000000', 50_000, 0)];
    const ordered = orderSwatches(listed, 'share', { nontransparentPixels: 100_000 });
    assert.equal(ordered[0].share, 0.1);
    assert.equal(ordered[1].share, 0.00001);
    // Without the total, the listed counts are the best available denominator.
    assert.equal(orderSwatches(listed, 'share')[0].share, 10_000 / 10_001);
    // A stale, smaller total never pushes a share above 100%.
    assert.equal(
        orderSwatches(listed, 'share', { nontransparentPixels: 5 })[0].share,
        10_000 / 10_001
    );
});

test('a cap keeps the most used colors in either order, plus the transparent bucket', () => {
    const swatches = [
        sw('#ff0000', 1), // red, rare
        sw('#0000ff', 50),
        sw('#00ff00', 40),
        sw('#ffff00', 30),
        sw('#000000', 9, 0),
    ];
    const byShare = orderSwatches(swatches, 'share', { cap: 2 }).map((o) => o.swatch.hex);
    const byHue = orderSwatches(swatches, 'hue', { cap: 2 }).map((o) => o.swatch.hex);
    assert.deepEqual(byShare, ['#0000ff', '#00ff00', '#000000']);
    assert.deepEqual(byHue, ['#0000ff', '#00ff00', '#000000']);
    // Bars stay relative to the most used color, cap or not.
    assert.equal(orderSwatches(swatches, 'share', { cap: 2 })[0].bar, 1);
});

test('formatShare keeps small colors visible and never shows 0% for a present color', () => {
    assert.equal(formatShare(0.553, 'en'), '55%');
    assert.equal(formatShare(0.0512, 'en'), '5.1%');
    assert.equal(formatShare(0.00423, 'en'), '0.42%');
    assert.equal(formatShare(0.00004, 'en'), '<0.1%');
    assert.equal(formatShare(0, 'en'), '0%');
    // Precision is chosen after rounding.
    assert.equal(formatShare(0.0999, 'en'), '10%');
    assert.equal(formatShare(0.0995, 'en'), '10%');
    assert.equal(formatShare(0.00999, 'en'), '1.0%');
    assert.equal(formatShare(0.000999, 'en'), '0.10%');
    // Locale-aware separators.
    assert.equal(formatShare(0.0512, 'de').replace(/\s/g, ' '), '5,1 %');
});

test('view preferences round-trip and ignore damaged storage', () => {
    localStorage.removeItem(SWATCH_VIEW_STORAGE_KEY);
    assert.deepEqual(loadSwatchViewPrefs(), DEFAULT_SWATCH_VIEW);
    saveSwatchViewPrefs({ sort: 'hue', layout: 'list' });
    assert.equal(
        localStorage.getItem(SWATCH_VIEW_STORAGE_KEY),
        JSON.stringify({ sort: 'hue', layout: 'list' })
    );
    assert.deepEqual(loadSwatchViewPrefs(), { sort: 'hue', layout: 'list' });
    localStorage.setItem(SWATCH_VIEW_STORAGE_KEY, '{"sort":"size","layout":"list"}');
    assert.deepEqual(loadSwatchViewPrefs(), { sort: 'share', layout: 'list' });
    localStorage.setItem(SWATCH_VIEW_STORAGE_KEY, 'not json');
    assert.deepEqual(loadSwatchViewPrefs(), DEFAULT_SWATCH_VIEW);
    localStorage.removeItem(SWATCH_VIEW_STORAGE_KEY);
});
