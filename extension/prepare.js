/* Fari Guard • GPL-3.0 • Prepares compiled lists for the next start, in a
 * worker, so the work never holds up a page. Text in, text out. */
'use strict';
importScripts('syntax.js','layout.js','scriptlets.js','rules.js');
onmessage=async({data})=>{
  try {
    FilterSyntax.installSuffixes(await (await fetch('public_suffix_list.dat')).text());
    postMessage({text:Filters.prepare(data)});
  } catch(e) {postMessage({error:e.message});}
};
