import {html} from 'lit';
export {MappedAction, MappedSimple, UnrelatedAction} from '@demo/actions/maps';
export const page = html`
  <x-mapped-action caption="outline"></x-mapped-action>
  <x-mapped-action ></x-mapped-action>
  <x-mapped-simple label="outline"></x-mapped-simple>
  <x-mapped-simple ></x-mapped-simple>
  <x-unrelated-action caption="example"></x-unrelated-action>
  <x-unrelated-action ></x-unrelated-action>
`;
