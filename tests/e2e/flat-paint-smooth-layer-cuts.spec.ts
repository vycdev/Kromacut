import { test } from '@playwright/test';
import { checkFlatPaintLayerCuts } from './helpers/flatPaint';

test('@smoke Flat Paint with smoothing cuts physical layers, retains face colors, and exports the full slab', async ({
    page,
}) => {
    await checkFlatPaintLayerCuts(page, 'Medium');
});
