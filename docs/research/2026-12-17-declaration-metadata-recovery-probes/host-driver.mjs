import {tsImport} from 'tsx/esm/api';

export const {run} = await tsImport(
  '../../../tests/editor/metadata-driver.js',
  import.meta.url
);
