import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

interface Workflow {
    name: string;
    on: Record<string, { workflows?: string[]; types?: string[]; tags?: string[] }>;
    jobs: Record<
        string,
        {
            if?: string;
            steps: { name?: string; uses?: string; with?: { script?: string; ref?: string } }[];
        }
    >;
}

const { load } = createRequire(import.meta.url)('js-yaml') as { load: (yaml: string) => Workflow };
const pages = load(
    readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8')
);
const release = load(
    readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')
);
const gate = pages.jobs.release_ready.steps.find((step) => step.with?.script)?.with?.script;
const recheck = pages.jobs.deploy.steps.find((step) => step.with?.script)?.with?.script;
assert.ok(gate && recheck);

async function run(
    script: string,
    options: {
        tag?: string;
        draft?: boolean;
        prerelease?: boolean;
        status?: number;
        workflowSha?: string;
    } = {}
) {
    const outputs: Record<string, string> = {};
    const notices: string[] = [];
    const github = {
        rest: {
            repos: {
                getLatestRelease: async () => {
                    if (options.status)
                        throw Object.assign(new Error('API error'), { status: options.status });
                    return {
                        data: {
                            tag_name: options.tag ?? 'v4.1.0',
                            draft: options.draft ?? false,
                            prerelease: options.prerelease ?? false,
                        },
                    };
                },
            },
        },
    };
    const context = {
        repo: { owner: 'vycdev', repo: 'Kromacut' },
        sha: 'main-commit',
        payload: {
            workflow_run: options.workflowSha ? { head_sha: options.workflowSha } : undefined,
        },
    };
    const core = {
        setOutput: (name: string, value: string) => {
            outputs[name] = value;
        },
        notice: (message: string) => notices.push(message),
    };
    const require = () => ({ readFileSync: () => JSON.stringify({ version: '4.1.0' }) });
    // Execute the workflow's actual script with only mocked network/file access.
    await new Function(
        'github',
        'context',
        'core',
        'require',
        'process',
        `return (async () => {${script}})();`
    )(github, context, core, require, { env: { EXPECTED_RELEASE_VERSION: '4.1.0' } });
    return { outputs, notices };
}

test('Pages follows native release completion, not tag creation, and excludes failed/fork runs', () => {
    assert.deepEqual(pages.on.workflow_run.workflows, [release.name]);
    assert.deepEqual(pages.on.workflow_run.types, ['completed']);
    assert.equal(pages.on.push.tags, undefined);
    assert.ok(pages.jobs.release_ready.if?.includes("conclusion == 'success'"));
    assert.ok(
        pages.jobs.release_ready.if?.includes('head_repository.full_name == github.repository')
    );
    assert.equal(pages.jobs.build_and_deploy.if, "needs.release_ready.outputs.ready == 'true'");
    assert.equal(
        pages.jobs.build_and_deploy.steps[0].with?.ref,
        '${{ needs.release_ready.outputs.source_ref }}'
    );
});

test('Pages deploys the release workflow commit only after its stable release is latest', async () => {
    assert.deepEqual((await run(gate, { workflowSha: 'release-commit' })).outputs, {
        version: '4.1.0',
        source_ref: 'release-commit',
        ready: 'true',
    });
    assert.equal((await run(gate)).outputs.source_ref, 'main-commit');
});

test('Pages skips unpublished, superseded, draft and prerelease versions', async () => {
    for (const options of [
        { status: 404 },
        { tag: 'v4.0.0' },
        { tag: 'v4.2.0' },
        { draft: true },
        { prerelease: true },
    ]) {
        const result = await run(gate, options);
        assert.equal(result.outputs.ready, 'false');
        assert.equal(result.notices.length, 1);
    }
});

test('Pages fails closed on API errors and if the release changes during the web build', async () => {
    await assert.rejects(run(gate, { status: 403 }), /API error/);
    await assert.rejects(run(gate, { status: 500 }), /API error/);
    await run(recheck);
    await assert.rejects(run(recheck, { tag: 'v4.2.0' }), /refusing to deploy a stale update feed/);
    await assert.rejects(run(recheck, { draft: true }), /refusing to deploy/);
});

const publish = release.jobs.release.steps.find((step) => step.with?.script)?.with?.script;
assert.ok(publish);

// The installer names shipped by the five native builds, including both Windows variants.
const installers = [
    'Kromacut_4.4.0_aarch64.dmg',
    'Kromacut_4.4.0_x64.dmg',
    'Kromacut_4.4.0_x64-setup.exe',
    'Kromacut_4.4.0_windows_x64_offline-setup.exe',
    'Kromacut_4.4.0_amd64.deb',
    'Kromacut-4.4.0-1.x86_64.rpm',
    'Kromacut_4.4.0_amd64.AppImage',
    'Kromacut_4.4.0_amd64.AppImage.zsync',
].map((name) => ({ name, state: 'uploaded', size: 100 }));

async function runPublication(assets = installers, draft = true) {
    const updated: { release_id: number; draft: boolean; body: string }[] = [];
    const repos = {
        listReleases: async () => [
            { id: 1, tag_name: 'v4.3.0', draft: true },
            { id: 2, tag_name: 'v4.4.0', draft },
        ],
        listReleaseAssets: async ({ release_id }: { release_id: number }) => {
            assert.equal(release_id, 2);
            return assets;
        },
        updateRelease: async (data: (typeof updated)[number]) => updated.push(data),
    };
    const github = {
        rest: { repos },
        paginate: (fn: (params: unknown) => unknown, params: unknown) => fn(params),
    };
    const require = () => ({ readFileSync: () => '## v4.4.0 - 2026-12-12\n\nRelease notes' });
    try {
        await new Function(
            'github',
            'context',
            'require',
            'process',
            `return (async () => {${publish}})();`
        )(github, { repo: { owner: 'vycdev', repo: 'Kromacut' } }, require, {
            env: { GITHUB_REF_NAME: 'v4.4.0' },
        });
    } catch (error) {
        assert.equal(updated.length, 0, 'a failed check must leave the draft alone');
        throw error;
    }
    return updated;
}

test('native release publishes the matching draft with the exact Debian installer name', async () => {
    const updates = await runPublication();
    assert.equal(updates.length, 1);
    assert.equal(updates[0].release_id, 2);
    assert.equal(updates[0].draft, false);
    assert.ok(updates[0].body.includes('sudo dpkg -i Kromacut_4.4.0_amd64.deb'));
    assert.ok(updates[0].body.includes('Release notes'));
});

test('native release refuses a missing draft or any missing, stale or incomplete installer', async () => {
    await assert.rejects(runPublication(installers, false), /No draft release found for v4.4.0/);
    for (const asset of installers) {
        const rest = installers.filter((item) => item !== asset);
        for (const replacement of [
            [],
            [{ ...asset, size: 0 }],
            [{ ...asset, state: 'starter' }],
            [{ ...asset, name: asset.name.replace('4.4.0', '4.3.0') }],
        ]) {
            await assert.rejects(runPublication([...rest, ...replacement]), (error: Error) =>
                error.message.includes(asset.name)
            );
        }
    }
});
