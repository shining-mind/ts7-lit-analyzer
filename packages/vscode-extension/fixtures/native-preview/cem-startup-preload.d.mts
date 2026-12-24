export function preloadManifest(
  packageDirectory: string,
  mode: 'early' | 'css'
): {
  components: Map<string, Set<string>>;
  variables: Set<string>;
  work: {reads: number; bytes: number; parses: number};
};
