const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'index.template.html'), 'utf8');
const sources = [
  ['/* INLINE_STYLES */', 'style.css', /<\/style/gi, '<\\/style'],
  ['/* INLINE_PROJECTS */', 'projects.js', /<\/script/gi, '<\\/script'],
  ['/* INLINE_APP */', 'app.js', /<\/script/gi, '<\\/script']
];
for (const [marker, filename, closingTag, escapedTag] of sources) {
  if (html.split(marker).length !== 2) throw new Error(`Expected one ${marker}`);
  const content = fs.readFileSync(path.join(root, filename), 'utf8').replace(closingTag, escapedTag);
  html = html.replace(marker, () => content);
}
const output = path.join(root, 'index.html');
if (process.argv.includes('--check')) {
  if (fs.readFileSync(output, 'utf8') !== html) throw new Error('index.html is out of date; run node scripts/build.js');
} else {
  fs.writeFileSync(output, html);
}
