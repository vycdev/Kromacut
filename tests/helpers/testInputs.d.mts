export interface TestPass {
    shared: string;
    inputs: Record<string, string>;
}
export function inputState(input: string): string;
export function sharedState(env?: Record<string, string | undefined>): string;
export function readPasses(folder: string, test: string): TestPass[];
export function changedTests(folder: string, tests: string[]): string[];
