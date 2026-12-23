/** SVG attributes describe serialized text, including lengths with units and lists.
 * A similarly named DOM member may instead expose a readonly animated object.
 */
const common =
  `id class style lang tabindex role slot part focusable xmlns xmlns:xlink xml:lang xml:space xml:base
  alignment-baseline baseline-shift clip clip-path clip-rule color color-interpolation color-interpolation-filters
  color-rendering cursor direction display dominant-baseline fill fill-opacity fill-rule filter flood-color
  flood-opacity font-family font-size font-size-adjust font-stretch font-style font-variant font-weight
  image-rendering isolation letter-spacing lighting-color marker-end marker-mid marker-start mask mask-type
  opacity overflow paint-order pointer-events shape-rendering stop-color stop-opacity stroke stroke-dasharray
  stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor
  text-decoration text-rendering transform transform-origin unicode-bidi vector-effect visibility word-spacing
  writing-mode requiredExtensions requiredFeatures systemLanguage`.split(/\s+/);

const byTag = new Map<string, Set<string>>();

function attributes(tags: string, names: string) {
  for (const tag of tags.split(' ')) {
    const set = byTag.get(tag) ?? new Set<string>();
    for (const name of names.split(' ')) {
      set.add(name);
    }

    byTag.set(tag, set);
  }
}

attributes('svg symbol view marker pattern', 'viewBox preserveAspectRatio');
attributes(
  'svg symbol image use foreignObject mask pattern filter',
  'x y width height'
);
attributes(
  'svg',
  'version baseProfile zoomAndPan contentScriptType contentStyleType'
);
attributes(
  'a animate animateMotion animateTransform feImage image linearGradient mpath pattern radialGradient script set textPath use',
  'href xlink:href'
);
attributes('a', 'target rel download hreflang type referrerpolicy ping');
attributes('image feImage', 'preserveAspectRatio crossorigin');
attributes('image', 'decoding');
attributes('circle ellipse line path polygon polyline rect', 'pathLength');
attributes('circle ellipse radialGradient', 'cx cy');
attributes('circle radialGradient', 'r');
attributes('rect', 'x y width height');
attributes('rect ellipse', 'rx ry');
attributes('line linearGradient', 'x1 y1 x2 y2');
attributes('polygon polyline', 'points');
attributes('path', 'd');
attributes(
  'linearGradient radialGradient',
  'gradientUnits gradientTransform spreadMethod'
);
attributes('radialGradient', 'fx fy fr');
attributes('stop', 'offset');
attributes('clipPath', 'clipPathUnits');
attributes('mask', 'maskUnits maskContentUnits');
attributes('marker symbol', 'refX refY');
attributes('marker', 'markerWidth markerHeight markerUnits orient');
attributes('pattern', 'patternUnits patternContentUnits patternTransform');
attributes('text tspan', 'x y dx dy rotate');
attributes('text tspan textPath', 'textLength lengthAdjust');
attributes('textPath', 'startOffset method spacing side path');
attributes('style script', 'type');
attributes('style', 'media title');
attributes('script', 'crossorigin');
attributes(
  'animate animateTransform animateMotion set',
  'attributeName attributeType begin end dur min max repeatCount repeatDur restart to'
);
attributes(
  'animate animateTransform animateMotion',
  'from by values calcMode keyTimes keySplines additive accumulate'
);
attributes('animateMotion', 'path keyPoints rotate origin');
attributes('animateTransform', 'type');
attributes('filter', 'filterUnits primitiveUnits');
attributes(
  'feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDropShadow feFlood feGaussianBlur feImage feMerge feMorphology feOffset feSpecularLighting feTile feTurbulence',
  'x y width height result'
);
attributes(
  'feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDropShadow feGaussianBlur feMergeNode feMorphology feOffset feSpecularLighting feTile',
  'in'
);
attributes('feBlend feComposite feDisplacementMap', 'in2');
attributes('feBlend', 'mode');
attributes('feColorMatrix', 'type values');
attributes('feComposite', 'operator k1 k2 k3 k4');
attributes(
  'feConvolveMatrix',
  'order kernelMatrix divisor bias targetX targetY edgeMode kernelUnitLength preserveAlpha'
);
attributes(
  'feDiffuseLighting feSpecularLighting',
  'surfaceScale kernelUnitLength'
);
attributes('feDiffuseLighting', 'diffuseConstant');
attributes('feDisplacementMap', 'scale xChannelSelector yChannelSelector');
attributes('feDistantLight', 'azimuth elevation');
attributes('feDropShadow feGaussianBlur', 'stdDeviation');
attributes('feDropShadow feOffset', 'dx dy');
attributes(
  'feFuncA feFuncB feFuncG feFuncR',
  'type tableValues slope intercept amplitude exponent offset'
);
attributes('feGaussianBlur', 'edgeMode');
attributes('feMorphology', 'operator radius');
attributes('fePointLight feSpotLight', 'x y z');
attributes('feSpecularLighting', 'specularConstant specularExponent');
attributes(
  'feSpotLight',
  'pointsAtX pointsAtY pointsAtZ specularExponent limitingConeAngle'
);
attributes('feTurbulence', 'baseFrequency numOctaves seed stitchTiles type');

export function* svgAttributes(tag: string) {
  yield* common;
  yield* byTag.get(tag) ?? [];
}

export function hasSvgAttribute(tag: string, name: string) {
  return common.includes(name) || byTag.get(tag)?.has(name);
}
