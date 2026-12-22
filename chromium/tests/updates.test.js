// How lists are kept current, and which sites get the warning page: the cases
// both builds share, in the Chromium build.
const test=require('node:test');
const start=require('./profile.js');
require('../../tests/shared/updates.js')(test,start);
require('../../tests/shared/warnings.js')(test,start);
