import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeTiming} from './hosts.mjs';

const totals = {
  requestCount: 3,
  bytesSent: 15,
  bytesReceived: 30,
  sourceFilesFetched: 2,
  nodesMaterialized: 8,
  roundTripMs: 4,
  serverTimeMs: 1,
  transportOverheadMs: 3,
};
const socket = {pid: 1, transport: 'socket', timing: {enabled: true, totals}};
const spawn = {...socket, transport: 'spawn', serverTiming: {enabled: true}};

test('attributes one dump to its client process and transport', () => {
  assert.deepEqual(
    summarizeTiming([spawn, socket, {...spawn, pid: 3}], 1, 'spawn'),
    totals
  );
  for (const dumps of [
    [],
    [spawn, spawn],
    [socket],
    [{...spawn, timing: {enabled: false}}],
  ]) {
    assert.throws(() => summarizeTiming(dumps, 1, 'spawn'));
  }
});

test('missing server timing never becomes a zero measurement', () => {
  for (const dump of [
    socket,
    {...socket, serverTiming: {enabled: false}},
    {...socket, serverTiming: {enabled: true}, serverTimingError: 'closed'},
  ]) {
    assert.deepEqual(summarizeTiming([dump], 1, 'socket'), {
      ...totals,
      serverTimeMs: null,
      transportOverheadMs: null,
    });
  }
});
