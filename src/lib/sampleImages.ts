import photo from '../assets/workflow/fuji-photo.webp';
import logo from '../assets/logo.png';
import illustration from '../assets/samples/fox.webp';

/** The Kromacut logo; stored sessions refer to it but never store its bytes. */
export const LOGO_SAMPLE = logo;

/** What Try a sample offers: one image of each kind people print. */
export const SAMPLE_IMAGES = [
    { id: 'photo', src: photo },
    { id: 'logo', src: logo },
    { id: 'illustration', src: illustration },
] as const;

export function isSampleImage(src: string | null): boolean {
    return SAMPLE_IMAGES.some((sample) => sample.src === src);
}
