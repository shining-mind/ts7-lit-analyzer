export const appearances: string[];
export const buttonExample: string;
export const thumbnailExample: string;
export interface BundledMixinPaths {
  base: string;
  barrel: string;
  button: string;
  declaration: string;
  mixin: string;
  thumbnail: string;
  thumbnailDeclaration: string;
}
export function bundledMixinFiles(modules?: string): {
  files: Map<string, string>;
  paths: BundledMixinPaths;
};
export function installBundledMixin(
  modules: string,
  helper: string
): Promise<BundledMixinPaths>;
