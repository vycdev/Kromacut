import assert from 'node:assert/strict';
import { testWithStorage } from './helpers/memoryStorage.ts';
import { STAR_PROMPT_STORAGE_KEY, claimStarPrompt } from '../src/lib/starPrompt.ts';

testWithStorage('the GitHub star prompt can be claimed only once', () => {
    assert.equal(claimStarPrompt(), true);
    assert.equal(localStorage.getItem(STAR_PROMPT_STORAGE_KEY), 'true');
    assert.equal(claimStarPrompt(), false);
});

testWithStorage('the GitHub star prompt stays hidden when storage cannot remember it', () => {
    const setItem = localStorage.setItem;
    localStorage.setItem = () => {
        throw new Error('Storage blocked');
    };
    try {
        assert.equal(claimStarPrompt(), false);
    } finally {
        localStorage.setItem = setItem;
    }
    assert.equal(localStorage.getItem(STAR_PROMPT_STORAGE_KEY), null);
});
