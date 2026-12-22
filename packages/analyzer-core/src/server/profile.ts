import {readFileSync, realpathSync, statSync} from 'node:fs';
import {normalize} from 'node:path';
import {settleAll} from '../settle-all.js';
import {ServerSynchronizationError} from './types.js';
import {type ProjectFiles} from '../project-settings/index.js';
import {type ProfileVerification} from './profile-evidence.js';
import type {Project} from 'typescript/async';
import {countWork} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {
  projectSettings,
  ruleProfile,
  templateTagOptions,
} from '../project-settings/index.js';
import {ProfileError} from '../project-settings/config.js';
import type {ServerProjectInputs} from './types.js';

type Evidence = Pick<
  ServerProjectInputs,
  'ruleProfile' | 'configResolutionFiles'
>;
type Config = {text: string} | undefined;
export type {ProfileVerification} from './profile-evidence.js';
const texts = new WeakMap<Project, Map<string, Promise<Config>>>();

// The profile and source validator consult the same file on the same lease.
export function configSource(
  project: Project,
  file: string,
  verification?: ProfileVerification
) {
  let files = texts.get(project);
  if (!files) texts.set(project, (files = new Map()));
  let source = files.get(file);
  if (!source) {
    countWork('configLookups');
    verification?.observe(file);
    source = project.program.getConfigSourceFile(file).then(async (current) => {
      if (!current || !verification) return current;
      const text = await verification.savedText(file, current.text);
      return {text};
    });
    files.set(file, source);
  }
  return source;
}

function identifies(file: string) {
  try {
    return realpathSync.native(file);
  } catch {
    return normalize(file);
  }
}

function profile(settings: Record<string, unknown>, warning?: string) {
  const {strict, rules} = ruleProfile(settings);
  const levels = Object.entries(rules).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const templateTags = templateTagOptions(settings);
  const key = JSON.stringify([strict, levels, warning, templateTags]);
  return Object.freeze({
    strict,
    rules: Object.freeze(rules),
    templateTags,
    key,
    ...(warning && {warning}),
  });
}

/** TS7's normalized options keep plugin names only. Reconstruct the
 * extends edges, using the current program as the sole source of settings. */
export async function projectProfile(
  project: Project,
  parents: readonly string[],
  verification?: ProfileVerification
): Promise<Evidence> {
  const root = project.configFileName;
  if (!root) return {};
  const files = new Map<string, string>();
  const resolution = new Set<string>();
  let ruleProfile;
  await settleAll(
    [...new Set([root, ...parents])].map(async (file) => {
      const source = await configSource(project, file, verification);
      if (source) files.set(normalize(file), source.text);
    })
  );
  try {
    // A package export may use a symlink spelling. Only an unambiguous
    // physical alias of a leased file is eligible to supply its contents.
    let aliases: Map<string, string | undefined> | undefined;
    function config(file: string) {
      const path = normalize(file);
      if (files.has(path)) return {identity: path, text: files.get(path)!};
      if (!aliases) {
        aliases = new Map();
        for (const name of files.keys()) {
          const id = identifies(name);
          aliases.set(id, aliases.has(id) ? undefined : name);
        }
      }
      const identity = aliases.get(identifies(file));
      if (identity === undefined)
        throw new ProfileError('Unverified inherited configuration');
      return {identity, text: files.get(identity)!};
    }
    const host: ProjectFiles = {
      config,
      isFile(path) {
        if (files.has(normalize(path))) return true;
        // Observe unsuccessful candidates as well as package manifests.
        resolution.add(path);
        if (verification) return verification.observe(path);
        countWork('configLookups');
        return statSync(path, {throwIfNoEntry: false})?.isFile() ?? false;
      },
      manifest(path) {
        resolution.add(path);
        verification?.observe(path);
        countWork('configLookups');
        return JSON.parse(readFileSync(path, 'utf8')) as unknown;
      },
    };
    await verification?.confirm(root, host);
    const {settings} = projectSettings(root, host);
    ruleProfile = profile(settings);
  } catch (error) {
    if (error instanceof ServerSynchronizationError) throw error;
    ruleProfile = profile(
      {},
      error instanceof ProfileError
        ? error.reason
        : 'Cannot verify compilerOptions.plugins'
    );
  }
  return {
    ruleProfile,
    ...(resolution.size && {
      configResolutionFiles: Object.freeze([...resolution]),
    }),
  };
}
