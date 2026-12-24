import {MdDialog} from '@material/web/dialog/dialog.js';

import {FixtureCurrentLitElement} from './current-lit-element.js';
import {FixtureLegacyLitElement} from './legacy-lit-element.js';
import {FixtureLitMetadataElement} from './lit-metadata-element.js';
import {FixtureVanillaElement} from './vanilla-element.js';
import {FixtureVanillaMetadataElement} from './vanilla-metadata-element.js';

import './pages/simple-page.js';
import './pages/composed-page.js';

const dialog = new MdDialog();
dialog.noFocusTrap = true;

const current = new FixtureCurrentLitElement();
current.count = 1;

const legacy = new FixtureLegacyLitElement();
legacy.enabled = true;

const vanilla = new FixtureVanillaElement();
vanilla.heading = 'Hello';

const vanillaMetadata = new FixtureVanillaMetadataElement();
vanillaMetadata.heading = 'Hello';

const litMetadata = new FixtureLitMetadataElement();
litMetadata.selectedValue = 'a';
