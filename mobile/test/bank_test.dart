import 'dart:convert';

import 'package:flutter_test/flutter_test.dart' hide Fake;
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';

import 'server.dart';

Map<String, Object?> line(String name, int amount, {String state = 'open', Map<String, Object?>? transaction, Map<String, Object?>? document, String? category, bool sure = false}) => {
  'id': name, 'account_id': 'Cash', 'currency': 'PKR', 'date': '2026-10-02', 'amount_minor': amount, 'description': 'POS 1 ${name.toUpperCase()}', 'payee': name, 'state': state, //
  'suggestion': {'sure': sure, 'transaction': ?transaction, 'document': ?document, 'category_id': category},
};
Map<String, Object?> entry(String label) => {'id': label, 'kind': 'expense', 'date': '2026-10-01', 'label': label, 'category_id': 'Food'};

/// Knows one bank file, and the lines it has.
class Bank extends Fake {
  Bank(this.lines, {this.imported = true, this.columns = true});
  final List<Map<String, Object?>> lines;
  bool imported;

  /// Whether the columns are understood without help.
  final bool columns;
  final sent = <(String, Object?)>[];
  final checks = <Map<String, Object?>>[];

  /// What the books changed by since the checks.
  int changed = 0;
  int? failAfter;

  @override
  http.Response? instead(http.Request r) {
    final path = r.url.path.replaceFirst('/v1/entities/$id', '');
    final body = r.body.isEmpty ? null : jsonDecode(r.body) as Map<String, Object?>;
    if (r.method != 'GET' && path != '/bank-imports/preview') sent.add((path, body));
    if ((path == '/bank-imports' || path == '/bank-lines/settle' || path == '/payments' || path == '/bank-checks') && r.method == 'POST' && r.headers['Idempotency-Key'] == null) throw StateError('No key');
    List<Map<String, Object?>> open() => [for (final l in lines) if (l['state'] == 'open') l];
    if (path == '/payments') {
      return http.Response.bytes(utf8.encode(jsonEncode(transaction('Paid', kind: 'payment', direction: 'in'))), 201);
    }
    if (path == '/bank-lines/settle' && failAfter != null && sent.length > failAfter!) return http.Response(jsonEncode({'title': 'The books are locked', 'status': 422, 'code': 'period_locked'}), 422);
    final Object? answer = switch ((r.method, path)) {
      ('GET', '/bank-imports') => {
        'data': [if (imported) {'id': 'F', 'account_id': 'Cash', 'file_name': 'october.csv', 'lines': lines.length, 'open': open().length, 'closing_date': '2026-10-02', 'created_at': '2026-10-03T00:00:00Z'}],
        'open': [if (imported && open().isNotEmpty) {'account_id': 'Cash', 'lines': open().length}],
      },
      ('POST', '/bank-imports/preview') => () {
        final chosen = body!['columns'] as Map<String, Object?>?;
        final known = columns || chosen?['amount'] == 2;
        return {
          'format': 'csv', 'columns': chosen ?? {'date': 0, 'description': 1, 'amount': known ? 2 : null, 'money_in': null, 'money_out': null, 'direction': null, 'day_order': 'dmy', 'reversed': false, 'balance': null, 'by_balance': false},
          'names': ['Date', 'Description', 'Worth'], 'examples': ['02/10/2026', 'POS 1', '-450'], 'lines': known ? 3 : 0, 'new_lines': known ? 3 : 0, 'skipped': 0, 'from': known ? '2026-09-28' : null, 'to': known ? '2026-10-02' : null, //
          'in_minor': 0, 'out_minor': 45000, 'balance_date': '2026-09-30', 'before_balance': known ? 1 : 0, 'misfits': 0, 'closing': {'date': '2026-10-02', 'balance_minor': 955000}, 'sample': [if (known) {'date': '2026-10-02', 'description': 'POS 1 CAREEM', 'amount_minor': -45000}],
        };
      }(),
      ('POST', '/bank-imports') => () { imported = true; return {'id': 'F', 'account_id': 'Cash', 'file_name': 'october.csv', 'lines': 2, 'open': 2, 'closing_date': '2026-10-02', 'created_at': '2026-10-03T00:00:00Z'}; }(),
      ('GET', '/bank-checks') => {'data': [for (final (i, c) in checks.indexed) {'id': 'C$i', ...c, 'waiting': (c['waiting']! as List).length, 'difference_minor': changed, 'created_at': '2026-10-03T00:00:00Z'}]},
      ('GET', '/bank-checks/compare') => {
        'currency': 'PKR', 'books_minor': 900000, 'bank_minor': r.url.queryParameters['date'] == '2026-10-02' ? 955000 : null, 'open_lines': open().length, 'open_minor': 100, //
        'unseen': [{'id': 'Cheque', 'kind': 'expense', 'date': '2026-10-01', 'label': 'Cheque to the tailor', 'effect_minor': -55000}, {'id': 'Other', 'kind': 'transfer', 'date': '2026-09-30', 'label': null, 'effect_minor': 200}],
      },
      ('POST', '/bank-checks') => () { checks.insert(0, body!); return {'id': 'C', ...body, 'waiting': 1, 'difference_minor': 0, 'created_at': '2026-10-03T00:00:00Z'}; }(),
      ('GET', '/bank-lines') => {'data': r.url.queryParameters['state'] == 'done' ? [for (final l in lines) if (l['state'] != 'open') l] : open(), 'next_cursor': null},
      ('POST', '/bank-lines/settle') => () {
        for (final s in (body!['lines']! as List).cast<Map<String, Object?>>()) {
          lines.firstWhere((l) => l['id'] == s['id'])
            ..['state'] = s['category_id'] == null ? 'matched' : 'added'
            ..['transaction'] = entry('Careem');
        }
        return '';
      }(),
      ('POST', final p) when p.startsWith('/bank-lines/') => () { lines.firstWhere((l) => p.contains('/${l['id']}/'))['state'] = p.endsWith('ignore') ? 'ignored' : 'open'; return ''; }(),
      _ => null,
    };
    if (answer == null) return null;
    return answer == '' ? http.Response('', 204) : http.Response.bytes(utf8.encode(jsonEncode(answer)), r.method == 'POST' && (path == '/bank-imports' || path == '/bank-checks') ? 201 : 200);
  }
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder.first);
  await tester.pumpAndSettle();
  await tester.tap(finder.first);
  await tester.pumpAndSettle();
}

Future<void> openBank(WidgetTester tester, Bank fake, {Size size = const Size(360, 740), double text = 1, FakePhone phone = const FakePhone()}) async {
  await open(tester, fake, size: size, text: text, phone: phone);
  await tap(tester, dock('More'));
  await tap(tester, find.text('Bank statements'));
}

void main() {
  testWidgets('a file is previewed, and lines from before the stated balance are left out', (tester) async {
    final fake = Bank([line('Careem', -45000), line('Salary Ltd', 900000)], imported: false);
    await openBank(tester, fake);
    await tap(tester, find.text('Choose a file'));
    await tap(tester, find.text('Choose the file from your bank'));
    expect(find.textContaining('3 new lines'), findsOneWidget);
    expect(find.textContaining('1 of these is from up to'), findsOneWidget);
    await tap(tester, find.text('Bring in 2 lines'));
    final (path, body) = fake.sent.single;
    expect(path, '/bank-imports');
    expect(body, containsPair('after', '2026-09-30'));
    expect(utf8.decode(base64Decode((body! as Map)['content'] as String)), 'Date,Description,Amount');
    expect(find.text('To review (2)'), findsOneWidget);
  });

  testWidgets('columns can be chosen when they weren’t understood', (tester) async {
    final fake = Bank([], imported: false, columns: false);
    await openBank(tester, fake);
    await tap(tester, find.text('Choose a file'));
    await tap(tester, find.text('Choose the file from your bank'));
    expect(find.text('Choose the columns first'), findsOneWidget);
    await tap(tester, find.text('Money in and out'));
    await tap(tester, find.text('One column, minus is out'));
    await tap(tester, find.text('Amount'));
    await tap(tester, find.text('Worth'));
    await tap(tester, find.text('Bring in too'));
    await tap(tester, find.text('Bring in 3 lines'));
    final body = fake.sent.single.$2! as Map;
    expect(body['columns'], {'date': 0, 'description': 1, 'amount': 2, 'money_in': null, 'money_out': null, 'direction': null, 'day_order': 'dmy', 'reversed': false, 'balance': null, 'by_balance': false});
    expect(body.containsKey('after'), isFalse);
  });

  testWidgets('a category fills in the same shop, and what is sure is confirmed together', (tester) async {
    final fake = Bank([line('Careem', -45000), line('Bakery', -1000, transaction: entry('Bakery'), sure: true), line('Shell', -2000, transaction: entry('Other')), {...line('Careem', -500), 'id': 'Second'}]);
    await openBank(tester, fake);
    expect(find.textContaining('Confirm'), findsNothing);
    await tap(tester, find.text('Choose a category'));
    await tap(tester, find.text('Food'));
    await tap(tester, find.text('Confirm 3'));
    expect(fake.sent.single.$2, {'lines': [{'id': 'Careem', 'category_id': 'Food', 'payee': 'Careem'}, {'id': 'Bakery', 'transaction_id': 'Bakery'}, {'id': 'Second', 'category_id': 'Food', 'payee': 'Careem'}]});
    expect(find.text('2 added, 1 matched'), findsOneWidget);
    expect(find.text('Is it this one?'), findsOneWidget);
    await tap(tester, find.text('Done'));
    expect(find.text('Added'), findsNWidgets(2));
    await tap(tester, find.text('Undo'));
    expect(fake.sent.last.$1, '/bank-lines/Careem/reopen');
    await tap(tester, find.text('To review (2)'));
    expect(find.text('Choose a category'), findsNothing);
    expect(find.text('Careem'), findsOneWidget);
  });

  testWidgets('many lines go in parts, and those that failed stay', (tester) async {
    final fake = Bank([for (var i = 0; i < 10; i++) line('Shop $i', -1000 - i, category: 'Food')])..failAfter = 1;
    await openBank(tester, fake);
    await tap(tester, find.text('Confirm 10'));
    expect([for (final (_, body) in fake.sent) ((body! as Map)['lines'] as List).length], [8, 2]);
    expect(find.text('The books are locked'), findsOneWidget);
    expect(find.text('To review (2)'), findsOneWidget);
    expect(find.text('Shop 9'), findsOneWidget);
    expect(find.text('Shop 0'), findsNothing);
  });

  testWidgets('a suggestion can be refused, and a line ignored', (tester) async {
    final fake = Bank([line('Shell', -2000, transaction: entry('Other'))]);
    await openBank(tester, fake);
    await tap(tester, find.byIcon(Icons.close_rounded));
    expect(find.text('Choose a category'), findsOneWidget);
    await tap(tester, find.byIcon(Icons.more_horiz_rounded).last);
    await tap(tester, find.text('Ignore'));
    expect(fake.sent.single.$1, '/bank-lines/Shell/ignore');
    expect(find.text('Everything is dealt with'), findsOneWidget);
    expect(find.text('Check the balance'), findsOneWidget);
  });

  testWidgets('a transfer keeps the account and amount of the bank', (tester) async {
    final fake = Bank([line('Exchange', 50000)]);
    await openBank(tester, fake);
    await tap(tester, find.byIcon(Icons.more_horiz_rounded).last);
    await tap(tester, find.text('Transfer'));
    expect(find.text('Add transfer'), findsOneWidget);
    expect(find.widgetWithText(TextField, 'Arrives as (PKR)'), findsOneWidget);
    await type(tester, '200');
    await tap(tester, find.text('Save'));
    final (path, body) = fake.requests.where((r) => r.method == 'POST').map((r) => (r.url.path, jsonDecode(r.body) as Map)).single;
    expect(path, endsWith('/transfers'));
    expect(body, allOf(containsPair('bank_line_id', 'Exchange'), containsPair('from_account_id', 'Dollars'), containsPair('to_account_id', 'Cash'), containsPair('amount_minor', 20000), containsPair('received_minor', 50000)));
  });

  testWidgets('adding with details has to come to what the bank says', (tester) async {
    final fake = Bank([line('Careem', -45000, category: 'Food')]);
    await openBank(tester, fake);
    await tap(tester, find.byIcon(Icons.more_horiz_rounded).last);
    await tap(tester, find.text('Add with details'));
    await tester.tap(find.byIcon(Icons.backspace_outlined));
    await tester.pump();
    await tap(tester, find.text('Save'));
    expect(find.textContaining('as your bank says'), findsOneWidget);
    await type(tester, '0');
    await tap(tester, find.text('Save'));
    final body = jsonDecode(fake.requests.lastWhere((r) => r.method == 'POST').body) as Map;
    expect(body, allOf(containsPair('bank_line_id', 'Careem'), containsPair('date', '2026-10-02'), containsPair('payee', 'Careem'), containsPair('account_id', 'Cash')));
  });

  testWidgets('an invoice is paid by the line', (tester) async {
    final fake = Bank([line('Cafe', 50000, document: {'id': 'INV', 'type': 'invoice', 'number': 'INV-1', 'contact_name': 'Corner Cafe'})]);
    await openBank(tester, fake);
    expect(find.text('Pays invoice INV-1'), findsOneWidget);
    await tap(tester, find.text('Record'));
    final sent = fake.requests.lastWhere((r) => r.method == 'POST');
    expect(sent.url.path, endsWith('/payments'));
    expect(jsonDecode(sent.body), {'date': '2026-10-02', 'account_id': 'Cash', 'documents': [{'document_id': 'INV', 'amount_minor': 50000}], 'bank_line_id': 'Cafe'});
  });

  testWidgets('a locked PDF is opened on the phone, and only its words are sent', (tester) async {
    final fake = Bank([line('Careem', -45000)], imported: false);
    await openBank(tester, fake, phone: const FakePhone(file: '%PDF-1.7 locked'));
    await tap(tester, find.text('Choose a file'));
    await tap(tester, find.text('Choose the file from your bank'));
    await tester.enterText(find.byType(TextField), 'wrong');
    await tester.pump();
    await tap(tester, find.text('Open'));
    expect(find.text('That isn’t the password. Try again.'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'secret');
    await tester.pump();
    await tap(tester, find.text('Open'));
    expect(find.textContaining('Every line fits the running balance'), findsOneWidget);
    await tap(tester, find.text('Bring in 2 lines'));
    expect(utf8.decode(base64Decode((fake.sent.single.$2! as Map)['content'] as String)), '{"pages":[]}');
    expect(fake.requests.any((r) => r.body.contains('secret')), isFalse);
  });

  testWidgets('the books are compared with the bank', (tester) async {
    final fake = Bank([{...line('Careem', -45000), 'state': 'added', 'transaction': entry('Careem')}]);
    await openBank(tester, fake);
    await tap(tester, find.text('Check the balance'));
    expect(find.text('Your bank has Rs 550 more'), findsOneWidget);
    expect(find.textContaining('exactly the difference'), findsOneWidget);
    expect(find.text('Not matching yet'), findsOneWidget);
    await tap(tester, find.text('Cheque to the tailor'));
    expect(find.text('They match'), findsOneWidget);
    await tap(tester, find.text('Mark as checked'));
    expect(fake.sent.single.$1, '/bank-checks');
    expect(fake.sent.single.$2, {'account_id': 'Cash', 'date': '2026-10-02', 'balance_minor': 955000, 'waiting': ['Cheque']});
    expect(find.textContaining('Matches your bank up to'), findsOneWidget);
  });

  testWidgets('what remains is recorded with a balance that leaves out what the bank doesn’t have', (tester) async {
    final fake = Bank([])..changed = 5000..checks.add({'account_id': 'Cash', 'date': '2026-09-02', 'balance_minor': 1, 'waiting': <String>[]});
    await openBank(tester, fake);
    await tap(tester, find.textContaining('Changed by Rs 50 since'));
    await tap(tester, find.text('Transfer'));
    await tap(tester, find.text('Record the difference'));
    await tap(tester, find.text('Save'));
    expect(fake.requests.lastWhere((r) => r.method == 'POST').body, allOf(contains('"balance_minor":955200'), contains('"date":"2026-10-02"')));
  });

  for (final (size, text) in const [(Size(320, 640), 1.0), (Size(360, 740), 2.0)]) {
    testWidgets('fits a screen ${size.width} wide with text × $text', (tester) async {
      await openBank(tester, Bank([line('A very long name of a shop in Karachi', -123456789, category: 'Food'), line('Bakery', -1000, transaction: entry('A very long name of a shop'), sure: true), {...line('Old', -5), 'state': 'ignored'}]), size: size, text: text);
      await tap(tester, find.text('Done'));
      await tap(tester, find.byTooltip('Imported files'));
      expect(find.text('october.csv'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tap(tester, find.textContaining('Check against'));
      await tap(tester, find.text('Cheque to the tailor'));
      expect(find.text('They match'), findsOneWidget);
    });
  }
}
