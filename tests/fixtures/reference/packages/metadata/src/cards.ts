import {Base} from './base.js';
export class Direct extends Base {}
type Ctor<T> = new (...args: any[]) => T;
class Extra { extra = false; }
const MixedBase: Ctor<Extra> & typeof Base = class extends Base { extra = false; };
export class Mixed extends MixedBase {}
/** @attr appearance - Documented attribute. */
export class Documented extends Base {}
declare global {
  interface HTMLElementTagNameMap {
    'x-direct': Direct;
    'x-mixed': Mixed;
    'x-documented': Documented;
  }
}
customElements.define('x-direct', Direct);
customElements.define('x-mixed', Mixed);
customElements.define('x-documented', Documented);
