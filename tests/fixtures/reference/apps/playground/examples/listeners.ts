import {html} from 'lit';

declare const handler: Function;
declare const listener: (event: Event) => void;
declare const objectListener: {handleEvent(event: Event): void};

export const listeners = [
  html`<button @click=${handler}></button>`,
  html`<button @click=${listener}></button>`,
  html`<button @click=${objectListener}></button>`,
  html`<button @click=${42}></button>`,
];
