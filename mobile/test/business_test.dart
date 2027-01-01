import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myserly/amounts.dart';
import 'package:myserly/charts.dart';
import 'package:myserly/dates.dart';
import 'package:myserly/documents.dart';
import 'package:myserly/main.dart';
import 'package:myserly/money.dart';
import 'package:myserly/scan.dart';

void main() {
  setUpAll(() => useLocale(const Locale('en', 'AU')));

  test('line amounts are the same as the server’s', () {
    // The server's own test reads this file too.
    for (final c in jsonDecode(File('../api/test/line-amounts.json').readAsStringSync()) as List) {
      final [quantity, price, rate, inclusive, currency, net, tax] = c as List;
      expect(lineAmounts(quantity: quantity as String, unitPrice: price as String, currency: currency as String, ratePpm: rate as int, taxInclusive: inclusive as bool), (net: net, tax: tax), reason: '$c');
    }
  });

  test('quantities, prices and percentages', () {
    String? price(String t) => decimal(t, wholeDigits: 12, negative: true);
    expect(['1,250.50', '.5', '5.', '-007', '0', '', '.', '1.2.3', '1e5', '1.1234567', '1234567890123'].map(price), ['1250.5', '0.5', '5', '-7', '0', null, null, null, null, null, null]);
    expect(decimal('-1', wholeDigits: 9), isNull);
    expect([showDecimal('15', 'AUD'), showDecimal('0.1255', 'AUD'), showDecimal('1500', 'JPY'), showDecimal('1.5')], ['15.00', '0.1255', '1,500', '1.5']);
    expect(['10', '17.5%', '0.0001', '100', '101', '1.00001', 'x'].map(toPpm), [100000, 175000, 1, 1000000, null, null, null]);
    expect([percent(175000), rateName('GST', 100000), rateName('GST 10%', 100000)], ['17.5%', 'GST (10%)', 'GST 10%']);
  });

  test('amounts in fields', () {
    expect([parseMinor('1,250.5', 'PKR'), parseMinor('0', 'PKR'), parseMinor('-5', 'PKR'), parseMinor('-5', 'PKR', negative: true), parseMinor('1.234', 'PKR'), parseMinor('', 'PKR')], [125050, 0, null, -500, null, null]);
    expect([toText(125050, 'PKR'), toText(125000, 'PKR'), toText(-5, 'PKR'), toText(1500, 'JPY')], ['1250.50', '1250', '-0.05', '1500']);
    expect([exactMoney(150000, 'AUD'), exactMoney(-5, 'AUD'), exactMoney(1500, 'JPY')], [r'$1,500.00', r'−$0.05', '¥1,500']);
  });

  test('periods follow the financial year', () {
    final year = {for (final p in periods('2027-01-15', 7)) p.key: (p.from, p.to)};
    expect(year['year'], ('2026-07-01', '2027-06-30'));
    expect(year['last-year'], ('2025-07-01', '2026-06-30'));
    expect(year['3-months'], ('2026-11-01', '2027-01-31'));
  });

  test('the axis of a chart covers everything in round steps', () {
    for (final values in [[0], [1], [123456, 99], [-5000, 20000], [7, 9999999999]]) {
      final s = Scale(values, 100);
      expect(s.ticks.length, inInclusiveRange(2, 7), reason: '$values ${s.ticks}');
      expect(s.ticks.first <= values.reduce((a, b) => a < b ? a : b) && s.ticks.last >= values.reduce((a, b) => a > b ? a : b), isTrue, reason: '$values ${s.ticks}');
    }
  });

  group('receipts', () {
    Scan read(String text, {String currency = 'PKR', String country = 'PK'}) => scan(text.trim().split('\n'), currency: currency, country: country, today: '2027-01-15');
    test('a supermarket in Pakistan', () {
      final s = read('IMTIAZ SUPER MARKET\nNTN 1234567-8\nDate: 05/01/2027 18:22\nMilk 1L 2 x 290.00 580.00\nBread 220\nSub Total 1,200.00\nGST 17% 204.00\nTotal 1,404.00\nCash 1,500.00\nChange 96.00');
      expect((s.amount, s.date, s.payee), ('1404', '2027-01-05', 'Imtiaz Super Market'));
      expect(guessCategory(s.text, ['Fuel', 'Groceries', 'Food']), 'Groceries');
    });
    test('a cafe in Australia', () {
      final s = read('Corner Cafe\nABN 51 824 753 556\n12 Jan 2027\nFlat white 5.50\nAmount due \$18.45\nGST included 1.68', currency: 'AUD', country: 'AU');
      expect((s.amount, s.date, s.payee), ('18.45', '2027-01-12', 'Corner Cafe'));
    });
    test('the payable amount wins over the total before discount', () => expect(read('Shop\nTotal 5,000\nDiscount 500\nNet Payable 4,500').amount, '4500'));
    test('the figure may stand on the line below', () => expect(read('Shop\nGRAND TOTAL\nRs. 2,350').amount, '2350'));
    test('without a total, the largest price', () => expect(read('Shop\nTea 120.00\nCake 450.00').amount, '450'));
    test('dates that cannot be are left out', () {
      expect(read('Shop\n31/02/2027').date, isNull);
      expect(read('Shop\n05/03/2027').date, isNull);
      expect(read('Shop\n01/13/2027', country: 'US').date, '2027-01-13');
    });
    test('pieces next to each other are one line', () {
      const words = [(text: '1,404', left: 200.0, top: 12.0, bottom: 32.0), (text: 'Total', left: 0.0, top: 10.0, bottom: 30.0), (text: 'Cash', left: 0.0, top: 40.0, bottom: 60.0)];
      expect(rows(words), ['Total 1,404', 'Cash']);
    });
    test('nothing to read gives nothing', () => expect(read('~~ ..').amount, isNull));
  });
}
