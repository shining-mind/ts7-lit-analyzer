export const markup = `<x-counter></x-counter>`;
export const length = markup.length;
const value = 'name';
export const nested = `<x-counter .label=${`Title ${value}`} @hide=${value}></x-counter>`;
export const size = nested.length;
export const nestedTag = `<x-counter .content=${`<b>ok</b>`} @ready=${value}></x-counter>`;
export const labels = [value].map<string>((name) => name).length;
