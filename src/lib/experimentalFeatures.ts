import { createBooleanPreference } from './booleanPreference.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const WASM_ENABLED_STORAGE_KEY = STORAGE_KEYS.experimentalWasm;
export const WASM_ENABLED_CHANGED_EVENT = 'kromacut:experimental-wasm-changed';

/** Use WebAssembly kernels for operations that have one; everything else stays JavaScript. */
const wasm = createBooleanPreference(WASM_ENABLED_STORAGE_KEY, WASM_ENABLED_CHANGED_EVENT);
export const getWasmEnabled = wasm.get;
export const saveWasmEnabled = wasm.save;
export const subscribeToWasmEnabled = wasm.subscribe;
