const assert = require('node:assert/strict');
const test = require('node:test');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');
const reports = require('../lib/reports');

function orderFor(items, coupon = '') {
  return { id: 42, items, coupon, ...pricing.computeTotals(items, coupon) };
}

function line(name, hsn, price) {
  return { name, hsn, price, qty: 1 };
}

test('an undiscounted 18% order matches checkout and the GST audit', () => {
  const order = orderFor([line('Tea', '0902', 100)]);
  const figures = invoice.computeInvoiceFigures(order);
  assert.equal(figures.total, 118);
  assert.equal(figures.tax, 18);
  assert.equal(figures.cgst, 9);
  assert.equal(figures.sgst, 9);
  assert.equal(reports.getGstReconciliation({ orders: [order] }).rows[0].matched, true);
  assert.doesNotMatch(invoice.render(order), /Accountant Reconciliation Notice/);
});

test('invoice resolves the same 5% and 12% GST slabs as checkout', () => {
  const order = orderFor([line('Rice', '1006', 100), line('Ghee', '0405', 100)]);
  const figures = invoice.computeInvoiceFigures(order);
  assert.deepEqual(figures.rows.map(row => row.gstPercent), [5, 12]);
  assert.deepEqual(figures.rows.map(row => row.lineTax), [5, 12]);
  assert.equal(figures.tax, 17);
  assert.equal(figures.total, 217);
});

test('invoice applies SAVE10 before GST and reconciles with checkout', () => {
  const order = orderFor([line('Tea', '0902', 1000)], 'SAVE10');
  const figures = invoice.computeInvoiceFigures(order);
  assert.equal(figures.discount, 100);
  assert.equal(figures.tax, 162);
  assert.equal(figures.total, 1062);
  const audit = reports.getGstReconciliation({ orders: [order] });
  assert.equal(audit.mismatchCount, 0);
  assert.equal(audit.rows[0].matched, true);
  assert.doesNotMatch(invoice.render(order), /Accountant Reconciliation Notice/);
});

test('invoice honors the SAVE10 cap and prints the billed total', () => {
  const order = orderFor([line('Rice', '1006', 2240)], 'SAVE10');
  const figures = invoice.computeInvoiceFigures(order);
  assert.equal(figures.discount, 150);
  assert.equal(figures.tax, 104.50);
  assert.equal(figures.total, 2194.50);
  const html = invoice.render(order);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
  assert.match(html, /Invoice Total<\/td><td class="r">₹2194\.50/);
});

test('a discounted mixed-rate invoice matches checkout GST and billed total', () => {
  const order = orderFor([line('Rice', '1006', 600), line('Ghee', '0405', 400)], 'SAVE10');
  const figures = invoice.computeInvoiceFigures(order);
  assert.equal(figures.total, 970.20);
  assert.equal(figures.tax, 70.20);
  assert.equal(figures.cgst, 35.10);
  assert.equal(figures.sgst, 35.10);
  assert.deepEqual(figures.rows.map(row => row.lineTax), [27, 43.20]);
  assert.equal(reports.getGstReconciliation({ orders: [order] }).mismatchCount, 0);
});

test('invoice preserves the recorded discount on a historical order', () => {
  const order = orderFor([line('Tea', '0902', 1000)], 'SAVE10');
  order.coupon = 'RETIRED_COUPON';
  const figures = invoice.computeInvoiceFigures(order);
  assert.equal(figures.discount, 100);
  assert.equal(figures.tax, 162);
  assert.equal(figures.total, 1062);
});
