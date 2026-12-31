// What the screens show, loaded from the API. The app never calculates balances itself (ADR-008).
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderOrFamily;

import 'api/myser_api.dart' hide Problem;
import 'connection.dart';
import 'dates.dart';

final meProvider = FutureProvider<Me>((ref) => ref.watch(apiProvider).me.getMe());

/// The set of books that is open: the one used last, or the first.
final booksProvider = AsyncNotifierProvider<Books, Entity?>(Books.new);

class Books extends AsyncNotifier<Entity?> {
  static const _key = 'books';

  @override
  Future<Entity?> build() async {
    final all = (await ref.watch(meProvider.future)).entities;
    final last = await ref.read(storageProvider).read(key: _key);
    return all.where((e) => e.id.value == last).firstOrNull ?? all.firstOrNull;
  }

  Future<void> open(Entity entity) async {
    state = AsyncData(entity);
    await ref.read(storageProvider).write(key: _key, value: entity.id.value);
  }

  Future<void> create(EntityCreate input, String key) async {
    final entity = await ref.read(apiProvider).entities.createEntity(idempotencyKey: key, body: input);
    await ref.read(storageProvider).write(key: _key, value: entity.id.value);
    ref.invalidate(meProvider);
    await future;
  }
}

/// The open books, on screens that only exist while there are some.
final entityProvider = Provider<Entity>((ref) => ref.watch(booksProvider).requireValue!);

extension Rights on Entity {
  bool get canPost => role != Role.viewer && role is RoleKnown;
  bool get isBusiness => kind == EntityKind.business;
  String get currency => baseCurrency.value;
}

final accountsProvider = FutureProvider<List<Account>>((ref) async => (await ref.watch(apiProvider).accounts.listAccounts(entityId: ref.watch(entityProvider).id)).data);

/// Accounts and categories by id.
final accountByIdProvider = Provider<Map<String, Account>>((ref) => {for (final a in ref.watch(accountsProvider).value ?? <Account>[]) a.id.value: a});

extension AccountUse on Account {
  /// Money moves through it. What customers owe and vendors are owed changes only with invoices and bills.
  bool get isWallet => (type == AccountType.asset || type == AccountType.liability) && subtype != 'receivable' && subtype != 'payable';
}

/// The month shown on the overview.
final monthProvider = NotifierProvider<Month, String>(Month.new);

class Month extends Notifier<String> {
  @override
  String build() => today().substring(0, 7);
  void move(int by) => state = addMonths(state, by);
}

final summaryProvider = FutureProvider.family<Summary, String>((ref, month) {
  final range = monthRange(month);
  return ref.watch(apiProvider).accounts.getSummary(entityId: ref.watch(entityProvider).id, from: range.from, to: range.to);
});

final latestProvider = FutureProvider.family<List<Transaction>, String>((ref, month) async {
  final range = monthRange(month);
  return (await ref.watch(apiProvider).transactions.listTransactions(entityId: ref.watch(entityProvider).id, from: range.from, to: range.to, limit: 5)).data;
});

typedef Page = ({List<Transaction> items, String? next});

/// All transactions, newest first, loaded further while scrolling.
final transactionsProvider = AsyncNotifierProvider<Transactions, Page>(Transactions.new);

class Transactions extends AsyncNotifier<Page> {
  bool _loading = false;

  @override
  Future<Page> build() {
    _loading = false;
    ref.watch(apiProvider);
    ref.watch(entityProvider);
    return _load(null);
  }

  Future<Page> _load(String? cursor) async {
    final page = await ref.read(apiProvider).transactions.listTransactions(entityId: ref.read(entityProvider).id, cursor: cursor, limit: 50);
    return (items: page.data, next: page.nextCursor?.value);
  }

  Future<void> more() async {
    final now = state.value;
    if (now == null || now.next == null || _loading) return;
    _loading = true;
    try {
      final page = await _load(now.next);
      // Something was saved or other books were opened meanwhile: that list is already loading.
      if (ref.mounted && identical(state.value, now)) state = AsyncData((items: [...now.items, ...page.items], next: page.next));
    } on Problem {
      // The end of the list offers to try again.
    } finally {
      _loading = false;
    }
  }
}

/// Loads again what a saved or deleted transaction changes.
void refreshBooks(void Function(ProviderOrFamily) invalidate) {
  invalidate(accountsProvider);
  invalidate(summaryProvider);
  invalidate(latestProvider);
  invalidate(transactionsProvider);
}
