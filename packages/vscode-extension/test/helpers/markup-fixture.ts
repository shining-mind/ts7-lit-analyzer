import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export const special = [
  ['zzdouble"', 'zzdouble&#34;'],
  ["zzsingle'", 'zzsingle&#39;'],
  ['zzback`', 'zzback&#96;'],
  ['zzexpr${x}', 'zzexpr&#36;{x}'],
  ['zzslash\\', 'zzslash&#92;'],
  ['zzentity&amp;', 'zzentity&amp;amp;'],
  ['zzlines\r\n', 'zzlines&#13;&#10;'],
  ['zzwords two', 'zzwords&#32;two'],
];

export async function markupFixture(root: string) {
  const component = [
    "import {LitElement} from 'lit';",
    "import {property,customElement} from 'lit/decorators.js';",
    "type IconType='search'|'barcode'|'faq'|'back';",
    "type Variant='small'|'large'; type Level=1|2; type Flag=true|false;",
    "enum Size {Small='small', Large='large', Duplicate='large'}",
    'enum Score {Low=1, High=2, Duplicate=2}',
    '/** @event dismissed - Close the card. */',
    'export class BaseCard extends LitElement {',
    '  @property({type:Boolean,attribute:"is-disabled"}) disabled=false;',
    '  public async refresh(){}',
    '}',
    '/**',
    ' * @slot header - Heading',
    ' * @attr {string} [tone=red] - Color',
    ' * @attribute compact - Size',
    ' * @property initialValue - Initial value',
    ' * @fires repeat - First',
    ' * @event repeat - Second',
    ' * @fires {DefinitelyWrong} click - Custom click',
    ' * @fires {DefinitelyWrong} chosen - Selection',
    ' */',
    "@customElement('x-card')",
    'export class Card extends BaseCard {',
    '  notify(){',
    '    this.dispatchEvent(new MouseEvent("click"));',
    '    this.dispatchEvent(new CustomEvent<number>("rated",{detail:1}));',
    '  }',
    '  /** Display 😀 [unsafe](command:danger) */',
    '  @property({attribute:"display-name"})',
    '  displayName?: string;',
    '  @property({attribute:false}) icons: IconType[]=[];',
    '  @property({type:String}) plain:"small"|"large"="small";',
    '  @property({type:String}) alias:Variant="large";',
    '  @property({type:String}) wrong:Level=1;',
    '  @property({type:Boolean}) offOnly:false=false;',
    '  @property({type:Number}) rank:1|10=1;',
    '  @property({type:Number}) level:Level=1;',
    '  @property({type:Number}) amount:1|2=1;',
    '  @property({type:Number}) score:Score=Score.Low;',
    '  @property({type:String}) size:Size=Size.Small;',
    '  @property({type:Boolean}) enabled:true|false=true;',
    '  @property({type:Boolean}) flag:Flag=false;',
    '  @property({converter:value=>value}) opaque:"yes"|"no"="yes";',
    '  @property({type:String}) label!: ' +
      [...special.map(([value]) => value), '', '\0']
        .map((value) => JSON.stringify(value))
        .join('|') +
      ';',
    '}',
    '/**',
    ' * @fires {CustomEvent<void>} position-updated - Position changed.',
    ' * @slot trigger - Activates the popover.',
    ' * @fires item_updated - An item changed.',
    ' * @fires item.selected - An item was selected.',
    ' */',
    'export class PopoverBase extends LitElement {',
    '  @property({type:Boolean}) arrow=false;',
    '  @property({type:Boolean}) modeless=false;',
    '  @property({attribute:"_item_count"}) itemCount=0;',
    '  @property({attribute:"élément"}) element="";',
    '  @property({type:String}) trigger:"manual"|"click"|"hover"="manual";',
    '  @property({type:String}) placement="bottom";',
    '  @property({attribute:false}) open=false;',
    '}',
    "@customElement('x-popover')",
    'export class Popover extends PopoverBase {}',
  ].join('\r\n');
  await writeFile(join(root, 'card.ts'), component);
  const templates = [
    '<x-card .icons=${[]} display-name="x" ?is-disabled=${true} @click=${fn} .refresh=${fn}><span slot="he"></span></x-card>',
    '<x-card .displayName=${3}></x-card>',
    '<button ?disabled=${true} @click=${fn}></button><div class="card" draggable="fa"></div>',
    'edit <x-card .disp .icons=${[]} @chosen=${fn}></x-card>',
    '<x-card @rated=${fn}></x-card>',
    '<x-card @dismissed=${fn} @repeat=${fn} tone="red" ?compact=${true} .initialValue=${1}><span slot="header"></span></x-card>',
    '<x-card displ></x-card><x-card ?is-d></x-card><x-card @cho></x-card>',
    '<x-card level="" amount="" score="" size="sm" enabled="" flag="" opaque=""></x-card>',
    'auto <x-popover></x-popover>',
    'line <x-popover\n  ></x-popover>',
    'body <x-popover> </x-popover>',
    'number <x-card level></x-card>',
    'prefix <x-card rank></x-card>',
    'assign <x-popover trigger\n  placement="bottom"></x-popover>',
    'boolean <x-popover trigger\n  modeless></x-popover>',
    'children <x-popover>${fn}<slot slot></slot><span slot></span></x-popover>',
    'value <x-popover title=" "></x-popover>',
    'duplicate <x-popover arrow ></x-popover>',
    'toggle <x-popover ?arrow=${true} ></x-popover>',
    'expression <x-popover .open=${ fn}></x-popover>',
    'priority <x-card @></x-card><x-card @abor></x-card>',
    'unfinished <x-ca',
    'opening <\n  <x-card></x-card>',
    '<div>inside <   </div>',
    'ending <',
    'rapid \n  ${fn} ',

    '<x-card label="zz\nlines"></x-card>',
    '<x-card ?enabled=${true}></x-card>',
    '<x-card plain="" alias="" wrong="" offonly=""></x-card>',
    '<x-card enabled="tr" flag="tr"></x-card>',
    ...special
      .slice(0, -1)
      .flatMap(([value]) =>
        ['"', "'"].map(
          (q) =>
            '<x-card label=' +
            q +
            value.match(/^[a-z]+/)![0] +
            q +
            ' .icons=${[]}></x-card>'
        )
      ),
    '<x-card label=zzwords></x-card>',
  ];
  await writeFile(
    join(root, 'markup.ts'),
    [
      "import {html,svg} from 'lit';",
      'const fn=()=>{};',
      ...templates.map((text) => 'html`😀' + text + '`;'),
      'html`<svg viewBox="0 0 1 1"><circle cx="2"/></svg>`;',
      'svg`<linearGra`;',
      'html`edit svg <svg viewB`;',
    ].join('\n')
  );
}
