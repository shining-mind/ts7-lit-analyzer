import {metadata} from './scenarios/metadata.js';
import {editorConsumers} from './consumers.js';
import {editorNavigation} from './declaration-maps.js';
import {batchScenario} from './batch.js';
import {checkReferenceApps} from '../scenarios/reference-apps.js';
import {prepareReferenceWorkspace} from '../helpers/editor-acceptance.js';
import {withTemporaryProject} from '../project-builder.js';
import {checkCatalogUpdate, prepareCatalog} from '../scenarios/catalog.js';
import {coreMemory, trial} from './trials.js';
import {controls, sustained, memoryMetrics, warmup, cycles} from './memory.js';
import {cliObservations, cliSample, cliScope} from './scenarios/cli.js';
import {editorScenario} from './scenarios/editor.js';
import type {Scenario} from './types.js';

function core(name: string, workload: string): Scenario {
  return {
    name,
    product: 'core',
    workload,
    sample: (index) => trial(name, false, index),
    ...(name !== 'parser' && {observe: () => trial(name, true)}),
  };
}

export const registry: readonly Scenario[] = [
  core('template', 'Counter binding, cold and warm diagnostics and providers'),
  core('edit', 'Apply and remove an unsaved overlay'),
  core('eager', 'Discover four installed package layouts eagerly'),
  core('checker', 'Checker queries, collection and cache reuse'),
  core('lazy', 'Discover four installed package layouts on demand'),
  core('large', '500 component registrations and the Material Web barrel'),
  core('large-edit', 'Registration updates with one and 21 active files'),
  core('large-member', 'Change an imported field in a 500-component graph'),
  {
    ...core(
      'parser',
      'Adjacent comments and false closing tags at three fixed sizes'
    ),
    sizes: [
      {small: 'comment20', large: 'comment80', factor: 4},
      {small: 'raw8000', large: 'raw32000', factor: 4},
    ],
  },
  metadata,
  {
    name: 'memory',
    product: 'core',
    workload: 'Core heap and RSS, native child lifetime and sampled RSS',
    resources: {
      collect: () => coreMemory(controls),
      metrics: (data) => memoryMetrics(controls, data),
    },
  },
  {
    name: 'memory-sustained',
    product: 'core',
    workload:
      'One two-template project, ' +
      warmup +
      ' warm-up and ' +
      cycles +
      ' edit, deletion and recovery cycles',
    resources: {
      collect: () => coreMemory(sustained),
      metrics: (data) => memoryMetrics(sustained, data),
    },
  },
  {
    name: 'cli',
    product: 'cli',
    workload:
      'One selected file with two roots, three roots and a 29-root Material Web project',
    sample: cliSample,
    observe: cliObservations,
  },
  {
    name: 'cli-scope',
    product: 'cli',
    workload: 'One selection with four unselected import variants',
    sample: () => cliScope('latency'),
    observe: () => cliScope('counters'),
  },
  {
    name: 'cli-reference',
    product: 'cli',
    workload:
      'Check full Catalog, Offers and Playground apps before and after a shared card change',
    sample: () =>
      withTemporaryProject(async ({root}) => {
        await prepareReferenceWorkspace(root);
        return checkReferenceApps(root);
      }),
  },
  {
    name: 'cli-catalog',
    product: 'cli',
    workload: 'Two saved Catalog consumers before and after a type change',
    sample: () =>
      withTemporaryProject(async ({root}) => {
        await prepareCatalog(root);
        return checkCatalogUpdate(root);
      }),
  },
  batchScenario('cli'),
  editorScenario(
    'editor',
    'counter',
    'Launch, Problems, providers and fresh literal diagnostics',
    20
  ),
  editorScenario(
    'editor-catalog',
    'catalog',
    'Catalog opening, current completions and a closed dependency replaced on disk',
    10
  ),
  editorScenario(
    'editor-typing',
    'typing',
    'Warm typing, semantic edits, deletion and cancellation',
    10
  ),
  editorScenario(
    'editor-discovery',
    'discovery',
    'Unopened registration, two consumers and an edit',
    1
  ),
  editorConsumers,
  editorNavigation,
  batchScenario('editor'),
];
