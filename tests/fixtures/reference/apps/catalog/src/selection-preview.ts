import {html} from 'lit';
import './register.js';

const model = {selectedCountForPreview: 1};
html`<x-counter .count=${model.selectedCountForPreview}></x-counter>`;
html`<x-counter .count=${1}></x-counter>`;
html``;
