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
// Ship a real logo and lightweight first paint even when image requests are slow.
const inlineWebP = file => 'data:image/webp;base64,' + fs.readFileSync(path.join(root, 'images', file)).toString('base64');
const brand = inlineWebP('acg-logo-fast.webp');
const preview = inlineWebP('acg-first-preview.webp');
function writePage(name, template) {
  const output = path.join(root, name);
  const page = template.replaceAll('{{BRAND}}', brand).replaceAll('{{FIRST_PREVIEW}}', preview);
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(output, 'utf8') !== page) throw new Error(name + ' is out of date; run node scripts/build.js');
  } else {
    fs.writeFileSync(output, page);
  }
}
writePage('index.html', html);
writePage('admin/index.html', fs.readFileSync(path.join(root, 'admin/index.template.html'), 'utf8'));
