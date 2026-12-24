import {execFileSync} from 'node:child_process';

// The workspace prepares every package once before recursive runs.
if (process.env.LIT_TEST_PREPARED !== '1') {
  const name = process.env.npm_package_name;
  if (!name) throw new Error('Run preparation through a package script.');
  const cwd = new URL('../', import.meta.url);
  execFileSync('pnpm', ['--filter', name + '...', 'build'], {
    cwd,
    stdio: 'inherit',
  });
  if (process.argv.includes('--reference')) {
    execFileSync('pnpm', ['run', 'fixtures:reference'], {
      cwd,
      stdio: 'inherit',
    });
  }
}
