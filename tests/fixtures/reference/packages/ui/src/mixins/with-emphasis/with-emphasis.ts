import type {ActionBase} from '../../abstract/action-base/action-base.js';

export function WithEmphasis(Base: typeof ActionBase): typeof ActionBase {
  class EmphasizedAction extends Base {
    static override properties = {
      emphasized: {type: Boolean, attribute: 'is-emphasized'},
    };
    emphasized = false;
  }
  return EmphasizedAction;
}
