import {html} from 'lit';
import './event-components.js';

declare const listener: () => void;

export const events = html`
  <documented-card @current=${listener} @missing=${listener}></documented-card>
  <incomplete-card @unknown=${listener}></incomplete-card>
`;
