import { createBooleanPreference } from './booleanPreference.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const WASM_ENABLED_STORAGE_KEY = STORAGE_KEYS.experimentalWasm;
export const WASM_ENABLED_CHANGED_EVENT = 'kromacut:experimental-wasm-changed';

/**
 * Use WebAssembly kernels for operations that have one; everything else stays JavaScript. On
 * unless it was turned off, which stays possible while the kernels are new to most people.
 */
const wasm = createBooleanPreference(WASM_ENABLED_STORAGE_KEY, WASM_ENABLED_CHANGED_EVENT, true);
export const getWasmEnabled = wasm.get;
export const saveWasmEnabled = wasm.save;
export const subscribeToWasmEnabled = wasm.subscribe;

/**
 * Jobs that start a new worker each time keep smaller images in JavaScript: loading the
 * WebAssembly module there takes about as long as it saves.
 */
export const WASM_MIN_PIXELS = 1 << 18;
