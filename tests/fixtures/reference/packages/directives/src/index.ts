import {Directive, directive, type PartInfo, PartType} from 'lit/directive.js';

class PriceDirective extends Directive {
  constructor(part: PartInfo) {
    super(part);
    if (part.type !== PartType.CHILD) {
      throw new Error('price must be used in a child expression');
    }
  }

  render(value: number): string {
    return `$${value.toFixed(2)}`;
  }
}

export const price = directive(PriceDirective);
