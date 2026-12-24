import {html, render} from 'lit';

let enabled = false;
function draw(): void {
  render(
    html`<h1>Playground</h1>
      <button
        ?data-active=${enabled}
        @click=${() => {
          enabled = !enabled;
          draw();
        }}
      >
        Toggle presence
      </button>
      <p>Attribute present: ${enabled}</p>`,
    document.querySelector('#app')!
  );
}
draw();
