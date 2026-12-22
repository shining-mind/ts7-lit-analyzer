import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const modes = ['ts7', 'legacy', 'strict'];

if (import.meta.main) compare(join(import.meta.dirname, '.test-projects'));

export function compare(workspace) {
  const read = (file) => readFileSync(join(workspace, file), 'utf8');
  const json = (file) => JSON.parse(read(file));
  const output = (file, text) =>
    writeFileSync(join(workspace, 'out', file), text + '\n');

  function reports(project) {
    return Object.fromEntries(
      modes.map((mode) => {
        const base = `out/${project}-${mode}`;
        const markdown = read(base + '.md');
        const rows =
          mode === 'ts7' ? parseTs7(markdown) : parseLegacy(markdown);
        const exit = json(base + '.json').exit;
        assert.equal(
          exit,
          rows.some(isError) ? 1 : 0,
          `Unexpected exit code for ${base}`
        );
        return [mode, rows];
      })
    );
  }

  const cases = json('cases.json');
  const consumer = reports('consumer');
  matchConsumer(cases, consumer, read('consumer/src/bindings.ts'));
  checkControls(cases, reports('valid'), true);
  checkControls(cases, reports('invalid'), false);

  const mutations = json('mutations.json');
  const dynamic = json('dynamic.json');
  const mutated = reports('mutated');
  matchMutations(mutations, mutated);
  matchMutations(dynamic, reports('dynamic'));

  const summary = [
    ...consumerSummary(cases, json('tags.json')),
    ...librarySummary(
      mutations,
      dynamic,
      reports('production'),
      mutated,
      reports('library')
    ),
    ...controlSummary(reports('readonly'), reports('focus')),
  ].join('\n');

  output('results.json', JSON.stringify(cases, null, 2));
  output('mutation-results.json', JSON.stringify(mutations, null, 2));
  output('dynamic-results.json', JSON.stringify(dynamic, null, 2));
  output('summary.txt', summary);
  console.log(
    summary
      .split('\n')
      .filter((line) => !line.includes(' missed — '))
      .join('\n')
  );
  console.log('Full breakdown in .test-projects/out/summary.txt');
}

// Parse each CLI's Markdown and verify that no diagnostic rows were lost.

function parseTs7(markdown) {
  const rows = [];
  const pattern =
    /^\| (.*?) \| (\d+):(\d+)–\d+:\d+ \| (issue|warning|error) \| (\S+) \| (.*) \|$/;
  for (const text of markdown.split(/\r?\n/)) {
    const match = pattern.exec(text);
    if (!match) continue;
    const [, file, line, col, severity, rule, message] = match;
    rows.push({
      file,
      line: Number(line),
      col: Number(col),
      severity,
      rule,
      message,
    });
  }

  const totals = markdown.match(
    /^Checked .*?\. (\d+) errors?\.(?: (\d+) warnings?\.)?$/m
  );
  const issues = markdown.match(/^## Incomplete coverage — (\d+)/m);
  assert.ok(totals, 'Missing TS7 summary');
  assert.equal(
    rows.filter(isError).length,
    Number(totals[1]),
    'TS7 error count'
  );
  assert.equal(
    rows.filter((row) => row.severity === 'warning').length,
    Number(totals[2] ?? 0),
    'TS7 warning count'
  );
  assert.equal(
    rows.filter((row) => row.severity === 'issue').length,
    Number(issues?.[1] ?? 0),
    'TS7 issue count'
  );
  return rows;
}

function parseLegacy(markdown) {
  const rows = [];
  let file;
  const pattern =
    /^\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(`error`|warning)\s*\|\s*(\S+)\s*\|\s*(.*?)\s*\|$/;
  for (const text of markdown.split(/\r?\n/)) {
    if (text.startsWith('## ./')) file = text.slice(5);
    const match = pattern.exec(text);
    if (!match) continue;
    assert.ok(file, 'Missing legacy file heading');
    const [, line, col, type, rule, message] = match;
    const severity = type === 'warning' ? 'warning' : 'error';
    rows.push({
      file,
      line: Number(line),
      col: Number(col),
      severity,
      rule,
      message,
    });
  }

  const totals = markdown
    .trimEnd()
    .split('\n')
    .at(-1)
    .match(/\d+/g)
    ?.map(Number);
  assert.equal(totals?.length, 5, 'Missing legacy summary');
  const [, , problems, errors, warnings] = totals;
  assert.equal(rows.length, problems, 'Legacy diagnostic count');
  assert.equal(rows.filter(isError).length, errors, 'Legacy error count');
  assert.equal(problems - errors, warnings, 'Legacy warning count');
  return rows;
}

// Only an error with the expected rule at the binding name counts as a hit.

function isError(row) {
  return row.severity === 'error';
}

function expectedRule(kind) {
  return kind === 'event' || kind === 'event-listener'
    ? 'no-noncallable-event-binding'
    : 'no-incompatible-type-binding';
}

function hit(example, mode) {
  return (
    example[mode]?.some(
      ([severity, rule]) =>
        severity === 'error' && rule === expectedRule(example.kind)
    ) ?? false
  );
}

function matchConsumer(cases, reports, source) {
  const lines = source.split('\n');
  const byLine = new Map(cases.map((example) => [example.line, example]));
  assert.equal(byLine.size, cases.length);

  for (const mode of modes) {
    for (const {file, line, col, severity, rule} of reports[mode]) {
      const example = byLine.get(line);
      assert.ok(example, `Unexpected ${mode} diagnostic on line ${line}`);
      assert.equal(file, 'src/bindings.ts');
      // Both CLIs point to the name after the Lit modifier, using one-based columns.
      const offset = lines[line - 1].indexOf(example.key + '=');
      assert.ok(offset >= 0);
      assert.equal(col, offset + 2, `${mode} column on line ${line}`);
      (example[mode] ??= []).push([severity, rule]);
      if (example.valid)
        assert.notEqual(severity, 'error', `False positive on line ${line}`);
    }
  }

  for (const example of cases) {
    assert.equal(
      hit(example, 'legacy'),
      hit(example, 'strict'),
      `Strict mode changed line ${example.line}`
    );
  }
}

function checkControls(cases, reports, valid) {
  const subset = cases.filter((example) => example.valid === valid);
  for (const mode of modes) {
    const expected = subset.flatMap((example) => example[mode] ?? []);
    const actual = reports[mode].map((row) => [row.severity, row.rule]);
    assert.deepEqual(actual.sort(), expected.sort(), `${mode} split controls`);
    assert.equal(reports[mode].some(isError), !valid);
  }
}

function location({file, line, col}) {
  return `${file}:${line}:${col}`;
}

function matchMutations(mutations, reports) {
  for (const mode of modes) {
    const errors = new Set(
      reports[mode].filter(isError).map((row) => location(row) + ' ' + row.rule)
    );
    for (const mutation of mutations) {
      mutation[mode] = errors.has(
        location(mutation) + ' ' + expectedRule(mutation.kind)
      );
    }
  }
}

// Summaries follow the two tables in the research note.

function coverage(label, rows, detected) {
  const counts = modes.map((mode) => {
    const found = rows.filter((row) => detected(row, mode)).length;
    return `${mode} ${found}/${rows.length}`;
  });

  return [label.padEnd(30), ...counts].join('  ');
}

function counts(rows, key) {
  const groups = Object.groupBy(rows, key);
  return (
    Object.entries(groups)
      .map(([name, group]) => `${name} ${group.length}`)
      .join(', ') || 'none'
  );
}

function consumerSummary(cases, entries) {
  const bad = cases.filter((example) => !example.valid);
  const labs = new Set(
    entries
      .filter((entry) => entry.path.startsWith('labs/'))
      .map((entry) => entry.tag)
  );
  const groups = {
    'Manifest properties': (row) => row.kind === 'property' && !row.extra,
    'Additional Material properties': (row) =>
      row.kind === 'property' && row.extra && row.key !== '.popover',
    'Boolean attributes': (row) => row.kind === 'boolean',
    'Click handlers': (row) => row.kind === 'event',
    'Material and click': (row) => row.key !== '.popover',
    'Inherited popover': (row) => row.key === '.popover',
    'All consumer cases': () => true,
    Main: (row) => !labs.has(row.tag),
    Labs: (row) => labs.has(row.tag),
  };

  const summary = ['', 'Consumer bindings'];
  for (const [label, select] of Object.entries(groups)) {
    summary.push(coverage(label, bad.filter(select), hit));
  }

  summary.push(`${cases.length - bad.length} valid controls, zero errors`);
  for (const mode of modes) {
    for (const valid of [true, false]) {
      const rows = cases
        .filter((example) => example.valid === valid)
        .flatMap((example) => example[mode] ?? []);
      summary.push(
        `${mode} ${valid ? 'valid' : 'invalid'} — ${counts(rows, ([severity]) => severity)}`
      );
    }

    const missed = bad.filter((example) => !hit(example, mode));
    summary.push(`${mode} missed — ${counts(missed, (row) => row.key)}`);
  }

  return summary;
}

function librarySummary(mutations, dynamic, production, mutated, library) {
  const custom = mutations.filter((row) => row.tag.startsWith('md-'));
  const native = mutations.filter((row) => !row.tag.startsWith('md-'));
  const groups = {
    'Material tags': custom,
    'Native listeners': native.filter((row) => row.kind === 'event-listener'),
    'Native properties': native.filter((row) => row.kind === 'property'),
    'Native boolean attributes': native.filter(
      (row) => row.kind === 'boolean-attribute'
    ),
    'Interpolated tags': dynamic,
    'All library positions': [...mutations, ...dynamic],
  };

  const summary = ['', 'Library mutations'];
  for (const [label, rows] of Object.entries(groups)) {
    summary.push(coverage(label, rows, (row, mode) => row[mode]));
  }

  for (const mode of modes) {
    const misses = groups['All library positions'].filter((row) => !row[mode]);
    summary.push(`${mode} missed — ${counts(misses, (row) => row.tag)}`);
    const before = new Map(
      production[mode]
        .filter(isError)
        .map((row) => [location(row), row.message])
    );
    const after = new Map(
      mutated[mode].filter(isError).map((row) => [location(row), row.message])
    );
    for (const mutation of mutations) {
      const key = location(mutation);
      if (before.has(key))
        summary.push(
          `${mode} prior error at ${key} — ${before.get(key)} → ${after.get(key) ?? 'cleared'}`
        );
    }
  }

  for (const [name, reports] of Object.entries({production, library})) {
    summary.push('', `Unmodified ${name}`);
    for (const mode of modes) {
      summary.push(
        `${mode} — ${counts(reports[mode], (row) => row.severity + ' ' + row.rule)}`
      );
    }

    const unsupported = new Set(
      reports.ts7
        .filter((row) => row.rule === 'unsupported-attribute-binding')
        .map(location)
    );
    const errors = reports.legacy.filter(isError);
    const overlap = errors.filter((row) =>
      unsupported.has(location(row))
    ).length;
    const symbols = errors.filter((row) =>
      row.message.includes('Symbol(')
    ).length;
    summary.push(
      `${overlap} legacy errors on unsupported attributes, ${symbols} mentioning Symbol`
    );
  }

  return summary;
}

function controlSummary(readonly, focus) {
  const summary = ['', 'Text field controls'];
  for (const mode of modes) {
    for (const [label, rows] of [
      ['?readonly', readonly[mode]],
      ['?readOnly and .readOnly', focus[mode]],
    ]) {
      summary.push(
        `${mode} ${label} — ${counts(rows, (row) => row.severity + ' ' + row.rule)}`
      );
    }
  }

  return summary;
}
