// How lists are kept current, and which sites get the warning page: the cases
// both builds share, in the Firefox build.
const test=require('node:test');
const start=require('./profile.js');
require('./shared/updates.js')(test,start);
require('./shared/warnings.js')(test,start);
