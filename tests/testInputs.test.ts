import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const recorder = fileURLToPath(new URL('./helpers/testInputs.mjs', import.meta.url));

test('test:changed skips a test file only while everything it read is the same', (t) => {
    // The recorder takes the folder it is in as the repository, so it runs from a copy.
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kromacut-inputs-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const write = (file: string, text: string) => writeFileSync(join(root, file), text);
    const remove = (file: string) => rmSync(join(root, file));
    mkdirSync(join(root, 'tests/helpers'), { recursive: true });
    mkdirSync(join(root, 'data'));
    cpSync(recorder, join(root, 'tests/helpers/testInputs.mjs'));
    const copy = pathToFileURL(join(root, 'tests/helpers/testInputs.mjs')).href;
    const passes = join(root, 'passes');
    // Without what the outer run set, so that the copy records on its own.
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const name of ['NODE_OPTIONS', 'NODE_TEST_CONTEXT', 'KROMACUT_TEST_LOG']) delete env[name];

    const node = (args: string[], extra = {}) =>
        spawnSync(process.execPath, args, {
            cwd: root,
            env: { ...env, ...extra },
            encoding: 'utf8',
        });
    const due = (extra = {}) => {
        const script = `import { changedTests } from ${JSON.stringify(copy)};
            console.log(changedTests(${JSON.stringify(passes)}, ['tests/a.test.ts']).length);`;
        const run = node(['--input-type=module', '-e', script], extra);
        assert.equal(run.status, 0, run.stderr);
        return run.stdout.trim() === '1';
    };
    const run = () =>
        node(['--no-warnings', '--import', copy, '--test', 'tests/a.test.ts'], {
            KROMACUT_TEST_PASSES: passes,
        }).status === 0;
    const passed = () => {
        assert.ok(run());
        assert.equal(due(), false);
    };

    write('value.ts', 'export const value: number = 1;');
    write('child.mjs', "import { readFileSync } from 'node:fs'; readFileSync('data/child.txt');");
    write('data/child.txt', 'one');
    write('unrelated.ts', 'export {};');
    write(
        'tests/a.test.ts',
        `import assert from 'node:assert/strict';
        import { execFileSync } from 'node:child_process';
        import { existsSync, readdirSync } from 'node:fs';
        import { value } from '../value.ts';
        execFileSync(process.execPath, ['child.mjs']);
        readdirSync('data');
        existsSync('optional.txt');
        assert.equal(value, 1);`
    );
    assert.ok(due(), 'never ran');
    passed();
    write('unrelated.ts', 'export const other = 1;');
    assert.equal(due(), false, 'a file it does not read');

    write('value.ts', 'export const value: number = 2;');
    assert.ok(due(), 'an imported file changed');
    assert.equal(run(), false);
    assert.ok(due(), 'a failure is not a pass');
    write('value.ts', 'export const value: number = 1;');
    assert.equal(due(), false, 'back to what passed');

    write('data/child.txt', 'two');
    assert.ok(due(), 'a file read by a process it starts');
    passed();
    write('data/new.txt', '');
    assert.ok(due(), 'a new file in a folder it lists');
    remove('data/new.txt');
    write('optional.txt', '');
    assert.ok(due(), 'a file it looked for now exists');
    remove('optional.txt');
    assert.ok(due({ KROMACUT_QUICK_TESTS: '1' }), 'another setting');
    assert.equal(due(), false);

    const unknown = {
        'another program': "import { spawnSync } from 'node:child_process'; spawnSync('git');",
        'a Node process with its own variables':
            "import { spawnSync } from 'node:child_process';" +
            "spawnSync(process.execPath, ['child.mjs'], { env: {} });",
        'a copied folder':
            "import { cpSync } from 'node:fs'; cpSync('data', 'copy', { recursive: true });",
    };
    for (const [name, source] of Object.entries(unknown)) {
        write('tests/a.test.ts', source);
        assert.ok(run());
        assert.ok(due(), `nobody knows what is read by ${name}`);
    }
});
