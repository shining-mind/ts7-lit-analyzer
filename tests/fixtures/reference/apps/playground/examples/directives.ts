import {html, noChange} from 'lit';
import {Directive, directive, type DirectiveResult} from 'lit/directive.js';

class TrackView extends Directive {
  render(): typeof noChange {
    return noChange;
  }
}

const trackView = directive(TrackView);
const opaque: () => DirectiveResult = trackView;
const unknownResult: () => unknown = trackView;

export const cards = html`
  <section ${trackView()}></section>
  <section ${opaque()}></section>
  <section ${unknownResult()}></section>
`;
export const placeholder = html`${unknownResult()}`;
