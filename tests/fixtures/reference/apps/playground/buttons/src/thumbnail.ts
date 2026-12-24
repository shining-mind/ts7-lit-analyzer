import {html} from 'lit';
import {Thumbnail} from '@demo/buttons/thumbnail';
export const element = Thumbnail;
export const view = html`<section>${true ? html`
  <x-thumbnail .src=${"photo.jpg"}
    width="400"
    loading="lazy"></x-thumbnail>
  <x-thumbnail ></x-thumbnail>
  <x-thumbnail .></x-thumbnail>
` : ""}</section>`;
