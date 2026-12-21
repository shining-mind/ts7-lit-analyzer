## Context

Analyzer core owns binding origin and deterministic ordering. VS Code maps the order to sortText. No CLI, discovery scope or registration policy changes.

## Decisions

Use current member, binding and JSDoc or dispatch evidence already collected for the component. Distinguish overrides, aliases and inherited documentation in the same file. Use the canonical owner of in-program configuration writes, including calls emitted outside the class. Use the effective configuration or confirmed recovery owner for an attribute, falling back to the mapped member. Take the nearest event evidence across documentation and dispatch. Component metadata without inherited evidence stays in the component group. A component binding overrides an equally named platform item. Retain the existing candidate policy including exclusion of default library fields from custom component property collection. Do not fetch extra types or parse source solely to rank results.

Order the three groups by proximity and then alphabetically within each group. Preserve prefix matching, the user's editor settings and all other completion contexts. The core provides the order and the host supplies stable sort keys for binding names, without preselecting an item.

## Verification

Record the current event order and template and editor controls on 8d9aa0e. Check eager and lazy views, the real Extension Development Host and a packaged build. Compare paired template measurements after the change.
