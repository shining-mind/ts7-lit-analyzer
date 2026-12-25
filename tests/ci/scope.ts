import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';

const guides = new Set([
  'README.md',
  'AGENTS.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  'tests/README.md',
  'packages/vscode-extension/MARKETPLACE.md',
  'packages/vscode-extension/syntaxes/NOTICE.md',
]);
const packageGuide =
  /^packages\/(?:analyzer-cli|analyzer-core|cem-analyzer-ts7|vscode-extension)\/(?:README|AGENTS)\.md$/;
const metadata = /^openspec\/changes\/(?:archive\/)?[^/]+\/\.openspec\.yaml$/;

function fileScope(path: string) {
  if (metadata.test(path)) return 'openspec';
  if (!path.endsWith('.md')) return 'full';
  if (path.startsWith('openspec/')) return 'openspec';
  if (
    guides.has(path) ||
    packageGuide.test(path) ||
    path.startsWith('docs/') ||
    path.startsWith('.agents/docs/')
  )
    return 'docs';
  return 'full';
}

// Raw -z records keep file modes and arbitrary path characters. Disabling
// rename detection gives us separate records for the old and new paths.
export function classify(diff: string) {
  const fields = diff.split('\0');
  if (fields.pop() !== '' || !fields.length || fields.length % 2) return 'full';
  let scope: 'docs' | 'openspec' = 'docs';
  for (let index = 0; index < fields.length; index += 2) {
    const header = fields[index];
    if (
      !/^:(?:100644 100644 [a-f0-9]+ [a-f0-9]+ M|000000 100644 0+ [a-f0-9]+ A|100644 000000 [a-f0-9]+ 0+ D)$/.test(
        header
      )
    )
      return 'full';
    const kind = fileScope(fields[index + 1]);
    if (kind === 'full') return 'full';
    if (kind === 'openspec') scope = kind;
  }
  return scope;
}

if (import.meta.main) {
  const {BASE_SHA, HEAD_SHA, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY} = process.env;
  assert.match(BASE_SHA!, /^[a-f0-9]{40}$/);
  assert.match(HEAD_SHA!, /^[a-f0-9]{40}$/);
  const diff = execFileSync(
    'git',
    ['diff', '--raw', '--no-renames', '-z', BASE_SHA!, HEAD_SHA!, '--'],
    {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024}
  );
  const scope = classify(diff);
  const summary = {
    docs: 'Documentation only. Run pnpm format:check. Skip functional and performance checks.',
    openspec:
      'OpenSpec with optional documentation. Run pnpm format:check and pnpm exec openspec validate --all --strict. Skip functional and performance checks.',
    full: 'The diff does not qualify for reduced checks. Run all PR checks.',
  };
  appendFileSync(GITHUB_OUTPUT!, 'mode=' + scope + '\n');
  appendFileSync(GITHUB_STEP_SUMMARY!, summary[scope] + '\n');
}
