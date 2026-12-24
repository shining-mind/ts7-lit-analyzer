import {html} from 'lit';
export const content = html`
  <x-absent></x-absent>
  <button .excess=${1} @mystery=${() => {}}>Reset</button>
`;
