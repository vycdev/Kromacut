import assert from 'node:assert/strict';
import { testWithStorage } from './helpers/memoryStorage.ts';
import {
    AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY,
    getAutoPaintDiagnosticsEnabled,
    saveAutoPaintDiagnosticsEnabled,
} from '../src/lib/diagnosticPreferences.ts';

testWithStorage('desktop Auto-paint diagnostics default to disabled', () => {
    assert.equal(getAutoPaintDiagnosticsEnabled(), false);
});

testWithStorage('desktop Auto-paint diagnostic preference persists both states', () => {
    saveAutoPaintDiagnosticsEnabled(true);
    assert.equal(localStorage.getItem(AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY), 'true');
    assert.equal(getAutoPaintDiagnosticsEnabled(), true);

    saveAutoPaintDiagnosticsEnabled(false);
    assert.equal(localStorage.getItem(AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY), 'false');
    assert.equal(getAutoPaintDiagnosticsEnabled(), false);
});

testWithStorage('invalid diagnostic preference values fail closed', () => {
    localStorage.setItem(AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY, 'enabled');
    assert.equal(getAutoPaintDiagnosticsEnabled(), false);
});
