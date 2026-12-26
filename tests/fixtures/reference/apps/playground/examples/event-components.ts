/** @fires current - Current event. */
export class DocumentedCard extends HTMLElement {}

export class IncompleteCard extends HTMLElement {}

customElements.define('documented-card', DocumentedCard);
customElements.define('incomplete-card', IncompleteCard);
