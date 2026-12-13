#!/usr/bin/env node

import {CommanderError} from 'commander';
import {analyzeProject} from './analysis.js';
import {createCommand} from './command.js';
import {renderReport} from './report.js';

async function main(): Promise<number> {
  try {
    const command = createCommand().parse();
    const options = command.opts();
    const cwd = process.cwd();
    const report = await analyzeProject(cwd, command.args, options.project);
    console.log(await renderReport(report, cwd, options));
    return report.diagnostics.length ? 1 : 0;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? 0 : 2;
    }
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

process.exitCode = await main();
