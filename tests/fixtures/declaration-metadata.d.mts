export interface FixtureOptions {
  manifest?: boolean | object;
  runtime?: boolean;
  count?: number;
  installed?: boolean;
  baseSource?: string;
  declarationMap?: boolean;
  peer?: boolean;
}
export interface ManifestReference {
  name: string;
  module?: string;
  package?: string;
}
export interface ManifestAttribute {
  name: string;
  fieldName?: string;
  inheritedFrom?: ManifestReference;
  description?: string;
}
export interface ManifestMember {
  kind: string;
  name: string;
  description?: string;
  type?: {text: string};
  attribute?: string;
}
export interface ManifestDeclaration {
  kind: string;
  name: string;
  tagName?: string;
  members?: ManifestMember[];
  attributes?: ManifestAttribute[];
  superclass?: ManifestReference;
  events?: {
    name: string;
    description?: string;
    inheritedFrom?: ManifestReference;
  }[];
  cssProperties?: {
    name: string;
    description?: string;
    inheritedFrom?: ManifestReference;
  }[];
  cssParts?: {name: string; description?: string}[];
}
export interface ManifestModule {
  kind: string;
  path: string;
  declarations?: ManifestDeclaration[];
  exports?: {kind: string; name: string; declaration: ManifestReference}[];
}
export interface SampleManifest {
  schemaVersion: string;
  modules: ManifestModule[];
}
export function sampleManifest(name?: string): SampleManifest & {
  modules: [
    ManifestModule & {
      declarations: [
        ManifestDeclaration & {
          members: ManifestMember[];
          attributes: ManifestAttribute[];
        },
        ...ManifestDeclaration[],
      ];
    },
    ...ManifestModule[],
  ];
};
export const base: string;
export const baseSpecifier: string;
export function fixture(
  root: string,
  options?: FixtureOptions
): Promise<string>;
export function bundleBase(js: string): Promise<string>;
export function separateBase(
  pkg: string,
  dependencies: string
): Promise<{target: string; manifest: string; js: string; declaration: string}>;
