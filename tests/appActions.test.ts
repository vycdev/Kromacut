import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ACTIONS, searchActions } from '../src/lib/appActions.ts';
import { i18n } from '../src/lib/i18n.ts';

const components = fileURLToPath(new URL('../src/components', import.meta.url));
const source = readdirSync(components, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => readFileSync(join(components, file), 'utf8'))
    .join('\n');

test('every action is named and points to a control and card that exist', () => {
    const labels = new Set(APP_ACTIONS.map((action) => action.label));
    assert.equal(labels.size, APP_ACTIONS.length);
    for (const action of APP_ACTIONS) {
        const selectors = [action.target ?? '', ...(action.via ?? [])].join(' ');
        const named = [...selectors.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
        for (const key of [
            action.label,
            ...(action.of ? [action.of] : []),
            ...(action.keywords ?? []),
            ...named,
        ]) {
            assert.ok(i18n.exists(key), `${action.label}: missing text ${key}`);
        }
        for (const [, id] of selectors.matchAll(/data-testid="([^"]+)"/g)) {
            // Rows of buttons and menus build their ids from a shared start.
            const starts = [id, id.replace(/-[^-]+$/, ''), id.replace(/-[^-]+-[^-]+$/, '')];
            assert.ok(
                starts.some(
                    (start) => source.includes(`"${start}"`) || source.includes(`'${start}'`)
                ),
                `${action.label}: no control ${id}`
            );
        }
        if (action.card) {
            assert.ok(source.includes(`id="${action.card}"`), `${action.label}: no such card`);
        }
    }
});

test('the action search matches names first, then groups and keywords, without accents', () => {
    const actions = [
        { name: 'Fit image in view', also: 'View' },
        { name: 'Image colors', also: 'Go to' },
        { name: 'Größe', also: 'Image tools' },
    ];
    const names = (...terms: string[]) => searchActions(actions, terms).map((a) => a.name);
    assert.deepEqual(names(), ['Fit image in view', 'Image colors', 'Größe']);
    assert.deepEqual(names('image'), ['Image colors', 'Fit image in view', 'Größe']);
    assert.deepEqual(names('image', 'view'), ['Fit image in view']);
    assert.deepEqual(names('grosse'), []);
    assert.deepEqual(names('große'), ['Größe']);
});
