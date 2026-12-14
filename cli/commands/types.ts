/** What a command hands back: the JSON `result`, and the text printed without --json. */
export interface CommandResult {
    result: unknown;
    text: string;
}
