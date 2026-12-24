import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as vscode from 'vscode';
import {problemLine} from './problem-line.js';
import {findings} from '../../packages/vscode-extension/e2e/providers.js';

export function savedProblems(documents: readonly vscode.TextDocument[]) {
  return documents.flatMap((doc) =>
    findings(doc).map((item) => problemLine(doc, item))
  );
}

export function checkHover(
  hovers: readonly vscode.Hover[],
  name: string,
  ...matches: RegExp[]
) {
  const values = hovers
    .flatMap((item) => item.contents)
    .map((item) => (typeof item === 'string' ? item : item.value))
    .filter(Boolean);
  const hits = values.filter((text) =>
    matches.every((pattern) => pattern.test(text))
  );
  assert.equal(hits.length, 1, JSON.stringify({name, values}));
}

export async function checkDefinition(
  links: readonly vscode.DefinitionLink[],
  name: string,
  file: string,
  target: string,
  expected = name
) {
  assert.equal(links.length, 1, name);
  const [link] = links;
  const path = join(vscode.workspace.workspaceFolders![0].uri.fsPath, file);
  assert.equal(link.targetUri.fsPath, path);
  const source =
    vscode.workspace.textDocuments
      .find((file) => file.fileName === path)
      ?.getText() ?? (await readFile(path, 'utf8'));
  const lines = source.split(/\r?\n/);
  assert.ok(link.targetSelectionRange);
  const {start, end} = link.targetSelectionRange;
  assert.ok(lines[start.line].includes(target), lines[start.line]);
  assert.equal(
    lines[start.line].slice(start.character, end.character),
    expected
  );
  return start;
}
