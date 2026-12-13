#!/usr/bin/env node

import {CommanderError} from 'commander';
import {createCommand} from './command.js';

try {
  await createCommand().parseAsync();
} catch (error) {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode === 0 ? 0 : 2;
  } else {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
