// Abrechnung fuer Wochen- und Monatsbericht (berichtAbrechnung in server.js, Rechnung in stripe-direkt.js).
// Laeuft ohne Datenbank und ohne .env: npm test
const test   = require('node:test');
const assert = require('node:assert/strict');
const stripeDirekt = require('../stripe-direkt');

// ─── Wortgleiche Kopie der Rechnung aus server.js vor Direct Charges (Stand 9a8002b) ──
// Die Konstanten kommen als Parameter, damit sich auch andere Werte pruefen lassen.
function alteAbrechnungMit(PDF_SV, PDF_BASE, PDF_DOMAIN) {
const stripePauschale = o => Math.round(((o.total || 0) * 0.015 + 0.25) * 100) / 100;
function berichtAbrechnung(orders, mitFixkosten) {
  const summe  = (liste, f) => Math.round(liste.reduce((s, o) => s + f(o), 0) * 100) / 100;
  const online = orders.filter(o => o.payment === 'stripe');
  const laden  = orders.filter(o => o.payment !== 'stripe');
  const a = {
    n: orders.length, nOnline: online.length, nLaden: laden.length,
    umsatzOnline: summe(online, o => o.total || 0), umsatzLaden: summe(laden, o => o.total || 0),
    svc: summe(orders, o => o.serviceFee || PDF_SV), stripeGeb: summe(online, stripePauschale),
    grund: mitFixkosten ? PDF_BASE : 0, domain: mitFixkosten ? PDF_DOMAIN : 0,
  };
  a.brutto    = a.umsatzOnline + a.umsatzLaden;
  a.fluevate  = a.grund + a.domain + a.svc;
  a.gebuehren = a.fluevate + a.stripeGeb;
  a.bleibt    = a.brutto - a.gebuehren;
  const rest  = Math.round((a.umsatzOnline - a.stripeGeb - a.fluevate) * 100) / 100;
  a.ueberweisung = Math.max(0, rest);
  a.offen        = Math.max(0, -rest);
  return a;
}
return berichtAbrechnung;
}

// Neue Rechnung, aufgerufen wie berichtAbrechnung in server.js
const neueAbrechnungMit = (sv, grund, domain) =>
  (orders, mitFixkosten) => stripeDirekt.berichtAbrechnung(orders, mitFixkosten, { sv, grund, domain });

// Werte wie in server.js (PDF_SV, PDF_BASE, PDF_DOMAIN)
const ODIS_OELDE = { sv: 0.99, grund: 100, domain: 0 };
const alt = alteAbrechnungMit(ODIS_OELDE.sv, ODIS_OELDE.grund, ODIS_OELDE.domain);
const neu = neueAbrechnungMit(ODIS_OELDE.sv, ODIS_OELDE.grund, ODIS_OELDE.domain);

// Deterministischer Zufall, damit ein Fehlschlag reproduzierbar ist
function zufall(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function bestellungen(r, n, { direktAnteil = 0 } = {}) {
  const arten = ['bar', 'stripe', 'paypal', 'karte'];
  return Array.from({ length: n }, () => {
    const payment = arten[Math.floor(r() * arten.length)];
    const o = { payment, total: Math.round((5 + r() * 80) * 100) / 100 };
    if (r() < 0.1) o.serviceFee = 0;           // 0 faellt wie bisher auf 0,99 zurueck
    else if (r() < 0.8) o.serviceFee = 0.99;
    if (r() < 0.05) delete o.total;
    if (payment === 'stripe' && r() < direktAnteil) {
      o.stripeAccount = 'acct_direkt';
      if (r() < 0.7) o.stripeGebuehrCent = Math.round((o.total || 0) * 1.5 + 25);
    }
    return o;
  });
}

// Fixkosten-Angaben, wie server.js sie uebergibt: Wochenbericht false, Monatsbericht true
// (zur Sicherheit auch ein Monatserster als Date)
const FIXKOSTEN = [false, true, new Date(2026, 10, 1)];

// ─── Ohne Direct-Bestellungen: centgenau wie bisher ─────────────

test('ohne Direct: identisch mit der alten Rechnung (600 Zufallsmonate)', () => {
  const r = zufall(2026);
  for (let i = 0; i < 600; i++) {
    const orders = bestellungen(r, Math.floor(r() * 150));
    for (const fix of FIXKOSTEN) {
      const n = neu(orders, fix);
      const a = alt(orders, fix);
      assert.equal(n.nDirekt, 0);
      delete n.nDirekt;
      assert.deepEqual(n, a);   // strikt: gleiche Felder, gleiche Gleitkommawerte
    }
  }
});

test('ohne Direct: leerer Zeitraum wie bisher', () => {
  for (const fix of FIXKOSTEN) {
    const n = neu([], fix);
    delete n.nDirekt;
    assert.deepEqual(n, alt([], fix));
  }
});

test('ohne Direct: auch mit anderen Konstanten (Domain gesetzt) identisch', () => {
  const altAnders = alteAbrechnungMit(0.99, 120, 20);
  const neuAnders = neueAbrechnungMit(0.99, 120, 20);
  const r = zufall(11);
  for (let i = 0; i < 200; i++) {
    const orders = bestellungen(r, Math.floor(r() * 80));
    for (const fix of FIXKOSTEN) {
      const n = neuAnders(orders, fix);
      delete n.nDirekt;
      assert.deepEqual(n, altAnders(orders, fix));
    }
  }
});

// ─── Gemischte Monate (alt + direkt) ────────────────────────────

test('gemischt: alter Teil rechnet wie die alte Rechnung nur ueber die alten Bestellungen', () => {
  const r = zufall(7);
  for (let i = 0; i < 400; i++) {
    const orders = bestellungen(r, 1 + Math.floor(r() * 120), { direktAnteil: 0.6 });
    const direkt = orders.filter(o => o.stripeAccount);
    const rest   = orders.filter(o => !o.stripeAccount);
    for (const fix of FIXKOSTEN) {
      const n = neu(orders, fix);
      const a = alt(rest, fix);
      for (const k of ['n', 'nOnline', 'nLaden', 'umsatzOnline', 'umsatzLaden', 'svc', 'stripeGeb', 'grund', 'domain',
                       'fluevate', 'gebuehren', 'ueberweisung', 'offen']) {
        assert.equal(n[k], a[k], k);
      }
      assert.equal(n.nDirekt, direkt.length);
      if (!direkt.length) continue;
      const cent = x => Math.round(x * 100);
      assert.equal(cent(n.umsatzDirekt), cent(direkt.reduce((s, o) => s + (o.total || 0), 0)));
      assert.equal(cent(n.svcDirekt), cent(direkt.reduce((s, o) => s + (o.serviceFee || 0.99), 0)));
      const bekannt = direkt.filter(o => o.stripeGebuehrCent !== undefined);
      assert.equal(cent(n.stripeGebDirekt), bekannt.reduce((s, o) => s + o.stripeGebuehrCent, 0));
      assert.equal(n.nStripeGebUnbekannt, direkt.length - bekannt.length);
      assert.equal(cent(n.brutto), cent(a.brutto) + cent(n.umsatzDirekt));
      assert.equal(cent(n.bleibt), cent(a.bleibt) + cent(n.umsatzDirekt) - cent(n.stripeGebDirekt) - cent(n.svcDirekt));
    }
  }
});

test('gemischt: Direct-Bestellungen aendern Ueberweisung und offenen Betrag nie', () => {
  const r = zufall(5);
  for (let i = 0; i < 300; i++) {
    const orders = bestellungen(r, 1 + Math.floor(r() * 100), { direktAnteil: 0.7 });
    const ohneDirekt = orders.filter(o => !o.stripeAccount);
    const mit = neu(orders, true), ohne = neu(ohneDirekt, true);
    assert.equal(mit.ueberweisung, ohne.ueberweisung);
    assert.equal(mit.offen, ohne.offen);
  }
});

test('Beispiel von Hand: Monat mit alten und Direct-Bestellungen', () => {
  const orders = [
    { payment: 'bar',    total: 20.99, serviceFee: 0.99 },
    { payment: 'stripe', total: 30.99, serviceFee: 0.99 },                                   // alt
    { payment: 'stripe', total: 40.99, serviceFee: 0.99, stripeAccount: 'acct_d', stripeGebuehrCent: 86 },
    { payment: 'stripe', total: 10.99, serviceFee: 0.99, stripeAccount: 'acct_d' },          // Gebuehr noch unbekannt
  ];
  const a = neu(orders, true);
  // alter Teil: Bar 20,99 + Stripe 30,99; Pauschale 30,99 * 1,5 % + 0,25 = 0,71
  assert.equal(a.n, 2); assert.equal(a.nOnline, 1); assert.equal(a.nLaden, 1);
  assert.equal(a.umsatzOnline, 30.99); assert.equal(a.stripeGeb, 0.71);
  assert.equal(a.fluevate, 101.98);       // 100 Grundgebuehr + 2 × 0,99
  assert.equal(a.ueberweisung, 0);
  assert.equal(a.offen, 71.70);          // 101,98 + 0,71 - 30,99
  // Direct-Teil
  assert.equal(a.nDirekt, 2);
  assert.equal(a.umsatzDirekt, 51.98);
  assert.equal(a.svcDirekt, 1.98);
  assert.equal(a.stripeGebDirekt, 0.86);
  assert.equal(a.nStripeGebUnbekannt, 1);
  assert.equal(a.verbleibtDirekt, 51.12);
  assert.equal(a.brutto.toFixed(2), '103.96');
  // 103,96 - 101,98 - 0,71 - 0,86 - 1,98
  assert.equal(a.bleibt.toFixed(2), '-1.57');
});

test('Beispiel von Hand: Ueberweisung bleibt gleich, wenn Direct-Umsatz dazukommt', () => {
  const alteBestellungen = [1, 2, 3].map(() => ({ payment: 'stripe', total: 100, serviceFee: 0.99 }));
  const ohne = neu(alteBestellungen, false);
  // 300 - 3 × 1,75 Pauschale - 2,97 Servicegebuehr
  assert.equal(ohne.ueberweisung, 291.78);
  assert.equal(ohne.offen, 0);
  const mit = neu([...alteBestellungen, { payment: 'stripe', total: 50, serviceFee: 0.99, stripeAccount: 'acct_d', stripeGebuehrCent: 100 }], false);
  assert.equal(mit.ueberweisung, 291.78);
  assert.equal(mit.offen, 0);
  assert.equal(mit.umsatzDirekt, 50);
  assert.equal(mit.verbleibtDirekt, 49);
  assert.equal(mit.svcDirekt, 0.99);
});
