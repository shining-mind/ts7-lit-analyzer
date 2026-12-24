import {html} from 'lit';
import {Button} from '@demo/buttons';
export const element = Button;
export const example = html`
  <x-button rounding="big" appearance="outline"></x-button>
  <x-button .appearance=${"primary"}></x-button>
  <x-button ></x-button>
  <x-button ?></x-button>
  <x-button appearance=""></x-button>
`;
