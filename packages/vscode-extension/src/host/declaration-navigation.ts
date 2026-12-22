import type {
  MarkupDefinition,
  MarkupDefinitionTarget,
  RegistryView,
  SourceRange,
} from '@ts7-lit-analyzer/analyzer-core';
import type {
  AnalyzerWork,
  DefinitionSpans,
  MappedLocation,
  ServerProject,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {Position, Range, Uri, type DefinitionLink} from 'vscode';
import {type decodeMap, mapPath, sourceOffset} from './declaration-map.js';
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

function mappedTarget(
  locate: NonNullable<ReturnType<typeof decodeMap>>,
  map: string,
  declaration: string,
  text: string,
  target: MarkupDefinitionTarget,
  generated: Position,
  identifier: SourceRange
) {
  function at(position: Position, name = '') {
    return locate(map, declaration, position.line, position.character, name);
  }

  if (locate.hasSegment(generated.line, generated.character)) {
    const start = at(generated, text.slice(identifier.start, identifier.end));
    return start && {start};
  }
  if (!('kind' in target) || target.kind !== 'jsdoc') {
    return;
  }

  // These offsets only identify candidates. Both syntax trees must confirm
  // the exact block and a unique named tag on the same declaration.
  const block = target.commentRange;
  if (
    !block ||
    block.start < 0 ||
    block.start >= target.range.start ||
    block.end <= target.range.end ||
    block.end > text.length
  ) {
    return;
  }
  const start = at(position(text, block.start));
  const end = at(position(text, block.end));
  if (start && end && start.source === end.source) {
    return {start, block, end};
  }
  return;
}

/** Resolve independently so one broken package cannot suppress its siblings.
 * Only syntax checks for the same physical source are batched together. */
export async function definitionLinks(
  project: ServerProject,
  definition: MarkupDefinition,
  originSelectionRange: Range,
  signal: AbortSignal,
  files = new NavigationFiles(),
  work?: AnalyzerWork
) {
  if (work) files.account(work);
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
    if (
      candidates.length > 64 ||
      ('kind' in target && target.kind === 'stylesheet')
    )
      continue;

    try {
      if (work) work.counts.mapLookups = (work.counts.mapLookups ?? 0) + 1;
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
        if (work)
          work.counts.navigationHits = (work.counts.navigationHits ?? 0) + 1;
        candidate.verified = cached;
        continue;
      }

      const locate = await files.map(map);
      signal.throwIfAborted();
      if (!locate) continue;
      const mapped = mappedTarget(
        locate,
        map.file,
        declaration.file,
        text,
        target,
        fallback.targetSelectionRange.start,
        identifierRange
      );
      if (!mapped) continue;
      const original = mapped.start;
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
      if (originalOffset === undefined) continue;
      let documentation: MappedLocation['documentation'];
      if (mapped.block && mapped.end) {
        const {line, column} = mapped.end;
        const originalEnd = sourceOffset(group.text, line, column, true);
        if (originalEnd === undefined || originalEnd <= originalOffset)
          continue;
        documentation = {generated: mapped.block, originalEnd};
      }
      group.pending.push({
        candidate,
        source,
        map,
        location: {
          fileName,
          range,
          identifierRange,
          originalOffset,
          ...(documentation && {documentation}),
        },
      });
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
