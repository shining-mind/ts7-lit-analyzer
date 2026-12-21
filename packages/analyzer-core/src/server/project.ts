import {isDeepStrictEqual} from 'node:util';
import {isAbsolute} from 'node:path';
import {verifyLocations} from './locations.js';
import type {API, Project} from 'typescript/async';
import {
  readProgramSource,
  suppliedSourceNames,
  countWork,
  type ProjectContext,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {openRegistry} from '../session.js';
import {TemplateAnalysisSessionImpl} from '../template/analysis.js';
import {projectProfile, type ProfileVerification} from './profile.js';
import {RulePolicy} from '../template/rule-engine/policy.js';
import {builtins} from '../template/rules/builtins.js';
import type {ServerProject, ServerProjectInputs} from './types.js';

// The committed context selects the project synchronously, including while its
// predecessor is retiring. Never key evidence by a reusable native project ID.
const inputs = new WeakMap<Project, ServerProjectInputs>();

/** Only exclude an outside source if ordinary config selection and
 * module lookup are both bounded. Existing roots alone cannot rule out
 * the first match of a parent glob or an inherited include. */
function localSelection(project: Project) {
  // TS7 rewrites inherited include/files relative to the owning config.
  const {raw, options, errors} = project.parsedCommandLine;
  if (
    !project.configFileName ||
    !raw ||
    typeof raw !== 'object' ||
    errors?.length ||
    ('extends' in raw && !('include' in raw || 'files' in raw)) ||
    options.paths ||
    options.rootDirs ||
    options.typeRoots ||
    options.moduleSuffixes ||
    ('compilerOptions' in raw &&
      raw.compilerOptions &&
      typeof raw.compilerOptions === 'object' &&
      'baseUrl' in raw.compilerOptions)
  )
    return false;
  const local = (paths: unknown) =>
    Array.isArray(paths) &&
    paths.every(
      (path) =>
        typeof path === 'string' &&
        !isAbsolute(path) &&
        !path.split(/[\\/]/).includes('..') &&
        !path.includes('${')
    );
  return (
    (!('include' in raw) || local(raw.include)) &&
    (!('files' in raw) || local(raw.files))
  );
}

export function projectRoots(project: Project): readonly string[] {
  return inputs.get(project)?.roots ?? project.parsedCommandLine.fileNames;
}

function sameMembership(before: readonly string[], after: readonly string[]) {
  if (before.length !== after.length) return false;
  if (before.every((file, i) => after[i] === file)) return true;
  const remaining = new Set(before);
  return after.every((file) => remaining.delete(file)) && !remaining.size;
}

export async function captureInputs(
  project: Project,
  previous?: Project,
  verification?: ProfileVerification
): Promise<ServerProjectInputs> {
  const cached = inputs.get(project);
  if (cached) return cached;
  const {configFileName, parsedCommandLine: config} = project;
  // Only a continuously observed document edit can carry configuration
  // evidence. A same-name parent or a manifest edit can change the profile.
  const prior = previous && inputs.get(previous);
  const observed =
    prior &&
    previous &&
    prior.configFileName === configFileName &&
    isDeepStrictEqual(config.raw, previous.parsedCommandLine.raw) &&
    isDeepStrictEqual(config.options, previous.parsedCommandLine.options)
      ? prior
      : undefined;
  const parents =
    observed?.extendedConfigs ??
    (configFileName &&
    config.raw &&
    typeof config.raw === 'object' &&
    'extends' in config.raw
      ? (await project.program.getConfigFileNames()).filter(
          (file) => file !== configFileName
        )
      : []);
  const ordered = (paths: readonly string[], before?: readonly string[]) =>
    before && isDeepStrictEqual(paths, before)
      ? before
      : Object.freeze([...paths]);
  const roots = ordered(config.fileNames, prior?.roots);
  const references = ordered(
    (config.projectReferences ?? []).map((ref) => ref.path),
    prior?.references
  );
  const extendedConfigs = ordered(parents, prior?.extendedConfigs);
  const {ruleProfile, configResolutionFiles} =
    observed ?? (await projectProfile(project, extendedConfigs, verification));
  const stable =
    observed &&
    roots === observed.roots &&
    references === observed.references &&
    extendedConfigs === observed.extendedConfigs &&
    configFileName === observed.configFileName;
  const sources = await suppliedSourceNames(project.program);
  // Import order controls discovery precedence. It cannot change which
  // physical paths are watched when the exact membership is unchanged.
  const current =
    stable && sameMembership(observed.sources, sources)
      ? observed
      : Object.freeze({
          sources,
          roots,
          references,
          extendedConfigs,
          ...(ruleProfile && {ruleProfile}),
          ...(configResolutionFiles && {configResolutionFiles}),
          ...(configFileName ? {configFileName} : {}),
        });
  inputs.set(project, current);
  return current;
}

export async function prepareProject(
  client: API<true>,
  context: ProjectContext,
  project: Project,
  scope: readonly string[],
  collectTiming: boolean,
  onRelease: (project: ServerProject) => void
): Promise<ServerProject> {
  const options = project.configFileName
    ? ({mode: 'consumer', configFileName: project.configFileName} as const)
    : ({mode: 'standalone', rootFiles: scope} as const);
  const registry = await openRegistry(
    {
      ...options,
      collectTiming,
      currentDirectory: project.currentDirectory,
      eagerness: 'lazy',
    },
    context
  );

  let last: ServerProjectInputs | undefined;
  let lastProject: Project | undefined;
  let lastSelection: ServerProjectInputs | undefined;
  let localRoots = false;
  let rules: {key: string | undefined; policy: RulePolicy} | undefined;
  const selectPolicy = () => {
    const active = context.supplied?.project;
    const profile = active && inputs.get(active)?.ruleProfile;
    if (!rules || rules.key !== profile?.key)
      rules = {
        key: profile?.key,
        policy: new RulePolicy(builtins, profile ?? {}),
      };
    return rules.policy;
  };
  const session: ServerProject = {
    templates: new TemplateAnalysisSessionImpl(
      registry,
      {},
      builtins,
      selectPolicy
    ),
    current: () => registry.current(),
    inputs() {
      const current = context.supplied?.project;
      const base =
        current && registry.current() ? inputs.get(current) : undefined;
      if (!base || !current) return;
      if (base !== lastSelection) {
        lastSelection = base;
        localRoots = localSelection(current);
      }
      const {
        metadataFiles,
        resolutionFiles: files,
        lookupDirectories: directories,
      } = context.committedResult ?? {};
      const lookupDirectories = localRoots ? directories : undefined;
      const resolutionFiles = files?.length ? files : undefined;
      if (
        current === lastProject &&
        last &&
        last.metadataFiles === metadataFiles &&
        last.lookupDirectories === lookupDirectories &&
        last.resolutionFiles === resolutionFiles
      )
        return last;
      const {observedTransition} = context;
      lastProject = current;
      last = {
        ...base,
        ...(metadataFiles && {metadataFiles}),
        ...(resolutionFiles && {resolutionFiles}),
        ...(lookupDirectories && {lookupDirectories}),
        ...(observedTransition && {observedTransition}),
      };
      return last;
    },
    async verifyLocations(fileName, text, locations, signal) {
      const view = registry.current();
      if (!view) {
        throw new Error('Server project is inactive.');
      }

      return context.read(view, async (access) => {
        countWork('sourceVerification', locations.length);
        const results = await verifyLocations(
          client,
          access.program,
          fileName,
          text,
          locations,
          signal
        );
        access.assertCurrent();
        signal?.throwIfAborted();
        if (registry.current() !== view) {
          throw new DOMException(
            'The registry view was superseded.',
            'AbortError'
          );
        }

        return results;
      });
    },
    async sourceText(fileName) {
      const view = registry.current();
      if (!view) throw new Error('Server project is inactive.');
      return context.read(view, async (access) => {
        const source = await readProgramSource(access.program, fileName);
        access.assertCurrent();
        return source?.text;
      });
    },
    dispose: () => registry.dispose().finally(() => onRelease(session)),
  };
  return session;
}
