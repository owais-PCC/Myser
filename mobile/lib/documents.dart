// The words and rules of invoices, bills and credits. Same as web/src/lib/documents.ts.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import 'api/myser_api.dart' hide Problem;
import 'data.dart';
import 'money.dart';

/// `sale`: for our customer, not from our vendor. `credits`: for a credit, what it can be used on.
/// `credit`: for an invoice or bill, its kind of credit.
typedef Words = ({String one, String lower, String many, String contact, String issue, bool sale, DocumentType? credits, DocumentType? credit});

Words words(DocumentType type) => switch (type) {
  DocumentType.bill => (one: 'Bill', lower: 'bill', many: 'Bills', contact: 'Vendor', issue: 'Record bill', sale: false, credits: null, credit: DocumentType.vendorCredit),
  DocumentType.creditNote => (one: 'Credit note', lower: 'credit note', many: 'Credit notes', contact: 'Customer', issue: 'Issue credit note', sale: true, credits: DocumentType.invoice, credit: null),
  DocumentType.vendorCredit => (one: 'Vendor credit', lower: 'vendor credit', many: 'Vendor credits', contact: 'Vendor', issue: 'Record credit', sale: false, credits: DocumentType.bill, credit: null),
  DocumentType.estimate => (one: 'Estimate', lower: 'estimate', many: 'Estimates', contact: 'Customer', issue: '', sale: true, credits: null, credit: null),
  _ => (one: 'Invoice', lower: 'invoice', many: 'Invoices', contact: 'Customer', issue: 'Issue invoice', sale: true, credits: null, credit: DocumentType.creditNote),
};

/// `state` as the API writes it.
String stateLabel(DocumentType type, String state) {
  final credit = words(type).credits != null;
  return switch (state) { 'draft' => 'Draft', 'open' => type == DocumentType.estimate ? 'Waiting' : credit ? 'Available' : 'Unpaid', 'overdue' => 'Overdue', 'paid' => credit ? 'Used up' : 'Paid', 'void' => 'Void', 'accepted' => 'Accepted', 'declined' => 'Declined', 'expired' => 'Expired', 'invoiced' => 'Invoiced', _ => state };
}

/// Whether paying it brings money in. Paying back a credit goes the other way.
bool paysIn(DocumentType type) => type == DocumentType.invoice || type == DocumentType.vendorCredit;

/// A quantity or price as the API takes it: "1,250.5" → "1250.5". Null if it isn't a number it accepts.
String? decimal(String text, {required int wholeDigits, bool negative = false}) {
  final match = RegExp(r'^(-?)(\d*)(?:\.(\d*))?$').firstMatch(text.replaceAll(RegExp(r'[\s,]'), '').replaceFirst('−', '-'));
  if (match == null || '${match[2]}${match[3] ?? ''}'.isEmpty || (match[1]!.isNotEmpty && !negative)) return null;
  final trimmed = match[2]!.replaceFirst(RegExp(r'^0+(?=\d)'), '');
  final whole = trimmed.isEmpty ? '0' : trimmed;
  final fraction = (match[3] ?? '').replaceFirst(RegExp(r'0+$'), '');
  if (whole.length > wholeDigits || fraction.length > 6) return null;
  return '${match[1]}$whole${fraction.isEmpty ? '' : '.$fraction'}';
}

/// Decimal text for reading. Shows every digit, and a price at least with the currency's own decimals.
String showDecimal(String text, [String? currency]) {
  final minus = text.startsWith('-');
  final [whole, ...rest] = (minus ? text.substring(1) : text).split('.');
  final fraction = (rest.firstOrNull ?? '').replaceFirst(RegExp(r'0+$'), '').padRight(currency == null ? 0 : decimalsOf(currency), '0');
  return '${minus ? '−' : ''}${NumberFormat.decimalPattern().format(int.parse(whole))}${fraction.isEmpty ? '' : '${NumberFormat.decimalPattern().symbols.DECIMAL_SEP}$fraction'}';
}

/// 100000 → "10%"
String percent(int ppm) => '${showDecimal('${ppm ~/ 10000}.${'${ppm % 10000}'.padLeft(4, '0')}')}%';

/// "10" or "17.5" percent as parts per million, or null.
int? toPpm(String text) {
  final value = decimal(text.replaceFirst('%', ''), wholeDigits: 3);
  if (value == null) return null;
  final [whole, ...rest] = value.split('.');
  final fraction = rest.firstOrNull ?? '';
  if (fraction.length > 4) return null;
  final ppm = int.parse(whole + fraction.padRight(4, '0'));
  return ppm <= 1000000 ? ppm : null;
}

/// "GST (10%)", but not twice when the name already says it.
String rateName(String name, int ppm) => ppm > 0 && !name.contains('%') ? '$name (${percent(ppm)})' : name;

/// Which kind the invoices tab shows. The add button makes one of these.
final documentTypeProvider = NotifierProvider<ShownType, DocumentType>(ShownType.new);

class ShownType extends Notifier<DocumentType> {
  @override
  DocumentType build() {
    ref.watch(entityProvider.select((e) => e.id.value));
    return DocumentType.invoice;
  }

  void show(DocumentType type) => state = type;
}
