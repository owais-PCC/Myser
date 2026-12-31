import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myserly/dates.dart';
import 'package:myserly/main.dart';
import 'package:myserly/money.dart';

void main() {
  setUpAll(() => useLocale(const Locale('en', 'AU')));

  test('money is written for reading', () {
    expect(money(150000, 'PKR'), 'Rs 1,500');
    expect(money(150050, 'PKR'), 'Rs 1,500.50');
    expect(money(-5, 'AUD'), r'−$0.05');
    expect(money(123456789012, 'USD'), r'US$1,234,567,890.12');
    expect(money(1500, 'JPY'), '¥1,500');
    expect(money(1500, 'KWD'), 'KWD 1.500');
  });

  test('Pakistani phones show dollars with their country', () async {
    await useLocale(const Locale('en', 'PK'));
    expect(money(100, 'AUD'), r'A$1');
    await useLocale(const Locale('xx'));
    expect(money(150050, 'PKR'), 'Rs 1,500.50');
    await useLocale(const Locale('en', 'AU'));
  });

  test('the keypad only builds amounts that exist', () {
    String type(String keys, [String currency = 'AUD']) => keys.split('').fold('', (t, k) => press(t, k, currency));
    expect(type('1234.567'), '1234.56');
    expect(type('1..5'), '1.5');
    expect(type('.5'), '0.5');
    expect(type('007'), '7');
    expect(type('12<<<3'), '3');
    expect(type('1.5', 'JPY'), '15');
    expect(type('123456789012345').length, 10);
    expect(showTyped('1234.5'), '1,234.5');
    expect(showTyped('12.'), '12.');
  });

  test('typed text becomes minor units without rounding', () {
    expect(toMinor('1234.5', 'PKR'), 123450);
    expect(toMinor('0.07', 'PKR'), 7);
    expect(toMinor('1.234', 'KWD'), 1234);
    expect(toMinor('15', 'JPY'), 15);
    for (final bad in ['', '0', '0.00', '.', '1.234', '1.2.3', '-5', 'abc']) {
      expect(toMinor(bad, 'PKR'), isNull, reason: bad);
    }
  });

  test('decimals match the server', () {
    final source = File('../api/src/ledger/amounts.ts').readAsStringSync();
    final table = RegExp(r'DECIMALS[^{]*\{([^}]*)\}').firstMatch(source)![1]!;
    expect({for (final m in RegExp(r'(\w{3}): (\d)').allMatches(table)) m[1]!: int.parse(m[2]!)}, decimals);
  });

  test('months', () {
    expect(addMonths('2026-01', -1), '2025-12');
    expect(addMonths('2026-12', 1), '2027-01');
    expect(monthRange('2028-02'), (from: '2028-02-01', to: '2028-02-29'));
    expect(showDay(today()), 'Today');
    expect(showDay('2019-03-05'), contains('2019'));
  });
}
