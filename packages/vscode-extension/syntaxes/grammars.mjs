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

  return [
    {
      scopeName: 'lit.templates.' + host,
      injectionSelector:
        'L:source.' +
        host +
        ' -comment -string -meta.embedded.block.html.lit -meta.embedded.block.css.lit',
      patterns: [
        template('html', 'text.html.basic'),
        template('css', 'source.css'),
      ],
    },
    {
      scopeName: 'lit.substitutions.' + host,
      injectionSelector:
        'L:meta.embedded.block.html.lit -meta.template.expression, L:meta.embedded.block.css.lit -meta.template.expression',
      patterns: [escaped, expression],
    },
  ];
}
