import 'dart:convert';
import 'dart:io';

import 'package:file_selector/file_selector.dart' show XFile;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart' hide Fake;
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:myserly/pdf.dart';
import 'package:myserly/connection.dart';
import 'package:myserly/main.dart';
import 'package:myserly/motion.dart';
import 'package:myserly/receipts.dart';
import 'package:myserly/scan.dart';

const id = '01JAAAAAAAAAAAAAAAAAAAAAAA';
Map<String, Object?> account(String name, String type, {String currency = 'PKR', int balance = 0, String? subtype, bool system = false}) => {
  'id': name, 'type': type, 'subtype': subtype ?? (type == 'asset' ? 'cash' : 'category'), 'name': name, 'currency': currency, 'parent_id': null, 'code': null, 'color': '#ff0000', 'icon': '🍎', //
  'sort_order': 0, 'system': system, 'deductible': false, 'archived': false, 'balance_minor': balance, 'balance_confirmed_at': null,
};
Map<String, Object?> transaction(String name, {String kind = 'expense', String direction = 'out', int total = 45000, String by = 'u', bool private = false, bool hidden = false}) => {
  'id': name, 'kind': kind, 'direction': direction, 'state': 'active', 'date': '2026-10-01', 'account_id': 'Cash', 'currency': 'PKR', 'total_minor': total, 'base_total_minor': total, //
  'to_account_id': null, 'received_minor': null, 'splits': [{'category_id': private ? 'Private' : 'Food', 'amount_minor': total}], 'payee': hidden ? null : name, 'private': private, 'hidden': hidden, 'description': null, 'notes': null, 'receipt_tax_minor': null,
  'items': <Object?>[], 'receipts': <Object?>[], 'contact_id': null, 'documents': <Object?>[], 'recurring_id': null, 'replaces_id': null, 'replaced_by_id': null, 'created_by': by, 'created_at': '2026-10-01T00:00:00Z',
};

/// A server that keeps what is saved, enough for the screens.
class Fake {
  Fake({this.sees = 'all', this.kind = 'personal', this.setup = const [], this.role = 'owner', this.books = true, this.members = const ['Ali Khan'], this.viewOnly, this.plan = const {'status': 'trial', 'plan': null, 'ends_at': '2099-01-01T00:00:00.000Z', 'card': null}});
  final String? viewOnly;
  final String sees, kind;

  /// What is still to be set up, in their order.
  final List<String> setup;
  Map<String, Object?> plan;
  final List<String> members;
  final String role;
  bool books;
  final requests = <http.Request>[];
  final saved = [transaction('Bakery')];
  final added = <Map<String, Object?>>[];
  int? fail;
  bool offline = false, emails = true;
  final finished = <String>{};
  final rules = <Map<String, Object?>>[];

  /// What was said to be in each account.
  final confirmed = <String, int>{};
  int? budget;

  /// What another test's server answers instead.
  http.Response? instead(http.Request r) => null;

  http.Client get client => MockClient((r) async {
    requests.add(r);
    if (instead(r) case final answer?) return answer;
    if (r.method == 'POST' && !r.url.path.endsWith('/plan/trial') && !r.url.path.endsWith('/setup/close') && !r.url.path.endsWith('/invites') && !r.headers['Idempotency-Key']!.contains(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'))) {
      throw StateError('The key must be a UUID');
    }
    if (offline) throw http.ClientException('no route');
    if (fail != null) return http.Response(jsonEncode({'title': 'The books are locked', 'status': fail, 'code': 'period_locked'}), fail!);
    final path = r.url.path.replaceFirst('/v1', '').replaceFirst('/entities/$id', '');
    Object? sent(String key) => (jsonDecode(r.body) as Map)[key];
    final entity = {'id': id, 'kind': kind, 'sees': sees, 'setup_closed': false, 'name': 'Home', 'country': 'PK', 'base_currency': 'PKR', 'timezone': 'Asia/Karachi', 'fiscal_year_start_month': 7, 'tax_registered': false, 'tax_number': null, 'invoice_details': null, 'locked_through': null, 'role': role, 'view_only': viewOnly, 'created_at': '2026-10-01T00:00:00Z'};
    final Object body = switch ((r.method, path)) {
      ('GET', '/me') => {'id': 'u', 'email': 'a@example.com', 'name': 'Ali Khan', 'plan': plan, 'entities': [if (books) entity]},
      ('POST', '/plan/trial') => plan = {...plan, 'status': 'trial', 'plan': sent('plan'), 'ends_at': '2099-01-01T00:00:00.000Z'},
      ('POST', '/entities') => () { books = true; return entity; }(),
      ('GET', '/setup') => {'closed': false, 'steps': [for (final s in setup) {'id': s, 'done': finished.contains(s)}]},
      ('POST', '/setup/close') => '',
      ('GET', '/budgets/suggestion') => {'total_minor': int.parse(r.url.queryParameters['amount_minor']!), 'based_on': 'common', 'categories': [{'account_id': 'Food', 'amount_minor': 1500000}]},
      ('GET', '/invites') => {'data': <Object?>[]},
      ('POST', '/invites') => {'invite': {'id': id, 'email': sent('email'), 'role': sent('role'), 'sees': sent('sees') ?? 'all', 'expires_at': '2099-01-01T00:00:00Z', 'created_at': '2026-10-01T00:00:00Z'}, 'url': 'https://example.com/invite#x', 'emailed': emails},
      ('POST', final p) when p.startsWith('/accounts/') && p.endsWith('/balance') => () { confirmed[Uri.decodeComponent(p.split('/')[2])] = sent('balance_minor')! as int; return account('Cash', 'asset'); }(),
      ('GET', '/accounts') => {'data': [for (final a in [account('Cash', 'asset', balance: 500000), if (setup.isEmpty) account('Dollars', 'asset', currency: 'USD'), account('Food', 'expense'), account('Salary', 'income'), account('Private', 'expense', system: true), ...added]) {...a, if (confirmed[a['name']] case final minor?) ...{'balance_minor': minor, 'balance_confirmed_at': '2026-10-01T00:00:00Z'}}]},
      ('POST', '/accounts') => () { added.add(account(sent('name')! as String, sent('type')! as String, subtype: sent('subtype') as String?)); return added.last; }(),
      ('GET', '/summary') => {'from': '2026-10-01', 'to': '2026-10-31', 'income_minor': 9000000, 'spending_minor': 45000, 'saved_minor': 8955000, 'net_worth_minor': 500000, 'categories': [{'account_id': 'Food', 'type': 'expense', 'amount_minor': 45000}], 'months': <Object?>[]},
      ('GET', '/budgets') => {'month': '2026-10', 'spending_minor': 45000, 'overall': budget == null ? null : {'from_month': '2026-10', 'budget_minor': budget, 'spent_minor': 45000, 'remaining_minor': budget! - 45000}, 'categories': <Object?>[], 'categories_budget_minor': 0, 'unbudgeted_spending_minor': 45000},
      ('PUT', '/budgets') => () { budget = (jsonDecode(r.body) as Map)['amount_minor'] as int?; return {'month': '2026-10', 'spending_minor': 45000, 'overall': null, 'categories': <Object?>[], 'categories_budget_minor': 0, 'unbudgeted_spending_minor': 45000}; }(),
      ('GET', '/members') => {'data': [for (final name in members) {'user_id': name == members.first ? 'u' : name, 'name': name, 'email': 'a@example.com', 'role': 'owner', 'sees': 'all', 'created_at': '2026-10-01T00:00:00Z'}]},
      ('GET', '/recurring') => {'data': rules},
      ('GET', '/reports/income-and-spending') => (jsonDecode(File('test/recorded.json').readAsStringSync()) as Map).entries.firstWhere((e) => (e.key as String).endsWith('income-and-spending')).value as Object,
      ('POST', '/receipts') => {'id': 'R${requests.length}', 'sha256': 'a' * 64, 'size_bytes': 9, 'mime_type': 'image/jpeg', 'file_name': 'receipt.jpg', 'duplicate_of_id': null, 'created_at': '2026-10-01T00:00:00Z'},
      ('POST', '/transfers') => transaction('Moved', kind: 'transfer', direction: 'none'),
      ('PATCH', _) => saved.first,
      ('POST', '/transactions/Bakery/replace') => saved.first,
      ('GET', '/transactions') => {'data': saved, 'next_cursor': null},
      ('POST', '/transactions') => () { saved.insert(0, transaction('New')); return saved.first; }(),
      ('DELETE', _) => () { saved.clear(); return ''; }(),
      _ => throw StateError('${r.method} ${r.url}'),
    };
    return http.Response.bytes(utf8.encode(jsonEncode(body)), path == '/setup/close' || r.method == 'DELETE' ? 204 : r.method != 'POST' || path == '/plan/trial' || path.endsWith('/balance') ? 200 : 201);
  });
}

/// A phone with a receipt to choose, and the text on it.
class FakePhone extends Phone {
  const FakePhone({this.words = const [], this.waiting = const [], this.file = 'Date,Description,Amount'});
  final String file;
  final List<Word> words;

  /// Receipts shared from other apps.
  final List<String> waiting;
  static final jpeg = Uint8List.fromList([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0]);
  @override
  Future<XFile?> pick(ReceiptFrom from) async => XFile.fromData(jpeg, name: 'receipt.jpg', path: 'receipt.jpg');
  @override
  Future<XFile?> statement() async => XFile.fromData(utf8.encode(file), name: 'october.csv', path: 'october.csv');
  @override
  Future<String> pdfWords(Uint8List pdf, String? password) async => password == 'secret' ? '{"pages":[]}' : throw const PasswordNeeded();
  @override
  Future<List<XFile>> shared() async => [for (final name in waiting) XFile.fromData(jpeg, name: '$name.jpg', path: name)];
  @override
  Future<void> forget(XFile receipt) async => waiting.remove(receipt.path);
  @override
  Future<List<Word>> read(String path) async => words;
}

/// Answers of the real server for one personal and one business set of books.
class Recorded extends Fake {
  final answers = jsonDecode(File('test/recorded.json').readAsStringSync()) as Map<String, Object?>;
  Map<String, Object?> get shop => ((answers['/me']! as Map)['entities'] as List).cast<Map<String, Object?>>().firstWhere((e) => e['kind'] == 'business');
  final sent = <http.Request>[];

  @override
  http.Client get client => MockClient((r) async {
    var path = r.url.path.replaceFirst('/v1', '');
    if (path.endsWith('/documents')) path += '/${r.url.queryParameters['type'] ?? 'invoice'}';
    if (r.method != 'GET') {
      sent.add(r);
      if (r.method == 'DELETE') return http.Response('', 204);
      final document = answers.entries.firstWhere((e) => RegExp(r'/documents/[0-9A-Z]{20,}').hasMatch(e.key)).value;
      return http.Response.bytes(utf8.encode(jsonEncode(path.contains('/documents') ? document : answers['/me'])), r.method == 'PUT' ? 200 : 201);
    }
    final found = answers[path];
    if (found == null) throw StateError('${r.url}');
    return http.Response.bytes(utf8.encode(jsonEncode(found)), 200);
  });
}

Future<void> open(WidgetTester tester, Fake fake, {bool signedIn = true, Size size = const Size(360, 740), double text = 1, bool motion = false, FakePhone phone = const FakePhone()}) async {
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
  await tester.pumpWidget(ProviderScope(retry: (_, _) => null, overrides: [httpProvider.overrideWithValue(fake.client), phoneProvider.overrideWithValue(phone)], child: const MyserlyApp()));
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

