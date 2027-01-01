// The amounts of invoice and bill lines while someone types (ADR-027). The same calculation as
// api/src/ledger/amounts.ts, checked with the same examples. What the server calculates is what counts.
import 'money.dart';

const _places = 6;
final _ppm = BigInt.from(1000000);

/// Divides and rounds half away from zero. `by` is positive.
BigInt _divide(BigInt value, BigInt by) {
  final rounded = (BigInt.two * value.abs() + by) ~/ (BigInt.two * by);
  return value.isNegative ? -rounded : rounded;
}

/// "-1.5" as -1500000: a decimal of up to six places, scaled to a whole number.
BigInt _scaled(String text) {
  final negative = text.startsWith('-');
  final [whole, ...rest] = (negative ? text.substring(1) : text).split('.');
  final value = BigInt.parse(whole + (rest.firstOrNull ?? '').padRight(_places, '0'));
  return negative ? -value : value;
}

/// The amounts of one line. Tax is rounded here, once per line.
({int net, int tax}) lineAmounts({required String quantity, required String unitPrice, required String currency, required int ratePpm, required bool taxInclusive}) {
  final unit = BigInt.from(10).pow(decimalsOf(currency));
  final typed = _divide(_scaled(quantity) * _scaled(unitPrice) * unit, BigInt.from(10).pow(2 * _places));
  final rate = BigInt.from(ratePpm);
  final tax = taxInclusive ? _divide(typed * rate, _ppm + rate) : _divide(typed * rate, _ppm);
  return (net: (taxInclusive ? typed - tax : typed).toInt(), tax: tax.toInt());
}
