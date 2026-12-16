import { createBooleanPreference } from './booleanPreference.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const UPDATE_CHECK_ON_STARTUP_STORAGE_KEY = STORAGE_KEYS.updateCheckOnStartup;
export const UPDATE_CHECK_ON_STARTUP_CHANGED_EVENT = 'kromacut:update-check-on-startup-changed';

const updateCheckOnStartup = createBooleanPreference(
    UPDATE_CHECK_ON_STARTUP_STORAGE_KEY,
    UPDATE_CHECK_ON_STARTUP_CHANGED_EVENT,
    true
);

export const getUpdateCheckOnStartup = updateCheckOnStartup.get;
export const saveUpdateCheckOnStartup = updateCheckOnStartup.save;
export const subscribeToUpdateCheckOnStartup = updateCheckOnStartup.subscribe;
