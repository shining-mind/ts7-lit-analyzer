import type {
  MarkupDefinition,
  RegistryView,
  SourceRange,
} from '@ts7-lit-analyzer/analyzer-core';
import type {
  DefinitionSpans,
  MappedLocation,
  ServerProject,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {Position, Range, Uri, type DefinitionLink} from 'vscode';
import {mapPath, sourceOffset} from './declaration-map.js';
import {NavigationFiles, type NavigationInput} from './navigation-files.js';

interface Verified {
  declaration: NavigationInput;
  map: NavigationInput;
  source: NavigationInput;
  link: DefinitionLink;
}

interface Candidate {
  fallback: DefinitionLink;
  declaration?: NavigationInput;
  verified?: Verified;
  key: string;
}

interface Pending {
  candidate: Candidate;
  location: MappedLocation;
  map: NavigationInput;
  source: NavigationInput;
}

const caches = new WeakMap<
  ServerProject,
  {view: WeakRef<RegistryView>; entries: Map<string, Verified>}
>();

function cacheFor(project: ServerProject, view: RegistryView) {
  const existing = caches.get(project);
  if (existing?.view.deref() === view) return existing.entries;
  const entries = new Map<string, Verified>();
  caches.set(project, {view: new WeakRef(view), entries});
  return entries;
}

function position(text: string, offset: number) {
  const lines = text.slice(0, offset).split(/\r\n|[\r\n]/);
  return new Position(lines.length - 1, lines.at(-1)!.length);
}

function link(file: string, text: string, spans: DefinitionSpans) {
  const range = (span: SourceRange) =>
    new Range(position(text, span.start), position(text, span.end));
  return {
    targetUri: Uri.file(file),
    targetRange: range(spans.range),
    targetSelectionRange: range(spans.identifierRange),
  };
}

/** Resolve independently so one broken package cannot suppress its siblings.
 * Only syntax checks for the same physical source are batched together. */
export async function definitionLinks(
  project: ServerProject,
  definition: MarkupDefinition,
  originSelectionRange: Range,
  signal: AbortSignal,
  files = new NavigationFiles()
) {
  const view = project.current();
  if (!view) return;
  const cache = cacheFor(project, view);
  const candidates: Candidate[] = [];
  const sources = new Map<string, string | undefined>();
  const groups = new Map<string, {text: string; pending: Pending[]}>();
  for (const target of [
    definition.target,
    ...(definition.additionalTargets ?? []),
  ]) {
    signal.throwIfAborted();
    const {fileName, range, identifierRange} = target;
    if (
      !identifierRange ||
      identifierRange.start < range.start ||
      identifierRange.end > range.end ||
      identifierRange.end <= identifierRange.start
    )
      continue;
    if (!sources.has(fileName)) {
      sources.set(fileName, await project.sourceText(fileName));
    }
    const text = sources.get(fileName);
    if (text === undefined || range.start < 0 || range.end > text.length)
      continue;
    const fallback = link(fileName, text, {range, identifierRange});
    const key = JSON.stringify([fileName, range, identifierRange]);
    const candidate: Candidate = {fallback, key};
    candidates.push(candidate);
    if (candidates.length > 64) continue;

    try {
      const path = mapPath(fileName, text);
      if (!path) continue;
      const declaration = files.declaration(fileName, text);
      if (!declaration) return;
      candidate.declaration = declaration;
      const roots = files.roots(declaration);
      const map = files.input(path, roots);
      const cached = cache.get(key);
      if (
        cached &&
        files.current(cached.declaration) &&
        cached.map.file === map.file &&
        files.current(cached.map) &&
        files.current(cached.source)
      ) {
        files.input(cached.source.path, roots);
        candidate.verified = cached;
        continue;
      }

      const locate = await files.map(map);
      signal.throwIfAborted();
      const generated = fallback.targetSelectionRange.start;
      const original = locate?.(
        map.file,
        declaration.file,
        generated.line,
        generated.character,
        text.slice(identifierRange.start, identifierRange.end)
      );
      if (!original) continue;
      const source = files.input(original.source, roots);
      let group = groups.get(source.file);
      if (!group) {
        group = {text: await files.read(source), pending: []};
        groups.set(source.file, group);
      }

      const originalOffset = sourceOffset(
        group.text,
        original.line,
        original.column
      );
      if (originalOffset !== undefined) {
        group.pending.push({
          candidate,
          source,
          map,
          location: {fileName, range, identifierRange, originalOffset},
        });
      }
    } catch {
      signal.throwIfAborted();
    }
  }

  for (const [file, {text, pending}] of groups) {
    if (!pending.length) continue;
    signal.throwIfAborted();
    try {
      const spans = await project.verifyLocations(
        file,
        text,
        pending.map((p) => p.location),
        signal
      );
      for (const [index, {candidate, source, map}] of pending.entries()) {
        const result = spans[index];
        if (result && candidate.declaration)
          candidate.verified = {
            declaration: candidate.declaration,
            map,
            source,
            link: link(file, text, result),
          };
      }
    } catch {
      signal.throwIfAborted();
    }
  }

  // Run synchronously after the host's final ownership and version checks.
  return () => {
    if (signal.aborted || project.current() !== view) return;
    files.refreshBuffers();
    const links = new Map<string, DefinitionLink>();
    for (const {fallback, declaration, verified, key} of candidates) {
      if (declaration && !files.current(declaration)) return;
      let target = fallback;
      if (
        verified &&
        files.current(verified.map) &&
        files.current(verified.source)
      ) {
        target = verified.link;
        cache.delete(key);
        cache.set(key, verified);
        if (cache.size > 128) cache.delete(cache.keys().next().value!);
      }

      const identity = JSON.stringify([
        target.targetUri.toString(),
        target.targetSelectionRange,
      ]);
      if (!links.has(identity))
        links.set(identity, {...target, originSelectionRange});
    }

    return links.size ? [...links.values()] : undefined;
  };
}
