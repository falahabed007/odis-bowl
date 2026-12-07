// GitHub Pages (.github/workflows/deploy.yml): veröffentlicht wird nur eine
// Erlaubt-Liste, nicht das ganze Repo. Prüft, dass alles, was die vier Seiten
// laden, auf der Liste steht, und Servercode, Daten und Skripte nicht.
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');

const wurzel = path.join(__dirname, '..');
const yml = fs.readFileSync(path.join(wurzel, '.github', 'workflows', 'deploy.yml'), 'utf8');
const SEITEN = ['index.html', 'account.html', 'impressum.html', 'datenschutz.html'];

function liste() {
  const dateien = /for f in ([\s\S]*?); do/.exec(yml);
  const ordner  = /for d in ([\s\S]*?); do/.exec(yml);
  assert.ok(dateien && ordner, 'Erlaubt-Liste im Workflow nicht gefunden');
  const teile = t => t.replace(/\\\n/g, ' ').split(/\s+/).filter(Boolean);
  return { dateien: teile(dateien[1]), ordner: teile(ordner[1]) };
}

// Lokale Pfade, die eine Seite lädt: src/href/srcset-Attribute, 'img/…'-Pfade im Skript und
// fetch('…') auf eigene Dateien (Odi’s lädt liefergebiet.json von der Seite)
function geladen(datei) {
  const html = fs.readFileSync(path.join(wurzel, datei), 'utf8');
  const pfade = new Set();
  for (const m of html.matchAll(/\b(?:src|href|srcset)\s*=\s*["']([^"'#][^"']*)["']/g)) pfade.add(m[1].trim().split(/\s+/)[0]);
  for (const m of html.matchAll(/['"]((?:img|fonts|vendor)\/[^'"]+)['"]/g)) pfade.add(m[1]);
  for (const m of html.matchAll(/fetch\(\s*['"]([^'"\/][^'"]*)['"]/g)) pfade.add(m[1]);
  return [...pfade]
    .filter(p => !/^(https?:|mailto:|tel:|javascript:|data:|\/\/)/.test(p))
    .filter(p => !p.includes('${') && !p.includes("' +"))
    .map(p => p.split(/[?#]/)[0]);
}

test('Workflow lädt nur _site hoch, nicht das ganze Repo', () => {
  assert.match(yml, /upload-pages-artifact@v3\s*\n\s*with:\s*\n\s*path: '_site'/);
  assert.doesNotMatch(yml, /path: '\.'/);
});

test('alles, was die vier Seiten laden, steht auf der Erlaubt-Liste und liegt im Repo', () => {
  const { dateien, ordner } = liste();
  for (const s of SEITEN) assert.ok(dateien.includes(s), s);
  assert.ok(dateien.includes('CNAME'));
  for (const s of SEITEN) {
    for (const p of geladen(s)) {
      const drin = dateien.includes(p) || ordner.some(o => p.startsWith(o + '/'));
      assert.ok(drin, `${s} lädt ${p}, der Workflow veröffentlicht es nicht`);
      // Banner unter img/menu/banner/ baut ein Skript nur bei Bedarf zusammen (bei Odi’s keine)
      if (!/^img\/menu\/banner\//.test(p)) assert.ok(fs.existsSync(path.join(wurzel, p)), `${p} fehlt im Repo`);
    }
  }
  for (const f of dateien) assert.ok(fs.existsSync(path.join(wurzel, f)), `${f} fehlt im Repo`);
  for (const o of ordner) assert.ok(fs.statSync(path.join(wurzel, o)).isDirectory(), `${o} ist kein Ordner`);
});

test('Servercode, Daten, Skripte und Tests sind nicht öffentlich', () => {
  const { dateien, ordner } = liste();
  const alles = [...dateien, ...ordner];
  const verboten = ['server.js', 'package.json', 'package-lock.json', 'render.yaml', 'stammdaten.json',
    'HERKUNFT.txt', 'bestellung.js', 'kasse.js', 'kundenkonto.js', 'auto-annahme.js', 'oeffnungszeiten.js',
    'vorbestellung.js', 'printnode-helper.js', 'stripe-direkt.js', 'stripe-direkt.test.js',
    'zaehlung-server.js', 'seo-einsetzen.js', 'beliebt-server.js', 'app-symbole.py',
    'werbung-server.js', 'werkzeug-server.js', 'bestellmails.js',
    'Menue', 'liefergebiet', 'test', 'node_modules', '.github', '.git', '.env', '.'];
  for (const v of verboten) assert.ok(!alles.includes(v), `${v} darf nicht auf die Liste`);
  // kein Server-Baustein (*-server.js) und keine Testdatei
  assert.deepEqual(alles.filter(f => /-server\.js$|\.test\.js$/.test(f)), []);
  // In den veröffentlichten Ordnern liegt nur, was der Browser braucht; Notizen und Skripte
  // in img/ (QUELLEN.md, getraenke/sorten.py) löscht der Workflow nach dem Kopieren
  assert.match(yml, /find _site -type f \\\( -name '\*\.py' -o -name '\*\.md' \\\) -delete/);
  for (const o of ordner) {
    const unpassend = fs.readdirSync(path.join(wurzel, o), { recursive: true })
      .filter(f => /\.(js|json|txt|tsv|env)$/i.test(f));
    assert.deepEqual(unpassend, [], o);
  }
});

// Browser-Bausteine, die die Seiten per <script src> einbinden, sind alle auf der Liste
// (auch Bausteine, die Browser und Server gemeinsam nutzen, z. B. nachbestellen.js, baukasten.js)
test('jedes eingebundene Skript steht auf der Liste', () => {
  const { dateien } = liste();
  for (const s of SEITEN) {
    const html = fs.readFileSync(path.join(wurzel, s), 'utf8');
    for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
      if (/^https?:/.test(m[1])) continue;
      assert.ok(dateien.includes(m[1].split('?')[0]), `${s}: ${m[1]}`);
    }
  }
});
