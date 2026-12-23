// Run by the site deploy: node scripts/compact-site-data.js _site/data
// Rewrites each .json file in a built copy of the site without spaces or line breaks. The data is the same; the results
// files download about a quarter smaller. A file that does not read as JSON is left as it is, so it never stops a deploy.
'use strict';

const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir || path.resolve(dir) === path.resolve(__dirname, '..', 'data')) {
  throw new Error('Name the built copy of the data folder, not the repository\'s own.');
}

fs.readdirSync(dir).filter(function (name) { return name.endsWith('.json'); }).forEach(function (name) {
  const file = path.join(dir, name);
  try {
    fs.writeFileSync(file, JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))));
  } catch (error) {
    console.warn('Left ' + name + ' as it is: ' + error.message);
  }
});
