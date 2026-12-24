/** Writes the multi-root workspace before the Extension Development Host starts. */
export function writeOrchestrationWorkspace(
  write: (path: string, contents: string) => unknown
) {
  const files: Record<string, string> = {
    'orchestration.code-workspace':
      '{\n  "folders": [\n    {"name": "app", "path": "app"},\n    {"name": "lib", "path": "lib"},\n    {"name": "second", "path": "second"},\n    {"name": "inferred", "path": "inferred"},\n  ],\n  "settings": {\n    "typescript.enablePromptUseWorkspaceTsdk": false,\n    "files.autoSave": "off",\n  },\n}\n',
    'app/tsconfig.json':
      '{\n  "compilerOptions": {\n    "strict": true,\n    "target": "esnext",\n    "module": "nodenext",\n    "moduleResolution": "nodenext"\n  },\n  "files": ["./index.ts"],\n  "references": [{"path": "../lib"}]\n}\n',
    'app/index.ts': "export {CounterElement} from '../lib/dist/counter.js';\n",
    'second/tsconfig.json':
      '{\n  "compilerOptions": {\n    "strict": true,\n    "target": "esnext",\n    "module": "nodenext",\n    "moduleResolution": "nodenext"\n  },\n  "files": ["./index.ts"]\n}\n',
    'second/index.ts':
      "export class SecondElement extends HTMLElement {\n  value = 'second';\n}\n\ncustomElements.define('x-second', SecondElement);\n",
    'inferred/index.ts':
      "export class InferredElement extends HTMLElement {\n  enabled = true;\n}\n\ncustomElements.define('x-inferred', InferredElement);\n",
    'inferred/startup.ts':
      "export const markup = `<x-counter></x-counter>`;\nexport const length = markup.length;\nconst value = 'name';\nexport const nested = `<x-counter .label=${`Title ${value}`} @hide=${value}></x-counter>`;\nexport const size = nested.length;\nexport const nestedTag = `<x-counter .content=${`<b>ok</b>`} @ready=${value}></x-counter>`;\nexport const labels = [value].map<string>((name) => name).length;\n",
    'lib/tsconfig.json':
      '{\n  "compilerOptions": {\n    "composite": true,\n    "declaration": true,\n    "rootDir": "./src",\n    "outDir": "./dist",\n    "strict": true,\n    "target": "esnext",\n    "module": "nodenext",\n    "moduleResolution": "nodenext"\n  },\n  "files": ["./src/counter.ts"]\n}\n',
    'lib/src/counter.ts':
      "export class CounterElement extends HTMLElement {\n  count: number = 0;\n}\n\ncustomElements.define('x-counter', CounterElement);\n",
  };
  for (const [path, contents] of Object.entries(files)) {
    write(path, contents);
  }
}
