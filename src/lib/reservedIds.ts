/**
 * Id prefixes. `tpl_` was reserved for the former built-in profile templates: user data must
 * never carry it. `sup_` marks supplier palettes, which are now downloaded from the community
 * catalog and saved with that id so older projects find them.
 */

export const SUPPLIER_PALETTE_PREFIX = 'sup_';
const TEMPLATE_PROFILE_PREFIX = 'tpl_';

export const isTemplateProfileId = (id: string) => id.startsWith(TEMPLATE_PROFILE_PREFIX);

/**
 * The filament library is stored in the profile list under this id, so one write saves both.
 * Builds from before the library show it as an ordinary profile with every filament.
 */
export const FILAMENT_LIBRARY_ID = 'library:filaments';
export const FILAMENT_LIBRARY_NAME = 'Filament library';
