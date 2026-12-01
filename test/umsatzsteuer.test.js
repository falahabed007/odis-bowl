// Umsatzsteuer im Monatsbericht: Rechenkern (umsatzsteuer.js), Kartentabelle (ust-karte.json)
// und die Seiten im Berichtsdokument (ust-pdf.js). Laeuft ohne Datenbank und ohne .env: npm test
//
// umsatzsteuer.js und ust-pdf.js sind an allen Standorten Byte fuer Byte gleich und kommen aus dem
// Werkzeug berichte-nachbauen/ust; hier nicht von Hand aendern. Nur ust-karte.json gehoert dem Laden.
//
// Oelde hat eine Baukasten-Karte: Bowl und Wrap (auch als "(Menü)" mit Extra "Getränk: X" fuer
// 2,00 € Aufpreis), Açaí-Bowl in Groessen ("Açaí-Bowl Classic"), dazu die Getraenke.
const test        = require('node:test');
const assert      = require('node:assert/strict');
const path        = require('path');
const fs          = require('fs');
const PDFDocument = require('pdfkit');
const Ust         = require('../umsatzsteuer');
const UstPdf      = require('../ust-pdf');

const TABELLE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ust-karte.json'), 'utf8'));
const KARTE   = Ust.karteBauen(TABELLE);
const MENU    = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'Menue', 'menu.json'), 'utf8'));
const TAG     = '2026-11-20T17:00:00Z';

const bestellung = (items, extra = {}) => {
  const warenwert = items.reduce((s, i) => s + i.price * (i.qty || 1), 0);
  const o = { orderNum: 1, mode: 'lieferung', payment: 'bar', createdAt: TAG, deliveryFee: 0, serviceFee: 0.99, discount: 0, items, ...extra };
  if (o.total === undefined) o.total = Math.round((warenwert + o.deliveryFee + o.serviceFee - o.discount) * 100) / 100;
  return o;
};
const pos = (name, price, qty = 1, extraDetails = []) => ({ name, price, qty, extraDetails });
const BAUSTEINE = [{ name: 'Basic: Basmati-Reis', price: 0 }, { name: 'Hot Special: Teriyaki Chicken', price: 0 },
  { name: 'Sauce: Erdnuss', price: 0 }, { name: 'Topping: Sesam', price: 0 }];

test('nur Speisen (Bowl, Wrap, Açaí): alles 7 %', () => {
  const u = Ust.aufteilen(bestellung([pos('Bowl', 12.9, 1, BAUSTEINE), pos('Wrap', 9.9), pos('Açaí-Bowl Classic', 8.9)],
    { deliveryFee: 2 }), KARTE);
  assert.equal(u.brutto7, 34.69);
  assert.equal(u.brutto19, 0);
  assert.equal(u.netto7, 32.42);
  assert.equal(u.ust7, 2.27);
  assert.deepEqual(u.unklar, []);
});

test('nur Getraenke: alles 19 %, auch Servicegebuehr', () => {
  const u = Ust.aufteilen(bestellung([pos('Coca-Cola Zero', 2.9, 2)], { mode: 'abholung' }), KARTE);
  assert.equal(u.brutto7, 0);
  assert.equal(u.brutto19, 6.79);
  assert.equal(u.netto19, 5.71);
  assert.equal(u.ust19, 1.08);
  assert.equal(u.gruppen.service19, 0.99);
  assert.deepEqual(u.unklar, []);
});

test('Baukasten-Menue: Bowl (Menü) im Verhaeltnis der Einzelpreise geteilt', () => {
  // 14,90 = Bowl 12,90 + Aufpreis 2,00; das Getraenk kostet einzeln 2,90 → Getraenkeanteil 14,90 × 2,90 / 15,80
  const o = bestellung([pos('Bowl (Menü)', 14.9, 1, [...BAUSTEINE, { name: 'Getränk: Proviant Bio Limonade Orange', price: 2 }])],
    { mode: 'abholung', serviceFee: 0 });
  const u = Ust.aufteilen(o, KARTE);
  assert.equal(o.total, 14.9);
  assert.equal(u.brutto19, 2.73);
  assert.equal(u.brutto7, 12.17);
  assert.equal(u.menues.length, 1);
  assert.equal(u.menues[0].getraenk, 'Proviant Bio Limonade Orange');
  assert.deepEqual(u.unklar, []);
});

test('gemischt: Liefer- und Servicegebuehr anteilig nach Warenwert', () => {
  const o = bestellung([pos('Wrap', 9.9, 1, BAUSTEINE), pos('Gesaris Apfelschorle', 2.9)], { deliveryFee: 2, serviceFee: 0.99 });
  const u = Ust.aufteilen(o, KARTE);
  assert.equal(o.total, 15.79);
  assert.ok(u.gruppen.liefer19 > 0 && u.gruppen.service19 > 0);
  assert.equal(Ust.cent(u.brutto7) + Ust.cent(u.brutto19), Ust.cent(o.total));
  assert.deepEqual(u.unklar, []);
});

test('Kartentabelle deckt die Karte (Menue/menu.json)', () => {
  const fehlt = [];
  const pruefe = (wo, name, preis, extras = []) => {
    const u = Ust.aufteilen(bestellung([pos(name, preis, 1, extras)]), KARTE);
    if (u.unklar.length) fehlt.push(`${wo}: ${name}${extras.length ? ' + ' + extras.map(e => e.name).join(', ') : ''}`);
  };
  for (const kat of MENU.kategorien || []) {
    for (const it of kat.items || []) {
      // So kommt der Name in die Bestellung (baukasten.js): Name, bei Groessen "Name Groesse", bei Menue "Name (Menü)"
      if (it.groessen) for (const [g, p] of Object.entries(it.groessen)) pruefe(kat.id, `${it.name} ${g}`, p);
      else pruefe(kat.id, it.name, it.preis);
      if (it.menue) {
        for (const getr of (MENU._listen && MENU._listen.getraenke) || []) {
          pruefe(kat.id, `${it.name} (Menü)`, it.preis + it.menue, [{ name: `Getränk: ${getr}`, price: it.menue }]);
        }
      }
    }
  }
  assert.deepEqual(fehlt, [], 'Diese Artikel der Karte fehlen in ust-karte.json:\n' + fehlt.join('\n'));
});

test('Getraenke der Karte stehen mit Kartenpreis in der Tabelle', () => {
  const getr = (MENU.kategorien || []).find(k => k.id === 'getraenke');
  const namen = new Set([...getr.items.map(i => i.name), ...((MENU._listen && MENU._listen.getraenke) || [])]);
  for (const name of namen) {
    const a = Ust.finde(KARTE, name);
    assert.ok(a && a.art === 'getraenk', name);
    const it = getr.items.find(i => i.name === name);
    assert.ok(it, `Menü-Getränk ohne eigene Zeile auf der Karte: ${name}`);
    assert.equal(Ust.preisAm(a.preis, TAG), it.preis, name);
  }
});

test('Seiten im Berichtsdokument: quer, hinten, danach wieder hoch', async () => {
  const ust = Ust.auswerten([bestellung([pos('Bowl', 12.9)]), bestellung([pos('Coca-Cola Original', 2.9)], { orderNum: 2 })], KARTE);
  const csv = Ust.csvUmsaetze(ust);
  assert.match(csv, /^﻿Nr\.;Datum;/);
  assert.match(csv, /Summe \(2 Bestellungen\)/);
  const formate = [];
  const pdf = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });   // wie generatePdf in server.js
    const teile = [];
    doc.on('data', c => teile.push(c));
    doc.on('end', () => resolve(Buffer.concat(teile)));
    doc.on('error', reject);
    doc.on('pageAdded', () => formate.push(doc.page.width > doc.page.height ? 'quer' : 'hoch'));
    doc.text('Monatsbericht');
    UstPdf.zeichnen(doc, ust, { laden: TABELLE.laden, monat: '2026-11' });
    doc.addPage();                                               // falls noch etwas folgt
    doc.end();
  });
  assert.deepEqual(formate, ['quer', 'hoch']);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 3);
});
