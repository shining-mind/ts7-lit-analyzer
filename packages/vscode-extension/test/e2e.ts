import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
function node(...args: string[]) {
  execFileSync(process.execPath, args, {cwd: root, stdio: 'inherit'});
}

const native = 'packages/vscode-extension/fixtures/native-preview/';
node(native + 'run.mjs');
node(native + 'cem-startup.mjs', '--verify');
node(native + 'cem-startup.mjs', '--verify-barrel');
node(native + 'run.mjs', '--selective');
node(native + 'run.mjs', '--markup');
