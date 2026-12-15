#!/bin/sh

# exec keeps the test runner's PID, signals and exit status. Only hide that PID.
/usr/bin/osascript -l JavaScript - "$$" <<'JXA' &
ObjC.import('AppKit');

function run([pid]) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(pid));
    if (app.isTerminated || app.isHidden) {
      return;
    }

    if (app.isActive && app.bundleIdentifier.js === 'com.microsoft.VSCode') {
      app.hide;
    }

    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.01));
  }
}
JXA

exec "$@"
