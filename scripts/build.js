const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '..');
const text = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n');
const css = file => text(file).replace(/<\/style/gi, '<\\/style');
const js = file => text(file).replace(/<\/script/gi, '<\\/script');
const image = file => 'data:image/' + file.split('.').pop() + ';base64,' +
  fs.readFileSync(path.join(root, 'images', file)).toString('base64');
const images = {
  '{{BRAND}}': image('acg-logo-fast.webp'),
  '{{FIRST_PREVIEW}}': image('acg-first-preview.webp'),
  '{{FIRST_AVIF}}': image('acg-first-wide.avif')
};
function build(name, replacements) {
  let page = text(name.replace('.html', '.template.html'));
  for (const [marker, value] of Object.entries({...replacements, ...images})) {
    if (!page.includes(marker)) throw new Error(name + ': missing ' + marker);
    page = page.replaceAll(marker, () => value);
  }
  if (process.argv.includes('--check')) {
    if (text(name) !== page) throw new Error(name + ' is out of date; run node scripts/build.js');
  } else {
    fs.writeFileSync(path.join(root, name), page);
  }
}
build('index.html', {
  '/* INLINE_STYLES */': css('style.css'),
  '/* INLINE_PROJECTS */': js('projects.js'),
  '/* INLINE_APP */': js('app.js'),
  '/* INLINE_CONTENT */': js('content.js')
});
// Pin only the exact bundled code. Keep the studio's existing restrictions on other scripts and styles.
const csp = contents => "'sha256-" + createHash('sha256').update(contents).digest('base64') + "'";
const style = css('admin/studio.css');
const scripts = ['content.js', 'admin/visual.js', 'admin/studio.js'].map(js).join('\n;\n');
build('admin/index.html', {
  '{{SCRIPT_HASH}}': csp(scripts),
  '{{STYLE_HASH}}': csp(style),
  '{{STUDIO_STYLE}}': style,
  '{{STUDIO_SCRIPTS}}': scripts
});
