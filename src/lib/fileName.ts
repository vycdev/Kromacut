/** `name` without the characters file systems refuse, or '' when nothing is left. */
export function safeFileStem(name: string): string {
    return Array.from(name)
        .filter((c) => c.charCodeAt(0) >= 32)
        .join('')
        .replace(/[<>:"/\\|?*]/g, '_')
        .trim();
}

/** `name` with every character except letters, digits, `_` and `-` replaced, in any alphabet. */
export function underscoredFileStem(name: string): string {
    return name.replace(/[^\p{L}\p{M}\p{N}_-]/gu, '_');
}
