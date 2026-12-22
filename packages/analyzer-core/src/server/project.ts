import {forEnrichment} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {LazyRegistrySession} from '../session.js';
import {cssComponentIds, cssParts} from '../template/css-metadata.js';
import {cssSelectors} from '../template/css-selectors.js';
import {isDeepStrictEqual} from 'node:util';
import {isAbsolute} from 'node:path';
import {verifyLocations} from './locations.js';
import type {API, Project} from 'typescript/async';
import {
  readProgramSource,
  suppliedSourceNames,
  countWork,
  type ProjectContext,
  type SuppliedProgram,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {openRegistry} from '../session.js';
import {TemplateLanguages} from '../template/language.js';
import {TemplateAnalysisSessionImpl} from '../template/analysis.js';
import {projectProfile, type ProfileVerification} from './profile.js';
import {RulePolicy} from '../template/rule-engine/policy.js';
import {builtins} from '../template/rules/builtins.js';
import type {
  ServerProject,
  ServerProjectInputs,
  ServerProjectOptions,
} from './types.js';
import {StartupDocumentation} from './startup-documentation.js';

// The committed context selects the project synchronously, including while its
// predecessor is retiring. Never key evidence by a reusable native project ID.
const inputs = new WeakMap<Project, ServerProjectInputs>();
type ManifestPreload = NonNullable<ServerProjectOptions['preloadManifests']>;

/** Attach candidates to the existing registry lifetime without changing its
 * semantic generation. Only a committed program can supply verified prose. */
export const prepareManifestRefresh = new WeakMap<
  ServerProject,
  (
    acquired: SuppliedProgram,
    preload: ManifestPreload | undefined,
    predecessor: SuppliedProgram | undefined,
    reuseRoutes: boolean
  ) => void
>();

function mergePaths(
  base: readonly string[] | undefined,
  extra: readonly string[] | undefined,
  previous: readonly string[] | undefined
) {
  if (!extra?.length) return base;
  const paths = [...new Set([...(base ?? []), ...extra])];
  if (
    previous?.length === paths.length &&
    paths.every((path, i) => path === previous[i])
  )
    return previous;
  return paths;
}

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
  onRelease: (project: ServerProject) => void | Promise<void>,
  preload?: ServerProjectOptions['preloadManifests']
): Promise<ServerProject> {
  const options = project.configFileName
    ? ({mode: 'consumer', configFileName: project.configFileName} as const)
    : ({mode: 'standalone', rootFiles: scope} as const);
  const acquired = context.supplied;
  const documentation = new WeakMap<Project, StartupDocumentation>();
  const pending = new Set<StartupDocumentation>();
  function prepareDocumentation(
    candidate: SuppliedProgram,
    source: ManifestPreload,
    initial: boolean,
    predecessor?: SuppliedProgram,
    reuseRoutes?: boolean
  ) {
    const previous = predecessor && documentation.get(predecessor.project);
    const base = inputs.get(candidate.project);
    const files = new Map(
      candidate.scope.flatMap((file) => {
        const workspace = source.files.get(file);
        return workspace ? [[file, workspace] as const] : [];
      })
    );
    if (!base || !files.size) return;
    const startup = new StartupDocumentation({
      acquired: candidate,
      languages: new TemplateLanguages(base.ruleProfile?.templateTags ?? {}),
      files,
      ...(previous && {previous}),
      ...(reuseRoutes && {reuseRoutes}),
      active: () => {
        const lease = context.supplied;
        return (
          lease?.snapshot === candidate.snapshot &&
          lease.project === candidate.project
        );
      },
      beforeDiscovery: () => initial && !context.committedResult,
      announce: (observed) => source.observe({...base, ...observed}),
    });
    documentation.set(candidate.project, startup);
    pending.add(startup);
    return startup;
  }
  const first =
    preload && acquired && prepareDocumentation(acquired, preload, true);
  let registry;
  try {
    if (first) preload.ready(first.query.bind(first));
    registry = await openRegistry(
      {
        ...options,
        collectTiming,
        currentDirectory: project.currentDirectory,
        eagerness: 'lazy',
      },
      context,
      async () => {
        await Promise.all([...pending].map((item) => item.dispose()));
      }
    );
  } catch (error) {
    await first?.dispose();
    throw error;
  }
  let last: ServerProjectInputs | undefined;
  let lastStartup: ReturnType<StartupDocumentation['watched']>;
  let lastMetadata: readonly string[] | undefined;
  let lastResolutions: readonly string[] | undefined;
  let lastProject: Project | undefined;
  let lastSelection: ServerProjectInputs | undefined;
  let localRoots = false;
  let rules:
    | {
        key: string | undefined;
        policy: RulePolicy;
        languages: TemplateLanguages;
      }
    | undefined;
  const selectProfile = () => {
    const active = context.supplied?.project;
    const profile = active && inputs.get(active)?.ruleProfile;
    if (!rules || rules.key !== profile?.key)
      rules = {
        key: profile?.key,
        policy: new RulePolicy(builtins, profile ?? {}),
        languages: new TemplateLanguages(profile?.templateTags ?? {}),
      };
    return rules;
  };
  let disposal: Promise<void> | undefined;
  const session: ServerProject = {
    templates: new TemplateAnalysisSessionImpl(
      registry,
      {},
      builtins,
      () => selectProfile().policy,
      (file) => {
        const active = context.supplied?.project;
        return active && documentation.get(active)?.forFile(active, file);
      },
      () => selectProfile().languages
    ),
    async stylesheetParts(text, language, offset, signal) {
      signal.throwIfAborted();
      const initial = registry.current();
      if (!initial) throw new Error('Stylesheet project is inactive.');
      const selectors = cssSelectors(text, language);
      const level = selectProfile().policy.active.find(
        ({id}) => id === 'no-invalid-css'
      )?.severity;
      if (!level && offset === undefined)
        return {severity: level, completions: [], findings: []};
      const requested =
        offset === undefined
          ? selectors
          : {
              ...selectors,
              parts: selectors.parts.filter(
                ({range}) => range.start <= offset && offset <= range.end
              ),
            };
      const ids = cssComponentIds(initial, requested, true);
      const view = ids.length
        ? await (registry as LazyRegistrySession).enrich(
            ids,
            forEnrichment(initial.generation, {signal})
          )
        : initial;
      signal.throwIfAborted();
      if (
        registry.current() !== view ||
        view.snapshotId !== initial.snapshotId
      ) {
        throw new DOMException(
          'The stylesheet feature was superseded.',
          'AbortError'
        );
      }
      return {...cssParts(requested, view, offset), severity: level};
    },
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
      const observed = documentation.get(current)?.watched(current);
      if (
        current === lastProject &&
        last &&
        lastMetadata === metadataFiles &&
        last.lookupDirectories === lookupDirectories &&
        lastResolutions === resolutionFiles &&
        lastStartup === observed
      )
        return last;
      const {observedTransition} = context;
      lastProject = current;
      lastStartup = observed;
      lastMetadata = metadataFiles;
      lastResolutions = resolutionFiles;
      const observedMetadata = mergePaths(
        metadataFiles,
        observed?.metadataFiles,
        last?.metadataFiles
      );
      const observedResolutions = mergePaths(
        resolutionFiles,
        observed?.resolutionFiles,
        last?.resolutionFiles
      );
      last = {
        ...base,
        ...(observedMetadata && {metadataFiles: observedMetadata}),
        ...(observedResolutions && {resolutionFiles: observedResolutions}),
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
    dispose() {
      prepareManifestRefresh.delete(session);
      return (disposal ??= registry
        .dispose()
        .finally(() => onRelease(session)));
    },
  };
  prepareManifestRefresh.set(
    session,
    (candidate, source, predecessor, reuseRoutes) => {
      const previous = predecessor && documentation.get(predecessor.project);
      const startup =
        source &&
        !(reuseRoutes && (!previous || previous.hasNoManifest())) &&
        prepareDocumentation(
          candidate,
          source,
          false,
          predecessor,
          reuseRoutes
        );
      if (!previous) return;
      void (startup ? startup.settled() : Promise.resolve())
        .then(() => previous.dispose())
        .then(() => pending.delete(previous));
    }
  );
  return session;
}
