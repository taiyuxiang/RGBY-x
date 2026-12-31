// RGBY-DSH: one local, self-contained stylesheet. No client scripts, routes or child processes.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const name = 'rgby-dsh';
const local = file => new URL(file, import.meta.url);
const read = file => readFileSync(local(file), 'utf8');

function bundledFonts() {
  const fonts = JSON.parse(read('fonts/faces.json'));
  if (!Array.isArray(fonts) || fonts.length !== 6) throw Error('RGBY-DSH: incomplete font pack.');
  return fonts.map(({ file, family, weight, style, unicodeRange, sha256 }) => {
    if (!/^[a-zA-Z0-9-]+\.woff2$/.test(file) || !/^RGBY (Dash|Mono|UI|Han)$/.test(family) ||
        !/^\d{3} \d{3}$/.test(weight) || !/^(normal|italic)$/.test(style) ||
        (unicodeRange !== undefined && unicodeRange !== 'U+2014'))
      throw Error('RGBY-DSH: invalid font entry.');
    const bytes = readFileSync(local('fonts/' + file));
    if (bytes.toString('ascii', 0, 4) !== 'wOF2' ||
        createHash('sha256').update(bytes).digest('hex') !== sha256)
      throw Error('RGBY-DSH: unexpected font data.');
    const range = unicodeRange ? 'unicode-range:' + unicodeRange + ';' : '';
    return '@font-face{font-family:"' + family + '";font-weight:' + weight +
      ';font-style:' + style + ';font-display:swap;' + range +
      'src:url("data:font/woff2;base64,' + bytes.toString('base64') + '") format("woff2")}';
  }).join('\n') + '\n';
}

export function apply(ctx) {
  let faces;
  ctx.on('webserver/index-inject', (table) => {
    const text = read('theme.css');
    if (!text.trim() || /<\/style|@import|url\s*\(/i.test(text)) {
      throw new Error('RGBY-DSH: expected a self-contained stylesheet.');
    }
    faces ??= bundledFonts();
    table.push({ kind: 'style', text: faces + text });
  });
}
