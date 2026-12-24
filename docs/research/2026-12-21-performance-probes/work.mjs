import {tsImport} from 'tsx/esm/api';

export const {acceptedEdits, editCount, verifyTypingTrace} = await tsImport(
  '../../../tests/performance/work.js',
  import.meta.url
);
