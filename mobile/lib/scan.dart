// Finds the amount, the date and the shop in the text of a receipt. The text is read on the phone itself (lib/receipts.dart).
import 'dart:math';

import 'dates.dart';
import 'money.dart';

/// One piece of text and where it stands on the receipt.
typedef Word = ({String text, double left, double top, double bottom});

/// What could be read. `amount` is as it would be typed: "1250.50".
typedef Scan = ({String? amount, String? date, String? payee, String text});

/// Puts pieces that stand next to each other on one line: "TOTAL" and the figure at the other edge belong together.
List<String> rows(List<Word> words) {
  final found = <({double middle, double height, List<Word> words})>[];
  for (final w in [...words]..sort((a, b) => a.top.compareTo(b.top))) {
    final middle = (w.top + w.bottom) / 2;
    final height = w.bottom - w.top;
    final row = found.where((r) => (r.middle - middle).abs() < min(r.height, height) * 0.5).lastOrNull;
    row == null ? found.add((middle: middle, height: height, words: [w])) : row.words.add(w);
  }
  return [for (final r in found) (r.words..sort((a, b) => a.left.compareTo(b.left))).map((w) => w.text.trim()).join(' ')];
}

Scan scan(List<String> rows, {required String currency, required String country, required String today}) =>
    (amount: _amount(rows, currency), date: _date(rows, country, today), payee: _payee(rows), text: rows.join('\n').toLowerCase());

final _figure = RegExp(r'(?<![\d.,])(\d{1,3}(?:[, ]\d{3})+|\d+)(?:\.(\d{1,3}))?(?![\d,]|\.\d|\s*%)');

/// Best first. What the customer pays comes after discounts and tax, so the last match of a kind counts.
final _totals = [
  RegExp(r'\b(grand\s*total|(total|net)\s*(amount\s*)?payable|amount\s*(due|payable)|amt\s*due|balance\s*due|to\s*pay|payable|bill\s*total|net\s*(total|amount|bill))\b', caseSensitive: false),
  RegExp(r'\btotal\b', caseSensitive: false),
  RegExp(r'\bamount\b', caseSensitive: false),
];
final _notTotal = RegExp(r'sub\s*-?total|\b(tax|gst|vat|change|tendered|discount|saving|saved|savings|items?|qty|quantity|points|service\s*charge|tip|previous)\b', caseSensitive: false);
final _notPaid = RegExp(r'\b(change|cash|tendered|received|balance|phone|tel|ph|ntn|strn|invoice|order|receipt|no|abn)\b', caseSensitive: false);

String? _amount(List<String> rows, String currency) {
  final places = decimalsOf(currency);
  String? last(String row) {
    final all = _figure.allMatches(row).map((m) {
      final whole = m[1]!.replaceAll(RegExp(r'[, ]'), '').replaceFirst(RegExp(r'^0+(?=\d)'), '');
      final fraction = (m[2] ?? '').padRight(places, '0').substring(0, places);
      return whole.length > 9 ? null : int.tryParse(fraction) == null || int.parse(fraction) == 0 ? whole : '$whole.$fraction';
    }).nonNulls.where((t) => toMinor(t, currency) != null);
    return all.lastOrNull;
  }

  for (final kind in _totals) {
    String? found;
    for (final (i, row) in rows.indexed) {
      if (!kind.hasMatch(row) || _notTotal.hasMatch(row) && kind != _totals.first) continue;
      found = last(row) ?? (i + 1 < rows.length && !_notTotal.hasMatch(rows[i + 1]) ? last(rows[i + 1]) : null) ?? found;
    }
    if (found != null) return found;
  }
  // No line says total: the largest figure written like money.
  final money = RegExp(r'(rs\.?|pkr|[$₨£€])\s*\d|\d\.\d{2}\b', caseSensitive: false);
  final figures = [for (final r in rows) if (money.hasMatch(r) && !_notPaid.hasMatch(r)) ?last(r)]..sort((a, b) => toMinor(a, currency)!.compareTo(toMinor(b, currency)!));
  return figures.lastOrNull;
}

const _months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

String? _date(List<String> rows, String country, String today) {
  String? check(int year, int month, int day) {
    final y = year < 100 ? 2000 + year : year;
    final d = DateTime(y, month, day);
    final date = isoDate(d);
    // Not a real day, still to come, or too long ago to be what was just bought: read wrongly.
    if (d.month != month || d.day != day || date.compareTo(today) > 0 || date.compareTo(addDays(today, -400)) < 0) return null;
    return date;
  }

  for (final row in rows) {
    if (RegExp(r'\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b').firstMatch(row) case final m?) {
      if (check(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!)) case final date?) return date;
    }
    if (RegExp(r'\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b').firstMatch(row) case final m?) {
      final (a, b, y) = (int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
      final date = country == 'US' ? check(y, a, b) ?? check(y, b, a) : check(y, b, a) ?? check(y, a, b);
      if (date != null) return date;
    }
    final named = _months.join('|');
    if (RegExp('\\b(\\d{1,2})[\\s-]*($named)[a-z]*[\\s,.-]*(\\d{4}|\\d{2})\\b', caseSensitive: false).firstMatch(row) case final m?) {
      if (check(int.parse(m[3]!), _months.indexOf(m[2]!.toLowerCase()) + 1, int.parse(m[1]!)) case final date?) return date;
    }
    if (RegExp('\\b($named)[a-z]*\\.?\\s*(\\d{1,2})[\\s,]+(\\d{4})\\b', caseSensitive: false).firstMatch(row) case final m?) {
      if (check(int.parse(m[3]!), _months.indexOf(m[1]!.toLowerCase()) + 1, int.parse(m[2]!)) case final date?) return date;
    }
  }
  return null;
}

final _notShop = RegExp(r'^(receipt|sales?\b|invoice|tax|bill|date|time|total|amount|cash|change|thank|welcome|have a|tel|ph\b|phone|fax|www|http|email|customer|original|duplicate|copy|ntn|strn|abn|order|table|token|pos\b)', caseSensitive: false);

/// The shop stands at the top, in the first line that is a name.
String? _payee(List<String> rows) {
  for (final row in rows.take(6)) {
    final name = row.replaceAll(RegExp(r'''[^\p{L}\p{N}\s&'.-]''', unicode: true), '').replaceAll(RegExp(r'\s+'), ' ').trim();
    final letters = name.replaceAll(RegExp(r'[^\p{L}]', unicode: true), '').length;
    if (letters < 3 || letters < name.length / 2 || name.length > 50 || _notShop.hasMatch(name)) continue;
    // Shouting is for the shop's own sign.
    return name == name.toUpperCase() ? name.toLowerCase().replaceAllMapped(RegExp(r'(^|[\s&.-])(\p{L})', unicode: true), (m) => '${m[1]}${m[2]!.toUpperCase()}') : name;
  }
  return null;
}

/// Words that tell what was bought, by the names the starter categories have.
const _hints = {
  'food': 'restaurant cafe pizza burger kfc mcdonald coffee latte tea chai biryani karahi tikka naan roti kebab foodpanda grill',
  'eating out': 'restaurant dine-in takeaway cafe pizza burger kfc mcdonald coffee waiter karahi biryani foodpanda',
  'groceries': 'carrefour metro imtiaz naheed al-fatah hyperstar supermarket mart woolworths coles aldi milk bread eggs flour rice sugar ghee atta vegetable fruit yogurt',
  'snacks': 'chips biscuit candy popcorn nimko kurkure lays chocolate wafer',
  'fuel': 'petrol diesel cng fuel shell pso caltex attock hascol byco litre filling',
  'fuel & transport': 'petrol diesel cng fuel shell pso caltex litre uber careem taxi parking toll',
  'transport': 'uber careem bykea indrive taxi fare bus train parking toll',
  'health': 'pharmacy clinic hospital medicine chemist laboratory doctor tablet syrup capsule dental',
  'clothes': 'fashion garments apparel khaadi outfitters gul ahmed sapphire alkaram bonanza shirt trouser jeans kurta shalwar',
  'utilities': 'electricity k-electric lesco wapda sngpl ssgc ptcl water gas broadband',
  'phone & internet': 'ptcl jazz zong telenor ufone broadband internet telstra optus',
  'self care': 'shampoo soap salon barber haircut lotion toothpaste perfume',
  'household': 'detergent bleach tissue cleaner broom bulb battery',
  'education': 'school university college tuition academy books stationery',
  'entertainment': 'cinema movie ticket theatre museum',
  'subscriptions': 'netflix spotify youtube subscription membership icloud',
  'travel': 'hotel airline flight airbnb booking luggage',
  'travel & meals': 'hotel airline flight restaurant cafe taxi',
  'office supplies': 'stationery paper printer ink toner pens',
  'charity': 'donation zakat sadqa edhi charity',
};

/// The name of the category whose words appear most, among those there are.
String? guessCategory(String text, Iterable<String> names) {
  (String, int)? best;
  for (final name in names) {
    final hits = (_hints[name.toLowerCase()] ?? '').split(' ').where((w) => w.isNotEmpty && RegExp('\\b${RegExp.escape(w)}').hasMatch(text)).length;
    if (hits > (best?.$2 ?? 0)) best = (name, hits);
  }
  return best?.$1;
}
