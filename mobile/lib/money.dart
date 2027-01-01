// Money is always an integer in minor units. Text is converted digit by digit, never through a double.
import 'package:intl/intl.dart';

/// Currencies without two decimals. Same list as api/src/ledger/amounts.ts, checked by a test.
const decimals = {
  'BIF': 0, 'CLP': 0, 'DJF': 0, 'GNF': 0, 'ISK': 0, 'JPY': 0, 'KMF': 0, 'KRW': 0, //
  'PYG': 0, 'RWF': 0, 'UGX': 0, 'VND': 0, 'VUV': 0, 'XAF': 0, 'XOF': 0, 'XPF': 0,
  'BHD': 3, 'IQD': 3, 'JOD': 3, 'KWD': 3, 'LYD': 3, 'OMR': 3, 'TND': 3,
};
int decimalsOf(String currency) => decimals[currency] ?? 2;

const _symbols = {
  'PKR': 'Rs ', 'AUD': r'A$', 'USD': r'US$', 'CAD': r'CA$', 'NZD': r'NZ$', //
  'EUR': '€', 'GBP': '£', 'INR': '₹', 'JPY': '¥',
};
const _dollars = {'AUD': 'AU', 'USD': 'US', 'CAD': 'CA', 'NZD': 'NZ'};

/// "$" is enough for someone in that country. Others see which dollar it is.
String symbolOf(String currency) {
  final country = Intl.getCurrentLocale().split('_').last;
  if (_dollars[currency] == country) return r'$';
  return _symbols[currency] ?? '$currency ';
}

/// Digits in groups, as the phone's language writes them: 1234567 → 1,234,567.
String _group(String digits) => NumberFormat.decimalPattern().format(int.parse(digits));

/// For reading: Rs 1,500 or Rs 1,500.50. Decimals appear only when there are any.
String money(int minor, String currency) {
  final places = decimalsOf(currency);
  final digits = minor.abs().toString().padLeft(places + 1, '0');
  final fraction = digits.substring(digits.length - places);
  final whole = _group(digits.substring(0, digits.length - places));
  final rest = (int.tryParse(fraction) ?? 0) == 0 ? '' : '${NumberFormat.decimalPattern().symbols.DECIMAL_SEP}$fraction';
  return '${minor < 0 ? '−' : ''}${symbolOf(currency)}$whole$rest';
}

/// Typed text ("1234.5") as minor units. Null when it is zero or not an amount in this currency.
int? toMinor(String typed, String currency) {
  final places = decimalsOf(currency);
  final match = RegExp(r'^(\d*)(?:\.(\d*))?$').firstMatch(typed);
  final fraction = match?[2] ?? '';
  if (match == null || fraction.length > places) return null;
  final minor = int.tryParse(match[1]! + fraction.padRight(places, '0'));
  return minor == 0 ? null : minor;
}

/// The amount after pressing a key: a digit, "." or "<" to delete. Keys that make no sense change nothing.
String press(String typed, String key, String currency) {
  if (key == '<') return typed.isEmpty ? '' : typed.substring(0, typed.length - 1);
  final [whole, ...rest] = typed.split('.');
  if (key == '.') return rest.isNotEmpty || decimalsOf(currency) == 0 ? typed : '${typed.isEmpty ? '0' : typed}.';
  if (rest.isNotEmpty) return rest.first.length < decimalsOf(currency) ? '$typed$key' : typed;
  if (whole == '0') return key;
  return whole.length < 10 ? '$typed$key' : typed;
}

/// What was typed so far, grouped for reading: "1234.5" → "1,234.5".
String showTyped(String typed) {
  if (typed.isEmpty) return '0';
  final [whole, ...rest] = typed.split('.');
  return _group(whole) + (rest.isEmpty ? '' : NumberFormat.decimalPattern().symbols.DECIMAL_SEP + rest.first);
}

/// An amount from a text field, where people also type spaces and commas. Null when it isn't one.
int? parseMinor(String text, String currency, {bool negative = false}) {
  final plain = text.replaceAll(RegExp(r'[\s,]'), '').replaceFirst('−', '-');
  final minus = plain.startsWith('-');
  final match = RegExp(r'^(\d*)(?:\.(\d*))?$').firstMatch(minus ? plain.substring(1) : plain);
  final places = decimalsOf(currency);
  if (match == null || (minus && !negative) || ((match[1] ?? '') + (match[2] ?? '')).isEmpty || (match[2] ?? '').length > places) return null;
  final minor = int.tryParse(match[1]! + (match[2] ?? '').padRight(places, '0'));
  return minor == null ? null : minus ? -minor : minor;
}

/// Minor units as they would be typed: 125050 → "1250.50", 125000 → "1250".
String toText(int minor, String currency) {
  final places = decimalsOf(currency);
  final digits = minor.abs().toString().padLeft(places + 1, '0');
  final fraction = digits.substring(digits.length - places);
  return '${minor < 0 ? '-' : ''}${digits.substring(0, digits.length - places)}${(int.tryParse(fraction) ?? 0) == 0 ? '' : '.$fraction'}';
}

/// For the axis of a chart: 1.2M, 150K.
String shortMoney(int minor, String currency) => NumberFormat.compact(locale: 'en_US').format(minor / BigInt.from(10).pow(decimalsOf(currency)).toInt());

/// On an invoice: always with all decimals, Rs 1,500.00.
String exactMoney(int minor, String currency) {
  final places = decimalsOf(currency);
  final digits = minor.abs().toString().padLeft(places + 1, '0');
  final whole = _group(digits.substring(0, digits.length - places));
  return '${minor < 0 ? '−' : ''}${symbolOf(currency)}$whole${places == 0 ? '' : '${NumberFormat.decimalPattern().symbols.DECIMAL_SEP}${digits.substring(digits.length - places)}'}';
}
