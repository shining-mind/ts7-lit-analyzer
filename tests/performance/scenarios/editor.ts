import assert from 'node:assert/strict';
import {join, resolve} from 'node:path';
import {isolated, json, launch, timing} from '../hosts.js';
import {checkTyping, type TypingWork} from '../editor-typing.js';
import type {Sample} from '../statistics.js';
import type {Scenario} from '../types.js';

type Report = {
  pid: number;
  samples: Sample;
  memory: unknown;
  vscode: string;
  nativePreview: string;
  sdk: string;
  work?: TypingWork;
};

const root = resolve(import.meta.dirname, '../../..');

export function editorScenario(
  name: string,
  fixture: 'counter' | 'typing' | 'discovery' | 'catalog',
  workload: string,
  repeats: number
): Scenario {
  function run(collect: boolean) {
    assert.ok(
      process.env.NATIVE_PREVIEW_VSIX,
      'Set NATIVE_PREVIEW_VSIX to the pinned Native Preview archive.'
    );
    return isolated((dir) => {
      const file = join(dir, 'report.json');
      launch(
        [
          '--import',
          import.meta.resolve('tsx/esm'),
          join(root, 'tests/performance/editor/benchmark.ts'),
          file,
          String(repeats),
          fixture,
        ],
        root,
        collect ? {...process.env, TS_API_TIMING_DIR: dir} : process.env
      );

      const report = json<Report>(file);
      const client = collect ? timing(dir, report.pid, 'socket') : undefined;
      return {...report, client};
    });
  }

  return {
    name,
    product: 'editor',
    workload,
    sample: () => run(false).samples,
    observe: () => {
      const {client, memory, vscode, nativePreview, sdk, work} = run(true);
      return {
        fixture,
        openFiles: fixture === 'discovery' || fixture === 'catalog' ? 2 : 1,
        debounceMs: 100,
        vscode,
        nativePreview,
        sdk,
        client,
        sharedExtensionHost: memory,
        nativeRssBytes: null,
        ...(work && {work}),
      };
    },
    ...(fixture === 'typing' && {
      verify(samples, {work}) {
        return checkTyping(samples, work as TypingWork, repeats);
      },
    }),
  };
}
