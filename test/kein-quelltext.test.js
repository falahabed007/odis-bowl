// Der Server darf seinen eigenen Ordner nicht ausliefern: Über die api-Adresse
// waren sonst server.js, stammdaten.json, Menue/ und liefergebiet/ für jeden lesbar.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const quelle = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8')
  .split('\n').filter(z => !z.trim().startsWith('//')).join('\n');

test('server.js liefert keine statischen Dateien aus', () => {
  assert.ok(!/express\.static\s*\(/.test(quelle), 'express.static gefunden');
  assert.ok(!/\.sendFile\s*\(/.test(quelle), 'sendFile gefunden');
});

// Odi’s Bowl: nur das Bildzeichen des Logos für die Seiten der Werbe-Mails, über eine feste Liste
test('feste Liste: nur das Logo der Werbe-Seiten, passend zu stammdaten.json', () => {
  const m = /const OEFFENTLICHE_DATEIEN = \{([\s\S]*?)\n\};/.exec(quelle);
  assert.ok(m, 'Liste fehlt');
  const pfade = [...m[1].matchAll(/'(\/[^']+)':/g)].map(x => x[1]);
  assert.deepEqual(pfade, ['/img/logo-zeichen.png']);
  const stamm = require('../stammdaten.json');
  assert.equal('/' + stamm.seo.logo, pfade[0]);   // werbung-server.js zeigt laden.logo = '/' + seo.logo
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'img', 'logo-zeichen.png')));
});
