import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart' hide Fake;
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:myserly/screens/document.dart';
import 'package:myserly/api/myser_api.dart' hide Problem;
import 'package:myserly/dates.dart';
import 'package:myserly/main.dart';
import 'package:myserly/paper.dart';
import 'package:myserly/screens/add.dart';

import 'server.dart';

Map<String, Object?> sent(Fake fake, String method) => jsonDecode(fake.requests.lastWhere((r) => r.method == method).body) as Map<String, Object?>;

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder.first);
  await tester.pumpAndSettle();
  await tester.tap(finder.first);
  await tester.pumpAndSettle();
}

Future<void> edit(WidgetTester tester, Fake fake) async {
  await open(tester, fake);
  await tester.tap(dock('Transactions'));
  await tester.pumpAndSettle();
  await tap(tester, find.text('Bakery').last);
  await tap(tester, find.text('Edit'));
}

/// Counts the income saved, in the month it is for.
class Live extends Fake {
  int income = 0;

  @override
  http.Response? instead(http.Request r) {
    if (r.method == 'POST' && r.url.path.endsWith('/transactions')) {
      income += (((jsonDecode(r.body) as Map)['splits'] as List).first as Map)['amount_minor'] as int;
    }
    if (!r.url.path.endsWith('/summary')) return null;
    final now = r.url.queryParameters['from']!.startsWith(today().substring(0, 7));
    return http.Response(jsonEncode({'from': r.url.queryParameters['from'], 'to': r.url.queryParameters['to'], 'income_minor': now ? income : 0, 'spending_minor': 0, 'saved_minor': 0, 'net_worth_minor': 0, 'categories': <Object?>[], 'months': <Object?>[]}), 200);
  }
}

const receipt = [
  (text: 'IMTIAZ SUPER MARKET', left: 10.0, top: 0.0, bottom: 20.0), (text: 'Sub Total', left: 10.0, top: 40.0, bottom: 60.0), (text: '1,200.00', left: 200.0, top: 41.0, bottom: 61.0), //
  (text: 'TOTAL', left: 10.0, top: 70.0, bottom: 90.0), (text: '1,404.00', left: 200.0, top: 72.0, bottom: 92.0),
];

void main() {
  testWidgets('changing only words keeps the record, changing the money replaces it', (tester) async {
    final fake = Fake();
    await edit(tester, fake);
    await tester.enterText(find.widgetWithText(TextField, 'Notes (optional)'), 'Bread');
    await tap(tester, find.text('Save'));
    expect(sent(fake, 'PATCH'), {'payee': 'Bakery', 'notes': 'Bread', 'receipt_ids': <Object?>[]});
    expect(fake.requests.where((r) => r.method == 'POST'), isEmpty);

    await tap(tester, find.text('Bakery').last);
    await tap(tester, find.text('Edit'));
    await tester.tap(find.byIcon(Icons.backspace_outlined));
    await type(tester, '1');
    await tap(tester, find.text('Save'));
    expect((sent(fake, 'POST')['splits']! as List).single, {'category_id': 'Food', 'amount_minor': 45100});
  });

  testWidgets('an amount can be split between categories', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    await tap(tester, dock('Add'));
    await type(tester, '100');
    await tester.tap(find.text('Food'));
    await tester.pumpAndSettle();
    await tap(tester, find.widgetWithText(ActionChip, 'Split'));
    await type(tester, '20');
    await tap(tester, find.text('Save'));
    expect(find.text('Choose a category'), findsOneWidget);
    expect(find.text('Rs 120 in all'), findsOneWidget);
    await tap(tester, find.text('Food'));
    await tap(tester, find.text('Save'));
    expect(sent(fake, 'POST')['splits'], [{'category_id': 'Food', 'amount_minor': 10000}, {'category_id': 'Food', 'amount_minor': 2000}]);
  });

  testWidgets('a transfer to another currency asks what arrives', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    await tap(tester, dock('Add'));
    await tap(tester, find.text('Transfer'));
    await type(tester, '2800');
    await tap(tester, find.text('Save'));
    expect(find.text('Choose where it goes'), findsOneWidget);
    await tap(tester, find.text('Choose an account'));
    expect(find.widgetWithText(ListTile, 'Cash'), findsNothing);
    await tap(tester, find.text('Dollars'));
    await tap(tester, find.text('Save'));
    expect(find.text('Enter how much arrives'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Arrives as (USD)'), '10');
    await tap(tester, find.text('Save'));
    final body = sent(fake, 'POST');
    expect(body, containsPair('from_account_id', 'Cash'));
    expect(body, containsPair('received_minor', 1000));
    expect(body, containsPair('amount_minor', 280000));
    expect(body.containsKey('base_total_minor'), isFalse);
  });

  testWidgets('a receipt fills in what is empty and is attached', (tester) async {
    final fake = Fake();
    await open(tester, fake, phone: const FakePhone(words: receipt));
    await tap(tester, dock('Add'));
    await tap(tester, find.widgetWithText(ActionChip, 'Receipt'));
    await tap(tester, find.text('Take a photo'));
    expect(find.textContaining('Filled in from the receipt'), findsOneWidget);
    await tap(tester, find.text('Food'));
    await tap(tester, find.text('Save'));
    final body = sent(fake, 'POST');
    expect((body['splits']! as List).single, containsPair('amount_minor', 140400));
    expect(body, containsPair('payee', 'Imtiaz Super Market'));
    expect(body['receipt_ids'], hasLength(1));
  });

  testWidgets('shared receipts are asked about one after the other, with what paid for them', (tester) async {
    final fake = Fake();
    final phone = FakePhone(words: receipt, waiting: ['1', '2']);
    await open(tester, fake, phone: phone);
    expect(find.byType(AddScreen), findsOneWidget);
    await tap(tester, find.text('Food'));
    await tap(tester, find.text('Save'));
    expect(find.text('Choose what it was paid from'), findsOneWidget);
    expect(phone.waiting, ['1', '2']);
    await tap(tester, find.widgetWithText(ChoiceChip, 'Cash'));
    await tap(tester, find.text('Save'));
    final body = jsonDecode(fake.requests.lastWhere((r) => r.url.path.endsWith('/transactions') && r.method == 'POST').body) as Map<String, Object?>;
    expect(body, containsPair('account_id', 'Cash'));
    expect(body['receipt_ids'], hasLength(1));
    expect(phone.waiting, ['2']);

    // The next one is closed without saving, and stays.
    expect(find.byType(AddScreen), findsOneWidget);
    await tap(tester, find.byType(CloseButton));
    expect(find.byType(AddScreen), findsNothing);
    await tap(tester, find.text('1 receipt to check'));
    await tap(tester, find.text('Tap to check and save'));
    expect(find.byType(AddScreen), findsOneWidget);
    await tap(tester, find.byType(CloseButton));
    await tap(tester, find.byTooltip('Remove receipt 1'));
    await tap(tester, find.text('Remove'));
    expect(phone.waiting, isEmpty);
    expect(find.text('All checked'), findsOneWidget);
  });

  testWidgets('income shows on the overview as soon as it is saved, also after looking at another month', (tester) async {
    final fake = Live();
    await open(tester, fake, motion: true);
    expect(find.text('Nothing came in yet'), findsOneWidget);
    await tester.tap(dock('Add'));
    await wait(tester);
    await tester.tap(find.text('Income'));
    await wait(tester);
    await tester.tap(find.text('Salary'));
    await type(tester, '5000');
    await tester.tap(find.text('Save'));
    await wait(tester, 3000);
    expect(find.text('of Rs 5,000 that came in'), findsOneWidget);
    await tester.tap(find.byTooltip('Previous month'));
    await wait(tester);
    expect(find.textContaining('Nothing came in during '), findsOneWidget);
    await tester.tap(find.byTooltip('Next month'));
    await wait(tester);
    expect(find.text('of Rs 5,000 that came in'), findsOneWidget);
  });

  testWidgets('a bank is added while adding an expense, and then used', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    await tap(tester, dock('Add'));
    final add = find.widgetWithText(ActionChip, 'Add account');
    await tester.ensureVisible(add);
    await tap(tester, add);
    await tester.enterText(find.widgetWithText(TextField, 'Name'), 'Corner Bank');
    await tap(tester, find.text('Save').last);
    expect(sent(fake, 'POST'), containsPair('subtype', 'bank'));
    expect(tester.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, 'Corner Bank')).selected, isTrue);
  });

  testWidgets('a monthly limit shows what is left', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    await tap(tester, dock('Budgets'));
    await tap(tester, find.text('Set a limit'));
    await tester.enterText(find.byType(TextField).last, '1,000');
    await tap(tester, find.text('Save'));
    expect(sent(fake, 'PUT'), containsPair('amount_minor', 100000));
    expect(find.text('Rs 550 left'), findsOneWidget);
    await tap(tester, dock('Overview'));
    expect(find.text('Rs 550 left of your limit'), findsOneWidget);
  });

  testWidgets('in shared books everyone sees who added something', (tester) async {
    await open(tester, Fake(members: ['Ali Khan', 'Sara Khan']));
    await tap(tester, dock('Transactions'));
    expect(find.textContaining('· Ali'), findsOneWidget);
    await tap(tester, find.text('Bakery'));
    expect(find.text('Added by'), findsOneWidget);
  });

  testWidgets('an estimate is accepted and becomes an invoice', (tester) async {
    final fake = Recorded();
    await open(tester, fake);
    await tap(tester, dock('More'));
    await tap(tester, find.text('Harbour Coffee'));
    await tap(tester, dock('Invoices'));
    await tap(tester, find.text('Estimates'));
    expect(dock('New estimate'), findsOneWidget);
    expect(find.text('Waiting'), findsOneWidget);
    await tap(tester, find.textContaining('EST-0001'));
    expect(find.text('Valid until'), findsOneWidget);
    expect(find.text('Amount due'), findsNothing);
    expect(find.text('Record payment'), findsNothing);
    Future<void> press(String label) async {
      await tester.scrollUntilVisible(find.text(label), 120, scrollable: find.descendant(of: find.byType(DocumentPage), matching: find.byType(Scrollable)).first);
      await tap(tester, find.text(label));
    }
    await press('Accepted');
    expect([fake.sent.single.method, jsonDecode(fake.sent.single.body)], ['PUT', {'answer': 'accepted'}]);
    await press('Make invoice');
    expect(find.text('New invoice'), findsOneWidget);
    expect(find.textContaining('Filled in from estimate EST-0001'), findsOneWidget);
    await tap(tester, find.text('Save draft'));
    final body = jsonDecode(fake.sent.last.body) as Map<String, Object?>;
    expect(body, allOf(containsPair('type', 'invoice'), containsPair('estimate_id', '01MB7K9K98G0X4JWYM8S8MNMZZ'), containsPair('lines', isNotEmpty)));
  });

  testWidgets('a business adds everything from one menu', (tester) async {
    await open(tester, Recorded());
    await tap(tester, dock('More'));
    await tap(tester, find.text('Harbour Coffee'));
    for (final (item, shown) in [('Estimate', 'New estimate'), ('Bill', 'New bill'), ('Pay a bill', 'Unpaid bills'), ('Receive payment', 'Unpaid invoices'), ('Credit note', 'New credit note'), ('Contact', 'Add contact')]) {
      await tap(tester, dock('Add something new'));
      await tester.ensureVisible(find.text(item));
      await tap(tester, find.text(item));
      expect(find.text(shown), findsOneWidget);
      Navigator.of(tester.element(find.text(shown))).pop();
      await tester.pumpAndSettle();
    }
  });

  testWidgets('an invoice is written, with the total shown before saving', (tester) async {
    final fake = Recorded();
    await open(tester, fake);
    await tap(tester, dock('More'));
    await tap(tester, find.text('Harbour Coffee'));
    await tap(tester, dock('Invoices'));
    await tap(tester, dock('New invoice'));
    await tap(tester, find.text('Save draft'));
    expect(find.text('Choose a customer'), findsOneWidget);
    expect(find.text('Check the fields marked in red.'), findsOneWidget);
    await tap(tester, find.text('Customer'));
    await tap(tester, find.text('Corner Cafe').last);
    await tester.enterText(find.widgetWithText(TextField, 'Description'), 'Beans');
    await tester.enterText(find.widgetWithText(TextField, 'Quantity'), '3');
    await tester.enterText(find.widgetWithText(TextField, 'Unit price'), '1.005');
    await tester.pumpAndSettle();
    expect(find.text(r'A$3.32'), findsOneWidget);
    await tap(tester, find.text('Save draft'));
    final body = jsonDecode(fake.sent.single.body) as Map<String, Object?>;
    expect((body['lines']! as List).single, allOf(containsPair('quantity', '3'), containsPair('unit_price', '1.005')));
    expect(body, containsPair('type', 'invoice'));
  });

  testWidgets('books are only deleted after typing their name', (tester) async {
    final fake = Recorded();
    await open(tester, fake);
    await tap(tester, dock('More'));
    await tap(tester, find.text('Settings and members'));
    expect(find.textContaining('Delete my login'), findsNothing);
    await tester.scrollUntilVisible(find.text('Delete books or login'), 200, scrollable: find.byType(Scrollable).last);
    await tap(tester, find.text('Delete books or login'));
    await tap(tester, find.text('Delete these books'));
    await tap(tester, find.text('Delete permanently'));
    expect(fake.sent, isEmpty);
    await tester.enterText(find.byType(TextField).last, 'hom');
    await tester.pumpAndSettle();
    await tap(tester, find.text('Delete permanently'));
    expect(fake.sent, isEmpty);
    await tester.enterText(find.byType(TextField).last, 'home ');
    await tester.pumpAndSettle();
    await tap(tester, find.text('Delete permanently'));
    expect(fake.sent.single.method, 'DELETE');
    expect(find.text('Settings'), findsNothing);
  });

  for (final (size, scale) in [(const Size(320, 568), 1.0), (const Size(360, 740), 2.0)]) {
    testWidgets('every page fits at ${size.width} wide with text at $scale', (tester) async {
      await open(tester, Recorded(), size: size, text: scale);
      Future<void> page(String name) async {
        await tap(tester, dock('More'));
        await tap(tester, find.text(name));
        await tester.drag(find.byType(ListView).last, const Offset(0, -500));
        await tester.pumpAndSettle();
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      await tap(tester, dock('Budgets'));
      for (final name in ['Accounts', 'Recurring', 'Reports', 'Categories', 'Settings and members']) {
        await page(name);
      }
      await tap(tester, dock('More'));
      await tap(tester, find.text('Harbour Coffee'));
      for (final name in ['Budgets', 'Customers and vendors', 'Settings and members']) {
        await page(name);
      }
      await tap(tester, dock('More'));
      await tap(tester, find.text('Reports'));
      for (final view in ['Balance sheet', 'Owed by customers', 'Tax', 'Trial balance']) {
        await tester.scrollUntilVisible(find.text(view), 80, scrollable: find.byWidgetPredicate((w) => w is Scrollable && w.axis == Axis.horizontal).first);
        await tap(tester, find.text(view));
      }
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tap(tester, dock('Invoices'));
      await tap(tester, dock('New invoice'));
      await tap(tester, find.byTooltip('Close'));
      await tester.scrollUntilVisible(find.textContaining('INV-0001'), 100, scrollable: find.byWidgetPredicate((w) => w is Scrollable && w.axis == Axis.vertical).last);
      await tap(tester, find.textContaining('INV-0001'));
      await tester.scrollUntilVisible(find.text('Record payment'), 200, scrollable: find.byWidgetPredicate((w) => w is Scrollable && w.axis == Axis.vertical).last);
      expect(find.text('Record payment'), findsOneWidget);
    });
  }

  test('an invoice becomes a PDF, also with Urdu on it', () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    await useLocale(const Locale('en', 'AU'));
    final fake = Recorded();
    final entity = Entity.fromJson(fake.shop);
    Map<String, Object?> at(String path) => fake.answers['/entities/${entity.id.value}$path']! as Map<String, Object?>;
    final rates = TaxRates.fromJson(at('/tax-rates')).data;
    final contacts = ListContactsResponse200.fromJson(at('/contacts')).data;
    for (final MapEntry(:key, :value) in fake.answers.entries.where((e) => RegExp(r'/documents/[0-9A-Z]{20,}').hasMatch(e.key))) {
      final doc = Document.fromJson(value! as Map<String, Object?>);
      final bytes = await paper(doc, entity: entity, contact: contacts.firstWhere((c) => c.id.value == doc.contactId.value), rates: rates);
      expect(latin1.decode(bytes.sublist(0, 5)), '%PDF-', reason: key);
      if (Platform.environment['PDFS'] case final folder?) File('$folder/${doc.number ?? key.split('/').last}.pdf').writeAsBytesSync(bytes);
    }
  });
}
