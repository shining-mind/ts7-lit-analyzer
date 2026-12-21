import type {ReportDestination} from './output.js';
import {readFileSync, realpathSync, statSync} from 'node:fs';
import {projectSettings} from '@ts7-lit-analyzer/analyzer-core/project-settings';

export function readSettings(
  project: string,
  inputs: ReportDestination | undefined
) {
  const {file, settings, legacy} = projectSettings(project, {
    config(path) {
      inputs?.protect(path);
      return {identity: realpathSync(path), text: readFileSync(path, 'utf8')};
    },
    isFile(path) {
      return statSync(path, {throwIfNoEntry: false})?.isFile() ?? false;
    },
    manifest(path) {
      inputs?.protect(path);
      return JSON.parse(readFileSync(path, 'utf8')) as unknown;
    },
  });
  if (legacy)
    console.error(
      'Ignoring ts-lit-plugin settings. Rename the entry to ts7-lit-analyzer to migrate.'
    );
  return {file, settings};
}
