import {basename} from 'node:path';
import * as vscode from 'vscode';

export function problemLine(
  doc: vscode.TextDocument,
  problem: vscode.Diagnostic
) {
  const pos = ({line, character}: vscode.Position) =>
    line + 1 + ':' + (character + 1);
  const {start, end} = problem.range;
  return (
    'src/' +
    basename(doc.fileName) +
    ':' +
    pos(start) +
    '–' +
    pos(end) +
    (problem.severity === vscode.DiagnosticSeverity.Error
      ? '  error  '
      : '  warning  ') +
    problem.message +
    '  (' +
    problem.code +
    ')'
  );
}
