// Adapted from the MIT-licensed injections listed in NOTICE.md.
export function grammars(host) {
  const expression = {include: `source.${host}#template-substitution-element`};
  const escaped = {match: '\\\\.', name: 'constant.character.escape.' + host};
  function template(tag, include) {
    return {
      begin: '(?<![\\w$])((?:[\\w$]+\\.)*' + tag + '\\s*)(`)',
      beginCaptures: {
        1: {name: 'entity.name.function.tagged-template.' + host},
        2: {name: 'punctuation.definition.string.template.begin.' + host},
      },
      end: '`',
      endCaptures: {
        0: {name: 'punctuation.definition.string.template.end.' + host},
      },
      contentName: 'meta.embedded.block.' + tag + '.lit',
      patterns: [
        escaped,
        expression,
        // VS Code's CSS selector rule does not recognize an opening backtick.
        ...(tag === 'css'
          ? [
              {
                begin: '(?<=`)(?=[.#\\w*:\\[])',
                end: '(?=[{`])',
                name: 'meta.selector.css',
                patterns: [
                  expression,
                  {include: 'source.css#selector-innards'},
                ],
              },
            ]
          : []),
        {include},
      ],
    };
  }

  // A nested expression retains every ancestor scope, including the outer
  // Lit block and possibly a quoted HTML attribute. Exclude host strings
  // specifically so that an enclosing HTML quote does not hide a new tag.
  const hostCode = `-comment -string.quoted.single.${host} -string.quoted.double.${host} -string.template -string.regexp`;
  const blocks = [
    'meta.embedded.block.html.lit',
    'meta.embedded.block.svg.lit',
    'meta.embedded.block.css.lit',
  ];
  return [
    {
      scopeName: 'lit.templates.' + host,
      injectionSelector:
        `L:source.${host} -comment -string -meta.embedded.block, ` +
        `L:meta.template.expression.${host} ${hostCode}`,
      patterns: [
        template('html', 'text.html.basic'),
        // The HTML grammar marks standalone SVG children as invalid without an enclosing <svg>.
        template('svg', 'text.xml'),
        template('css', 'source.css'),
      ],
    },
    {
      scopeName: 'lit.substitutions.' + host,
      injectionSelector: blocks
        .flatMap((block) => [
          `L:${block} -meta.template.expression`,
          `L:meta.template.expression.${host} ${block} ${hostCode}`,
        ])
        .join(', '),
      patterns: [escaped, expression],
    },
  ];
}
