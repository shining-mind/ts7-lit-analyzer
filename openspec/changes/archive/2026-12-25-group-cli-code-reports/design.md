# Design

## Context

The current renderer groups all findings by path, loads source before applying quiet mode, then repeats the path and severity per finding. #131 already supplies totals, structured reasons and status. The workspace CLI/editor comparisons and performance scenarios consume list output. The installed consumer also exercises the default report.

## Goals / Non-Goals

Make the terminal report readable with or without ANSI styling, even when incomplete checks outnumber diagnostics. Keep list and Markdown byte-compatible for successfully rendered inputs. Preserve analyzer messages verbatim, including existing coverage wording. Do not add a new format, alter rules or change policy.

## Decisions

- Add a CLI-only `--show-incomplete` flag. In code, summarize nonzero issue counts with the flag as a hint unless details are requested. Give issues a separate label and visual treatment from warnings. Keep details enabled in list and Markdown regardless of the flag to preserve scripts.
- Count distinct diagnostic file names before filtering in code mode. Derive problem and severity totals from the shared outcome. Check counts include completed clean and issue-only files. A file with both severities counts once. Keep the summary at the end, including warning limits, incomplete policy explanations and early-stop context where applicable.
- Build groups only for visible findings. Sort by full file path and the existing range, rule and message ordering. Load one locator per file with visible ranges and build that file's output for all relevant sections before proceeding. This avoids separate file reads per severity, loading hidden findings and retaining all source texts at once. Keep the report intact for other renders.
- Use paths relative to the invocation directory. Keep short paths, elide leading directories of long paths with an explicit ellipsis and retain enough trailing components for uniqueness. Compare across the report, including different severity groups, and fall back to full paths on ambiguity. Preserve actual path names for reads and list/Markdown output. Keep the existing source mapper, caret and inline markers for tabs, non-BMP text, BOM and CRLF.

## Risks / Trade-offs

- A short heading can conceal a duplicate suffix. Test long colliding paths, repeated basenames, mixed severities and a short counterpart.
- Reading hidden files can break an otherwise complete check. Count reads at the formatter boundary and keep a failing visible-range control. Verify coverage-only and combined output through the real executable and offline installation.
- Default code consumers must migrate. Document examples, the new flag and stable list format in the CLI and migration guides.
