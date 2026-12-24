export const actionAttributes: string[];
export const actionVariants: string[];
export const actionExample: string;
export const mapsExample: string;
export function installInheritedStatics(
  modules: string,
  helper: string
): Promise<{base: string; declaration: string; action: string}>;
