// The isolated fixture may install a second copy of the SDK. Resolve the
// transport seam from the same package as server/pipe.js.
export {API} from 'typescript/async';
export {createFileSystemLayer} from 'typescript/fs';
