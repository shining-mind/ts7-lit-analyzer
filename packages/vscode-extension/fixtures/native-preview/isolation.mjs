import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import {change, findings, until} from './providers.mjs';

export async function verifyIndependentRequests(
  host,
  a,
  b,
  [first, second],
  baseline
) {
  const connection = host.testing.connection();
  const projects = connection.projects;
  assert.equal(projects.size, 2);
  const aProject = first.serverProject;
  const bProject = second.serverProject;
  assert.ok(aProject && bProject && aProject !== bProject);
  // Check real requests independently of the artificial delivery pause.
  const owner = projects.get(aProject).context;
  await owner.read(aProject.current(), async ({program}) => {
    const [names, snapshot] = await Promise.all([
      program.getSourceFileNames(),
      connection.client.getCurrentLanguageServerSnapshot(),
    ]);
    try {
      assert.ok(names.includes(a.fileName));
      const other = await snapshot.getDefaultProjectForFile(b.fileName);
      assert.ok(other);
      assert.notEqual(other.id, program.getProject().id);
      assert.equal(
        other.id,
        projects.get(bProject).context.supplied.project.id
      );
      const [left, right, files] = await Promise.all([
        program.getSourceFile(a.fileName),
        other.program.getSourceFile(b.fileName),
        program.getSourceFileNames(),
      ]);
      assert.ok(files.includes(a.fileName));
      assert.equal(left.text, a.getText());
      assert.equal(right.text, b.getText());
    } finally {
      await snapshot.dispose();
    }
    assert.ok((await program.getSourceFileNames()).includes(a.fileName));
  });
  const token = new vscode.CancellationTokenSource();
  const live = new vscode.CancellationTokenSource();
  const blocked = Promise.withResolvers();
  const release = Promise.withResolvers();
  const templates = aProject.templates;
  const original = templates.hover;
  const pos = (doc) => doc.positionAt(doc.getText().indexOf('.count') + 2);
  const hover = (doc, source) =>
    host.testing.hover.provideHover(doc, pos(doc), source.token);
  let holding = true;
  let calls = 0;
  let peak = projects.size;
  const set = projects.set;
  projects.set = function (...args) {
    const value = set.apply(this, args);
    peak = Math.max(peak, this.size);
    return value;
  };
  templates.hover = async function (...args) {
    calls++;
    const result = await original.apply(this, args);
    if (calls === 1) {
      assert.equal(result?.typeText, 'number');
      blocked.resolve();
      await release.promise;
    }
    return result;
  };
  let timer;
  function resume() {
    holding = false;
    release.resolve();
  }
  try {
    timer = setTimeout(resume, 8000);
    const pending = hover(a, token);
    await Promise.race([
      blocked.promise,
      Promise.resolve(pending).then(() =>
        assert.fail('expected a native hover')
      ),
    ]);
    token.cancel();
    assert.equal(await pending, undefined);
    assert.ok(holding);
    clearTimeout(timer);
    // Keep an eligible A read queued ahead of B. Only the baseline timer
    // releases the artificial hold before all B operations finish.
    const queued = hover(a, live);
    if (baseline) timer = setTimeout(resume, 800);
    else timer = setTimeout(resume, 8000);
    const start = performance.now();
    const response = await hover(b, live);
    const firstMs = performance.now() - start;
    assert.ok(
      response?.contents.some((item) => item.value?.includes('count: number'))
    );
    const atCompletion = performance.now();
    const list = await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      b.uri,
      b.positionAt(b.getText().lastIndexOf('.co') + 3)
    );
    const completionMs = performance.now() - atCompletion;
    assert.ok(
      list.items.some(
        (item) => item.label === 'count' && item.detail === 'number'
      )
    );
    const previous = second.acceptedRevision;
    const atEdit = performance.now();
    await change(b, "'bad'", "'held'");
    await until(
      'fresh independent diagnostic',
      () =>
        second.acceptedRevision > previous &&
        !second.stale &&
        findings(b).some((item) => item.message.includes('held'))
    );
    const scheduledMs = performance.now() - atEdit;
    assert.equal(holding, !baseline);
    if (!baseline) assert.equal(calls, 1);
    assert.equal(peak, 2);
    console.log(
      'Independent project',
      JSON.stringify({
        baseline,
        firstMs,
        completionMs,
        scheduledMs,
        peak,
        holding,
      })
    );
    resume();
    assert.ok(await queued);
    await change(b, "'held'", "'bad'");
    assert.ok(await b.save());
    await host.orchestration.idle();
    assert.equal(first.serverProject, aProject);
    assert.equal(second.serverProject, bProject);
  } finally {
    clearTimeout(timer);
    resume();
    token.dispose();
    live.dispose();
    templates.hover = original;
    projects.set = set;
  }
}
