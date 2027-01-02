import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart' hide Fake;
import 'package:material_ui/material_ui.dart';
import 'package:myserly/motion.dart';
import 'package:myserly/screens/add.dart';

import 'server.dart';

void main() {
  testWidgets('someone new sees the sign-in', (tester) async {
    await open(tester, Fake(), signedIn: false);
    expect(find.text('Continue with Google'), findsOneWidget);
  });

  testWidgets('without books, they are set up first', (tester) async {
    await open(tester, Fake(books: false));
    expect(find.text('Welcome, Ali'), findsOneWidget);
    await tester.tap(find.text('Business'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.text('Enter a name'), findsOneWidget);
  });

  testWidgets('the overview shows the figures of the server', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Rs 450'), findsWidgets);
    expect(find.text('Rs 90,000'), findsOneWidget);
    expect(fake.requests.every((r) => r.headers['authorization'] == 'Bearer token'), isTrue);
  });

  testWidgets('an expense is saved with one key, also when trying again', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    await tester.tap(dock('Add'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(find.text('Enter an amount'), findsOneWidget);
    await type(tester, '1250.5');
    expect(tester.widget<Semantics>(find.byWidgetPredicate((w) => w is Semantics && w.properties.label == 'Amount')).properties.value, 'Rs 1,250.5');
    expect(find.text('Choose a category'), findsOneWidget);
    await tester.tap(find.text('Food'));
    await tester.pump();

    fake.offline = true;
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Can’t reach Myserly'), findsOneWidget);
    fake
      ..offline = false
      ..fail = 409;
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(find.text('The books are locked'), findsOneWidget);
    fake.fail = null;
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Expense saved: Rs 1,250.50'), findsOneWidget);
    expect(find.text('New'), findsWidgets);

    final posts = fake.requests.where((r) => r.method == 'POST').toList();
    expect(posts.map((r) => r.headers['Idempotency-Key']).toSet(), hasLength(1));
    final body = jsonDecode(posts.last.body) as Map<String, Object?>;
    expect(body, containsPair('kind', 'expense'));
    expect(body, containsPair('account_id', 'Cash'));
    expect(body['splits'], [{'category_id': 'Food', 'amount_minor': 125050}]);
    expect(body.containsKey('payee'), isFalse);
  });

  testWidgets('another currency also asks what it is worth', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    await tester.tap(dock('Add'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Income'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Salary'));
    await tester.tap(find.widgetWithText(ChoiceChip, 'Cash'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Dollars'));
    await tester.pumpAndSettle();
    await type(tester, '10');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(fake.requests.where((r) => r.method == 'POST'), isEmpty);
    await tester.enterText(find.widgetWithText(TextField, 'Worth in PKR'), '2,800');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    final body = jsonDecode(fake.requests.lastWhere((r) => r.method == 'POST').body) as Map<String, Object?>;
    expect(body, containsPair('base_total_minor', 280000));
    expect(body, containsPair('kind', 'income'));
  });

  testWidgets('a transaction can be deleted', (tester) async {
    await open(tester, Fake());
    await tester.tap(dock('Transactions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bakery').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();
    expect(find.text('Nothing recorded yet'), findsWidgets);
  });

  testWidgets('a viewer cannot add or delete', (tester) async {
    await open(tester, Fake(role: 'viewer'));
    expect(dock('Add'), findsNothing);
    await tester.ensureVisible(find.text('Bakery').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bakery').first);
    await tester.pumpAndSettle();
    expect(find.text('Delete'), findsNothing);
  });

  testWidgets('without a plan the books can be seen, but nothing added', (tester) async {
    await open(tester, Fake(viewOnly: 'plan', plan: const {'status': 'ended', 'plan': null, 'ends_at': '2026-10-01T00:00:00.000Z', 'card': null}));
    expect(find.textContaining('Your free month is over.'), findsOneWidget);
    expect(dock('Add'), findsNothing);
  });

  testWidgets('a kind of transaction added later does not break the list', (tester) async {
    final fake = Fake();
    fake.saved.add(transaction('Later', kind: 'barter', direction: 'sideways'));
    await open(tester, fake);
    expect(find.text('Later'), findsWidgets);
  });

  testWidgets('an ended session returns to the sign-in', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    await tester.tap(dock('Add'));
    await tester.pumpAndSettle();
    fake.fail = 401;
    await type(tester, '5');
    await tester.tap(find.text('Food'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(find.text('Continue with Google'), findsOneWidget);
    expect(await const FlutterSecureStorage().readAll(), isEmpty);
  });

  testWidgets('a first load that fails can be tried again', (tester) async {
    final fake = Fake()..offline = true;
    await open(tester, fake);
    expect(find.textContaining('Can’t reach Myserly'), findsOneWidget);
    fake.offline = false;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Home'), findsOneWidget);
  });

  testWidgets('with motion on, saving shows the tick and returns to rolled figures', (tester) async {
    final fake = Fake();
    await open(tester, fake, motion: true);
    expect(find.bySemanticsLabel(RegExp('Rs 450')), findsWidgets);
    await tester.tap(dock('Add'));
    await wait(tester);
    await type(tester, '1250.5');
    await tester.tap(find.text('Food'));
    await wait(tester, 300);
    await tester.tap(find.text('Save'));
    await wait(tester, 200);
    expect(find.byType(SavedTick), findsOneWidget);
    await wait(tester);
    expect(find.byType(AddScreen), findsNothing);
    expect(find.textContaining('Expense saved: Rs 1,250.50'), findsOneWidget);
    expect(fake.requests.where((r) => r.method == 'POST'), hasLength(1));
    await wait(tester, 25000);
    await tester.pumpAndSettle();
    expect(tester.binding.hasScheduledFrame, isFalse, reason: 'everything rests after a while');
  });

  testWidgets('swiping the top changes the month, not past the current one', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    String? from() => fake.requests.lastWhere((r) => r.url.path.endsWith('/summary')).url.queryParameters['from'];
    final current = from();
    await tester.fling(find.text('of Rs 90,000 that came in'), const Offset(-200, 0), 900);
    await tester.pumpAndSettle();
    expect(from(), current);
    await tester.fling(find.text('of Rs 90,000 that came in'), const Offset(200, 0), 900);
    await tester.pumpAndSettle();
    expect(from(), isNot(current));
  });

  for (final (size, scale) in [(const Size(320, 568), 1.0), (const Size(360, 740), 2.0)]) {
    testWidgets('everything fits at ${size.width} wide with text at $scale', (tester) async {
      await open(tester, Fake(), size: size, text: scale);
      await tester.tap(dock('Add'));
      await tester.pumpAndSettle();
      await tester.tap(find.byType(CloseButton));
      await tester.pumpAndSettle();
      await tester.tap(dock('More'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('New books'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('New books'));
      await tester.pumpAndSettle();
      expect(find.text('Country'), findsOneWidget);
    });
  }
}
