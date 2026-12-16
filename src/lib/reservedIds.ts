/**
 * Id prefixes. `tpl_` was reserved for the former built-in profile templates: user data must
 * never carry it. `sup_` marks supplier palettes, which are now downloaded from the community
 * catalog and saved with that id so older projects find them.
 */

export const SUPPLIER_PALETTE_PREFIX = 'sup_';
export const TEMPLATE_PROFILE_PREFIX = 'tpl_';

export const isTemplateProfileId = (id: string) => id.startsWith(TEMPLATE_PROFILE_PREFIX);
