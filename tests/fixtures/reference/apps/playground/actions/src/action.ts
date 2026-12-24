import {html} from 'lit';
import {Action} from '@demo/actions';
import {SimpleAction} from '@demo/actions/simple';
export {Action, SimpleAction};
export const page = html`
  <x-action variant="outline" shape="round"></x-action>
  <x-action .variant=${"flat"}></x-action>
  <x-action ></x-action>
  <x-action ?></x-action>
  <x-action sha></x-action>
  <x-action variant=""></x-action>
  <x-action shape=""></x-action>
  <x-action size=""></x-action>
  <x-simple-action variant="outline"></x-simple-action>
  <x-simple-action ></x-simple-action>
`;
