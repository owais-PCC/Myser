import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:myserly/connection.dart';
import 'package:myserly/main.dart';
import 'package:myserly/motion.dart';
import 'package:myserly/screens/add.dart';

const id = '01JAAAAAAAAAAAAAAAAAAAAAAA';
Map<String, Object?> account(String name, String type, {String currency = 'PKR', int balance = 0}) => {
  'id': name, 'type': type, 'subtype': type == 'asset' ? 'cash' : 'category', 'name': name, 'currency': currency, 'parent_id': null, 'code': null, 'color': '#ff0000', 'icon': '🍎', //
  'sort_order': 0, 'system': false, 'archived': false, 'balance_minor': balance, 'balance_confirmed_at': null,
};
Map<String, Object?> transaction(String name, {String kind = 'expense', String direction = 'out', int total = 45000}) => {
  'id': name, 'kind': kind, 'direction': direction, 'state': 'active', 'date': '2026-10-01', 'account_id': 'Cash', 'currency': 'PKR', 'total_minor': total, 'base_total_minor': total, //
  'to_account_id': null, 'received_minor': null, 'splits': [{'category_id': 'Food', 'amount_minor': total}], 'payee': name, 'description': null, 'notes': null, 'receipt_tax_minor': null,
  'items': <Object?>[], 'receipts': <Object?>[], 'contact_id': null, 'documents': <Object?>[], 'recurring_id': null, 'replaces_id': null, 'replaced_by_id': null, 'created_by': 'u', 'created_at': '2026-10-01T00:00:00Z',
};

/// A server that keeps what is saved, enough for the screens.
class Fake {
  Fake({this.role = 'owner', this.books = true});
  final String role;
  final bool books;
  final requests = <http.Request>[];
  final saved = [transaction('Bakery')];
  int? fail;
  bool offline = false;

  http.Client get client => MockClient((r) async {
    requests.add(r);
    if (r.method == 'POST' && !r.headers['Idempotency-Key']!.contains(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'))) {
      throw StateError('The key must be a UUID');
    }
    if (offline) throw http.ClientException('no route');
    if (fail != null) return http.Response(jsonEncode({'title': 'The books are locked', 'status': fail, 'code': 'period_locked'}), fail!);
    final path = r.url.path.replaceFirst('/v1', '').replaceFirst('/entities/$id', '');
    final entity = {'id': id, 'kind': 'personal', 'name': 'Home', 'country': 'PK', 'base_currency': 'PKR', 'timezone': 'Asia/Karachi', 'fiscal_year_start_month': 7, 'tax_registered': false, 'tax_number': null, 'invoice_details': null, 'locked_through': null, 'role': role, 'created_at': '2026-10-01T00:00:00Z'};
    final Object body = switch ((r.method, path)) {
      ('GET', '/me') => {'id': 'u', 'email': 'a@example.com', 'name': 'Ali Khan', 'entities': [if (books) entity]},
      ('GET', '/accounts') => {'data': [account('Cash', 'asset', balance: 500000), account('Dollars', 'asset', currency: 'USD'), account('Food', 'expense'), account('Salary', 'income')]},
      ('GET', '/summary') => {'from': '2026-10-01', 'to': '2026-10-31', 'income_minor': 9000000, 'spending_minor': 45000, 'net_worth_minor': 500000, 'categories': [{'account_id': 'Food', 'type': 'expense', 'amount_minor': 45000}], 'months': <Object?>[]},
      ('GET', '/transactions') => {'data': saved, 'next_cursor': null},
      ('POST', '/transactions') => () { saved.insert(0, transaction('New')); return saved.first; }(),
      ('DELETE', _) => () { saved.clear(); return ''; }(),
      _ => throw StateError('${r.method} ${r.url}'),
    };
    return http.Response.bytes(utf8.encode(jsonEncode(body)), r.method == 'POST' ? 201 : r.method == 'DELETE' ? 204 : 200);
  });
}

Future<void> open(WidgetTester tester, Fake fake, {bool signedIn = true, Size size = const Size(360, 740), double text = 1, bool motion = false}) async {
  tester.view
    ..devicePixelRatio = 1
    ..physicalSize = size;
  tester.platformDispatcher
    ..textScaleFactorTestValue = text
    ..accessibilityFeaturesTestValue = FakeAccessibilityFeatures(disableAnimations: !motion);
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearAllTestValues);
  FlutterSecureStorage.setMockInitialValues({if (signedIn) 'session': 'token'});
  await useLocale(const Locale('en', 'PK'));
  await tester.pumpWidget(ProviderScope(retry: (_, _) => null, overrides: [httpProvider.overrideWithValue(fake.client)], child: const MyserlyApp()));
  motion ? await wait(tester) : await tester.pumpAndSettle();
}

/// The light never settles, so with motion on, time passes frame by frame.
Future<void> wait(WidgetTester tester, [int milliseconds = 1500]) async {
  for (var t = 0; t < milliseconds; t += 50) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

/// A button of the dock.
Finder dock(String label) => find.byWidgetPredicate((w) => w is Springy && w.label == label);

Future<void> type(WidgetTester tester, String keys) async {
  for (final key in keys.split('')) {
    await tester.tap(find.widgetWithText(TextButton, key));
  }
  await tester.pump();
}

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
    await tester.tap(find.text('Start'));
    await tester.pumpAndSettle();
    expect(find.text('Enter a name'), findsOneWidget);
  });

  testWidgets('the overview shows the figures of the server', (tester) async {
    final fake = Fake();
    await open(tester, fake);
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Rs 450'), findsNWidgets(2));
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
    await tester.tap(find.text('Cash'));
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
    await tester.tap(find.text('Bakery').first);
    await tester.pumpAndSettle();
    expect(find.text('Delete'), findsNothing);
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

  test('the light is cool with money left and warm without', () {
    expect(Mood.of(income: 100, spent: 0), Mood.calm);
    expect(Mood.of(income: 100, spent: 60), Mood.start);
    expect(Mood.of(income: 100, spent: 250), Mood.warm);
    expect(Mood.of(income: 0, spent: 0), Mood.start);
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
