import type {TaggedTemplateRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import {createRegistrySession} from '../dist/index.js';
export async function extractTemplates(templateSource: string): Promise<{
  records: TaggedTemplateRecord[];
  source: string;
}> {
  const fileName = '/virtual/index.ts';
  const source = [
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;',
    templateSource,
  ].join('\n');
  const session = await createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: source}],
  });

  try {
    return {records: await session.extractTaggedTemplates(fileName), source};
  } finally {
    await session.dispose();
  }
}
