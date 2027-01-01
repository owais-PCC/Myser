// The invoice or credit note as a PDF to send, made on the phone (ADR-032). Looks like the one the website prints.
import 'package:flutter/services.dart' show Uint8List, rootBundle;
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' hide Document;
import 'package:pdf/widgets.dart' as pw show Document;

import 'api/myser_api.dart' hide Problem;
import 'dates.dart';
import 'documents.dart';
import 'money.dart';

/// The tax of each rate on this document.
List<({String name, int minor})> taxesOf(Document doc, List<TaxRate> rates) => [
  for (final id in {for (final l in doc.lines) if (l.taxMinor.value != 0) l.taxRateId!})
    (
      name: switch (rates.where((r) => r.id.value == id).firstOrNull) { final r? => rateName(r.name, r.ratePpm), _ => 'Tax' },
      minor: doc.lines.where((l) => l.taxRateId == id).fold(0, (n, l) => n + l.taxMinor.value),
    ),
];

/// What was paid or credited, as far as there is any.
List<(String, int)> settledOf(Document doc) {
  final credits = words(doc.type).credits;
  final credited = doc.credits.fold(0, (n, c) => n + c.amountMinor.value);
  final paid = doc.payments.fold(0, (n, p) => n + p.amountMinor.value);
  return [
    if (credited > 0) (credits == null ? 'Credited' : 'Used on ${words(credits).many.toLowerCase()}', credited), //
    if (paid > 0) (credits == null ? 'Paid' : 'Paid back', paid),
  ];
}

Future<Uint8List> paper(Document doc, {required Entity entity, Contact? contact, required List<TaxRate> rates}) async {
  Future<Font> font(String name) async => Font.ttf(await rootBundle.load('assets/fonts/$name.ttf'));
  final arabic = await font('NotoNaskhArabic');
  final latin = await font('Geist-Regular');
  final pdf = pw.Document(theme: ThemeData.withFont(base: latin, bold: await font('Geist-SemiBold'), fontFallback: [arabic]));
  const quiet = PdfColor.fromInt(0xff57665f);
  const rule = PdfColor.fromInt(0xffe1e8e4);
  final grey = const TextStyle(color: quiet);
  final strong = TextStyle(fontWeight: FontWeight.bold);
  final currency = doc.currency.value;
  final w = words(doc.type);
  final credits = w.credits;
  final taxed = doc.lines.any((l) => l.taxRateId != null);
  final taxNumber = entity.country == 'AU' ? 'ABN' : 'Tax number';
  // In Australia the official name of a credit note with GST is an adjustment note.
  final estimate = doc.type == DocumentType.estimate;
  final title = estimate || !entity.taxRegistered ? w.one : credits == null ? 'Tax invoice' : entity.country == 'AU' ? 'Adjustment note (credit)' : w.one;
  final state = doc.state == DocumentState.draft ? ' (draft)' : doc.state == DocumentState.void2 ? ' (void)' : '';

  /// Names and addresses may be in Urdu or Arabic.
  /// Their letters only join up when the font is the text's own, not one it falls back to.
  final joined = TextStyle(fontNormal: arabic, fontBold: arabic, fontFallback: [latin]);
  Widget say(String text, {TextStyle? style, TextAlign? align}) =>
      RegExp('[\u0600-\u06ff]').hasMatch(text) ? Text(text, style: joined.merge(style), textAlign: align, textDirection: TextDirection.rtl) : Text(text, style: style, textAlign: align);
  Widget pair(String label, String value, {TextStyle? style, bool line = false}) => Container(
    padding: EdgeInsets.only(top: line ? 7 : 2, bottom: 2), margin: EdgeInsets.only(top: line ? 5 : 0), decoration: line ? const BoxDecoration(border: Border(top: BorderSide(color: rule))) : null,
    child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text(label, style: style ?? grey), SizedBox(width: 24), Text(value, style: style)]),
  );
  Widget cell(Widget child, {bool first = false}) => Padding(padding: EdgeInsets.only(top: 8, bottom: 8, left: first ? 0 : 10), child: child);
  Widget end(String text, [TextStyle? style]) => say(text, style: style, align: TextAlign.right);

  pdf.addPage(MultiPage(
    pageFormat: entity.country == 'US' || entity.country == 'CA' ? PdfPageFormat.letter : PdfPageFormat.a4, margin: const EdgeInsets.all(16 * PdfPageFormat.mm),
    footer: (c) => c.pagesCount == 1 ? SizedBox() : Align(alignment: Alignment.centerRight, child: Text('${c.pageNumber} / ${c.pagesCount}', style: grey)),
    build: (_) => [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            say(entity.name, style: strong.copyWith(fontSize: 15)), SizedBox(height: 3), //
            if (entity.invoiceDetails case final details?) say(details, style: grey),
            if (entity.taxNumber case final number?) Text('$taxNumber: $number', style: grey),
          ]),
        ),
        SizedBox(width: 24),
        Text('$title$state', style: strong.copyWith(fontSize: 20)),
      ]),
      SizedBox(height: 28),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(credits == null && !estimate ? 'Bill to' : 'To', style: grey), say(doc.contactName, style: strong), //
            if (contact?.address case final address?) say(address, style: grey),
            if (contact?.taxNumber case final number?) Text('$taxNumber: $number', style: grey),
          ]),
        ),
        SizedBox(width: 24),
        SizedBox(
          width: 190,
          child: Column(children: [
            pair('Number', doc.number ?? 'On issuing'), pair('Date', showDate(doc.issueDate)), //
            if (doc.estimateNumber case final number?) pair('Estimate', number),
            if (credits == null) pair(estimate ? 'Valid until' : 'Due', showDate(doc.dueDate)) else if (doc.correctsNumber case final number?) pair('For ${words(credits).lower}', number),
          ]),
        ),
      ]),
      SizedBox(height: 28),
      Table(
        border: const TableBorder(horizontalInside: BorderSide(color: rule), bottom: BorderSide(color: rule)),
        columnWidths: {0: const FlexColumnWidth(4), 1: const FlexColumnWidth(0.9), 2: const FlexColumnWidth(1.6), if (taxed) 3: const FlexColumnWidth(1.5), (taxed ? 4 : 3): const FlexColumnWidth(1.9)},
        children: [
          TableRow(repeat: true, children: [cell(Text('Description', style: grey), first: true), cell(end('Qty', grey)), cell(end('Unit price', grey)), if (taxed) cell(end('Tax', grey)), cell(end('Amount', grey))]),
          for (final l in doc.lines)
            TableRow(children: [
              cell(say(l.description), first: true), cell(end(showDecimal(l.quantity))), cell(end(showDecimal(l.unitPrice, currency))), //
              if (taxed) cell(end(l.taxRateId == null ? '–' : rates.where((r) => r.id.value == l.taxRateId).firstOrNull?.name ?? 'Tax')),
              cell(end(exactMoney(l.netMinor.value + (doc.taxInclusive ? l.taxMinor.value : 0), currency))),
            ]),
        ],
      ),
      SizedBox(height: 16),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: doc.notes == null ? SizedBox() : say(doc.notes!)),
        SizedBox(width: 24),
        SizedBox(
          width: 230,
          child: Column(children: [
            if (taxed) pair('Subtotal without tax', exactMoney(doc.subtotalMinor.value, currency)),
            for (final t in taxesOf(doc, rates)) pair(t.name, exactMoney(t.minor, currency)),
            pair('Total ($currency)', exactMoney(doc.totalMinor.value, currency), style: strong),
            for (final (label, minor) in settledOf(doc)) pair(label, exactMoney(-minor, currency)),
            if (state.isEmpty && !estimate) pair(credits == null ? 'Amount due' : 'Credit left', exactMoney(doc.dueMinor.value, currency), style: strong.copyWith(fontSize: 13), line: true),
          ]),
        ),
      ]),
    ],
  ));
  return pdf.save();
}
