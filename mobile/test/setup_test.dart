import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart' hide Fake;
import 'package:material_ui/material_ui.dart';
import 'package:myserly/plan.dart';

import 'server.dart';

const _none = {'status': 'none', 'plan': null, 'ends_at': null, 'card': null};
const _steps = ['accounts', 'balances', 'budget', 'people', 'recurring', 'first_entry'];

List<Map<String, Object?>> sent(Fake fake, String method, String path) => [for (final r in fake.requests) if (r.method == method && r.url.path.endsWith(path)) jsonDecode(r.body) as Map<String, Object?>];

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder.first);
  await tester.pumpAndSettle();
  await tester.tap(finder.first);
  await tester.pumpAndSettle();
}

Finder field(String label) => find.widgetWithText(TextField, label);

void main() {
  test('the plans are described as on the website', () {
    final source = File('../api/src/ledger/plans.ts').readAsStringSync();
    for (final p in plans) {
      expect(source, contains("name: '${p.name}', text: '${p.text}'"));
      expect(source, contains('includes: [${p.includes.map((i) => "'$i'").join(', ')}]'));
    }
  });

  testWidgets('a plan is chosen without paying, and then everything is set up step by step', (tester) async {
    final fake = Fake(books: false, plan: _none, setup: _steps);
    await open(tester, fake);
    expect(find.text('Choose a plan to try'), findsOneWidget);
    expect(find.textContaining('No card'), findsOneWidget);
    // The stores forbid prices here.
    expect(find.textContaining(RegExp(r'Rs|\$')), findsNothing);
    await tap(tester, find.bySemanticsLabel('Start free month with Home'));
    expect(sent(fake, 'POST', '/plan/trial').single, {'plan': 'home'});

    // Home has no business books, so there is nothing to choose.
    expect(find.text('Business'), findsNothing);
    await tap(tester, find.text('Continue'));

    expect(find.text('Where do you keep your money?'), findsOneWidget);
    expect(find.text('Skip for now'), findsOneWidget);
    await tap(tester, find.text('Bank account'));
    await tap(tester, find.text('Meezan Bank'));
    expect(sent(fake, 'POST', '/accounts').single, {'type': 'asset', 'subtype': 'bank', 'name': 'Meezan Bank', 'currency': 'PKR'});
    await tap(tester, find.text('Mobile wallet'));
    await tester.enterText(field('Or type a name'), 'UPaisa');
    await tap(tester, find.text('Add'));
    expect(find.text('UPaisa'), findsOneWidget);
    await tap(tester, find.text('Continue'));

    expect(find.textContaining('the amount you currently have'), findsOneWidget);
    await tester.enterText(field('Cash'), '5000');
    await tester.pump();
    expect(find.text('Rs 5,000'), findsOneWidget);
    await tap(tester, find.text('Save and continue'));
    expect(sent(fake, 'POST', '/accounts/Cash/balance').single['balance_minor'], 500000);

    await tester.enterText(field('What comes in each month?'), '100000');
    await tester.pump();
    await tap(tester, find.text('Suggest a budget'));
    expect(tester.widget<TextField>(field('Limit for the whole month')).controller!.text, '80000');
    expect(field('Private'), findsNothing);
    await tester.ensureVisible(field('Food'));
    await tester.enterText(field('Food'), '20000');
    await tap(tester, find.text('Save and continue'));
    final budgets = sent(fake, 'PUT', '/budgets');
    expect([for (final b in budgets) (b['account_id'], b['amount_minor'])], unorderedEquals([(null, 8000000), ('Food', 2000000)]));

    await tap(tester, find.text('Someone who sees only their own'));
    await tester.enterText(field('Email'), 'sara@example.com');
    await tap(tester, find.text('Invite'));
    expect(sent(fake, 'POST', '/invites').single, {'email': 'sara@example.com', 'role': 'bookkeeper', 'sees': 'own'});
    expect(find.text('Invitation sent'), findsOneWidget);
    await tester.tapAt(const Offset(100, 20));
    await tester.pumpAndSettle();
    await tap(tester, find.text('Skip for now'));

    await tap(tester, find.text('Salary'));
    expect(find.text('Every month'), findsWidgets);
    await tap(tester, find.byType(CloseButton));
    await tap(tester, find.text('Skip for now'));

    expect(find.text('Record your first expense'), findsOneWidget);
    await tap(tester, find.text('Skip for now'));
    await tap(tester, find.text('Open my books'));
    expect(find.text('Finish your setup'), findsOneWidget);
  });

  testWidgets('what was skipped stays on the overview, and can be opened or hidden', (tester) async {
    final fake = Fake(setup: _steps)..finished.addAll(['accounts', 'balances']);
    await open(tester, fake);
    expect(find.text('Say how much is in each'), findsNothing);
    await tap(tester, find.text('Set a budget'));
    expect(find.text('Do you want to set a budget?'), findsOneWidget);
    // Back first goes to the step before.
    await tap(tester, find.byTooltip('Back'));
    expect(find.text('How much is in each right now?'), findsOneWidget);
    await tap(tester, find.byTooltip('Do this later'));
    await tap(tester, find.text('Hide'));
    expect(fake.requests.any((r) => r.method == 'POST' && r.url.path.endsWith('/setup/close')), isTrue);
  });

  testWidgets('an invitation that couldn’t be emailed is sent by hand', (tester) async {
    final fake = Fake(setup: _steps)..emails = false..finished.add('budget');
    await open(tester, fake);
    await tap(tester, find.text('Add another person'));
    await tap(tester, find.text('Someone who sees everything'));
    await tester.enterText(field('Email'), 'sara@example.com');
    await tap(tester, find.text('Invite'));
    expect(find.text('Send this link'), findsOneWidget);
    expect(find.text('https://example.com/invite#x'), findsOneWidget);
  });

  testWidgets('the plan can be changed during the free month', (tester) async {
    final fake = Fake(plan: const {'status': 'trial', 'plan': 'home', 'ends_at': '2099-01-01T00:00:00.000Z', 'card': null});
    await open(tester, fake);
    await tap(tester, dock('More'));
    await tap(tester, find.text('Settings and members'));
    expect(find.textContaining('Home plan, free until'), findsOneWidget);
    await tap(tester, find.text('Change plan'));
    expect(find.text('Your plan now'), findsOneWidget);
    await tap(tester, find.bySemanticsLabel('Change to Solo'));
    expect(sent(fake, 'POST', '/plan/trial').single, {'plan': 'solo'});
    expect(find.textContaining('Solo plan, free until'), findsOneWidget);
  });

  testWidgets('an expense can be kept private in shared books, and needs no category', (tester) async {
    final alone = Fake();
    await open(tester, alone);
    await tap(tester, dock('Add'));
    expect(find.text('Private'), findsNothing);
    await tester.pumpWidget(const SizedBox());

    final fake = Fake(members: ['Ali Khan', 'Sara Khan']);
    await open(tester, fake);
    await tap(tester, dock('Add'));
    await type(tester, '500');
    await tap(tester, find.text('Private'));
    expect(find.textContaining('not what it was for'), findsOneWidget);
    await tap(tester, find.text('Save'));
    final body = sent(fake, 'POST', '/transactions').single;
    expect(body['private'], isTrue);
    expect((body['splits']! as List).single, {'category_id': 'Food', 'amount_minor': 50000});
  });

  testWidgets('someone else’s private expense shows only its amount', (tester) async {
    final fake = Fake(members: ['Ali Khan', 'Sara Khan']);
    fake.saved.insert(0, transaction('Jeweller', by: 'Sara Khan', private: true, hidden: true));
    await open(tester, fake);
    await tap(tester, dock('Transactions'));
    await tap(tester, find.text('Private expense'));
    expect(find.textContaining('only shown to the person who added it'), findsOneWidget);
    expect(find.text('Edit'), findsNothing);
    expect(find.text('Delete'), findsNothing);
  });

  testWidgets('someone who only sees their own gets no balances and no reports', (tester) async {
    final fake = Fake(role: 'bookkeeper', sees: 'own', kind: 'business', members: ['Ali Khan', 'Sara Khan']);
    await open(tester, fake);
    expect(find.textContaining('You spent in'), findsOneWidget);
    expect(find.text('Your accounts'), findsNothing);
    expect(dock('Invoices'), findsNothing);
    await tap(tester, dock('More'));
    expect(find.text('Reports'), findsNothing);
    expect(find.text('Accounts'), findsNothing);
    await tap(tester, dock('Add'));
    expect(find.text('Transfer'), findsNothing);
    expect(find.text('Add account'), findsNothing);
    expect(find.text('Repeat'), findsNothing);
    // The server would refuse these.
    expect(fake.requests.where((r) => r.url.path.contains(RegExp('recurring|reports|setup|documents|bank'))), isEmpty);
  });

  for (final (size, scale) in [(const Size(320, 568), 1.0), (const Size(360, 740), 2.0)]) {
    testWidgets('the setup fits at ${size.width} wide with text at $scale', (tester) async {
      await open(tester, Fake(books: false, plan: _none, kind: 'business', setup: const ['accounts', 'balances', 'invoice_details', 'budget', 'people', 'recurring', 'first_entry']), size: size, text: scale);
      await tap(tester, find.bySemanticsLabel('Start free month with Solo'));
      await tester.enterText(find.byType(TextField).first, 'Shop');
      await tap(tester, find.text('Continue'));
      // With large text these are below what fits on the screen.
      await tap(tester, find.text('Credit card', skipOffstage: false));
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      for (var i = 0; i < 7; i++) {
        final more = find.text('Set amounts by category', skipOffstage: false);
        if (more.evaluate().isNotEmpty) await tap(tester, more);
        await tap(tester, find.text('Skip for now'));
      }
      expect(find.text('You’re ready'), findsOneWidget);
      await tap(tester, find.text('Open my books'));
    });
  }
}
