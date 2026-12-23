## 1. Shared semantics

- [x] 1.1 Resolve Lit SVG fragments and retain parser namespaces, names and ranges. Test aliases, integration points and unrelated strings.
- [x] 1.2 Separate DOM targets and SVG attribute data. Verify strict names, writes, collisions, missing DOM and Material Web in the CLI.
- [x] 1.3 Implement contextual suggestions, hover and declaration links. Test partial names, replacement spans and interpolation boundaries.

## 2. Editor and verification

- [x] 2.1 Extend the grammar and verify scopes and providers in the real development host and installed VSIX.
- [x] 2.2 Compare edit performance and work, run repository checks and update parity and user guides with evidence and limitations.

## 3. Independent review

- [x] 3.1 Keep the next delimiter and discard spurious parser attributes on interrupted SVG start tags. Check exact replacements in both template forms and recovery of the HTML sibling.
- [x] 3.2 Use the open element's namespace when completing partial closing names at SVG integration points. Exercise `foreignObject` and `desc`.
- [x] 3.3 Use SVG title context for nested markup features while preserving HTML title text. Check navigation for `tabindex` and `xlink:href`.
- [x] 3.4 Verify that a nested SVG fragment highlights both `path` names without invalid scopes, preserves interpolations in `stroke-opacity` and resumes inline SVG after the fragment.
- [x] 3.5 Document explicit Boolean serialization for SVG attributes. Test `focusable` and `preserveAlpha` and reserve toggle guidance for presence attributes. Verify numeric and enumerated HTML targets separately.
- [x] 3.6 Independent re-review verified tasks 3.4 and 3.5 with direct core probes, the full baseline, the installed VSIX and CLI/VS Code parity. Repeated paired performance checks found no investigation-threshold regression.
