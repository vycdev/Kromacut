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
    const swatches = [sw('#0000ff', 1), sw('#ff0000', 9)];
    const copy = swatches.map((s) => ({ ...s }));
    orderSwatches(swatches, 'share');
    orderSwatches(swatches, 'hue');
    assert.deepEqual(swatches, copy);
});

test('formatShare keeps small colors visible and never shows 0% for a present color', () => {
    assert.equal(formatShare(0.553, 'en'), '55%');
    assert.equal(formatShare(0.0512, 'en'), '5.1%');
    assert.equal(formatShare(0.00423, 'en'), '0.42%');
    assert.equal(formatShare(0.00004, 'en'), '<0.1%');
    assert.equal(formatShare(0, 'en'), '0%');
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
