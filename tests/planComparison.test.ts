import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadViteModule } from './helpers/viteModule.ts';

interface Plan {
    id: string;
    title: string;
    picture: { src: string; width: number; height: number } | null;
    stats: { label: string; value: ReactNode; tone?: 'better' }[];
    children?: ReactNode;
    busy?: boolean;
}
interface PlanComparisonModule {
    default: ComponentType<{ plans: Plan[]; label: string; testId?: string }>;
}

const picture = (src: string) => ({ src, width: 4, height: 3 });

async function render(plans: Plan[]) {
    const { default: PlanComparison } = await loadViteModule<PlanComparisonModule>(
        '/src/components/PlanComparison.tsx'
    );
    return renderToStaticMarkup(
        createElement(PlanComparison, { plans, label: 'Compared plans', testId: 'cmp' })
    );
}

test('a comparison starts on its last plan and shows both sides level', async () => {
    const html = await render([
        {
            id: 'now',
            title: 'Now',
            picture: picture('blob:now'),
            stats: [
                { label: 'Match', value: '5.7' },
                { label: 'Height', value: '1.5 mm' },
            ],
        },
        {
            id: 'next',
            title: 'With Fire Red',
            picture: picture('blob:next'),
            stats: [{ label: 'Match', value: '4.1', tone: 'better' }],
            children: 'Less certain',
        },
    ]);
    const cards = html.match(/<section[^>]*>/g)!;
    assert.equal(cards.length, 2);
    // Both cards span the taller one's rows, so the numbers line up.
    for (const card of cards) assert.match(card, /grid-row:span 5/);
    // A narrow pane shows one card; both show side by side with room.
    assert.match(cards[0], /class="[^"]*[ "]hidden @min-\[32rem\]:grid/);
    assert.doesNotMatch(cards[1], /[ "]hidden /);
    assert.match(html, /aria-pressed="false"[^>]*>Now</);
    assert.match(html, /aria-pressed="true"[^>]*>With Fire Red</);
    assert.match(html, /emerald[^>]*>4\.1</);
    assert.doesNotMatch(html, /emerald[^>]*>5\.7</);
    assert.match(html, /Less certain/);
});

test('a side without a picture shows its children in place of the picture and numbers', async () => {
    const html = await render([
        {
            id: 'a',
            title: 'A',
            picture: picture('blob:a'),
            stats: [{ label: 'Match', value: '1' }],
        },
        { id: 'b', title: 'B', picture: null, stats: [], children: 'Pick a filament', busy: true },
    ]);
    assert.equal(html.match(/<img/g)!.length, 1);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /Pick a filament/);
});
