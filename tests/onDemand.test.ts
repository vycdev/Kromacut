import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { onDemand } from '../src/components/onDemand.ts';

const Greeting = ({ name }: { name: string }) => createElement('p', null, `Hello ${name}`);
const loading = () => createElement('p', { role: 'status' }, 'Loading');

/** Lets a settled load reach the component. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('a component loads once, when it is first shown, and then renders at once', async () => {
    let loads = 0;
    const OnDemand = onDemand(async () => {
        loads++;
        return { default: Greeting };
    }, loading);
    await settle();
    assert.equal(loads, 0);

    const render = () => renderToStaticMarkup(createElement(OnDemand, { name: 'Ada' }));
    assert.equal(render(), '<p role="status">Loading</p>');
    assert.equal(render(), '<p role="status">Loading</p>');
    await settle();
    // Opened again, it shows no loading state in between.
    assert.equal(render(), '<p>Hello Ada</p>');
    assert.equal(loads, 1);
});

test('a component without a loading state shows nothing until it is there', () => {
    const OnDemand = onDemand(async () => ({ default: Greeting }));
    assert.equal(renderToStaticMarkup(createElement(OnDemand, { name: 'Ada' })), '');
});

test('an error while loading is thrown while rendering, for the error boundary', async () => {
    const error = new TypeError('Failed to fetch dynamically imported module');
    let loads = 0;
    const OnDemand = onDemand<{ name: string }>(async () => {
        loads++;
        throw error;
    }, loading);
    const render = () => renderToStaticMarkup(createElement(OnDemand, { name: 'Ada' }));
    assert.equal(render(), '<p role="status">Loading</p>');
    await settle();
    assert.throws(render, (thrown) => thrown === error);
    // Only a reload asks for it again.
    assert.throws(render, (thrown) => thrown === error);
    assert.equal(loads, 1);
});
