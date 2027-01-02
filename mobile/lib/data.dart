// What the screens show, loaded from the API. The app never calculates balances itself (ADR-008).
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderOrFamily;

import 'api/myser_api.dart' as api show Month;
import 'api/myser_api.dart' hide Problem, Month;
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
    ref.read(newBooksProvider.notifier).set(entity.id.value);
    ref.invalidate(meProvider);
    await future;
  }
}

/// Books that were just made here. The app leads through setting them up before it opens them.
final newBooksProvider = NotifierProvider<NewBooks, String?>(NewBooks.new);

class NewBooks extends Notifier<String?> {
  @override
  String? build() {
    ref.watch(sessionProvider);
    return null;
  }

  void set(String? id) => state = id;
}

/// What is still to be set up. Null for people who don't manage these books.
final setupProvider = FutureProvider<Setup?>((ref) async {
  final entity = ref.watch(entityProvider);
  return entity.canManage ? ref.watch(apiProvider).entities.getSetup(entityId: entity.id) : null;
});

/// The open books, on screens that only exist while there are some.
final entityProvider = Provider<Entity>((ref) => ref.watch(booksProvider).requireValue!);

extension Rights on Entity {
  /// Without a plan that covers them, the books can only be looked at (ADR-042).
  bool get canPost => role != Role.viewer && role is RoleKnown && viewOnly == null;
  bool get runs => role == Role.owner || role == Role.admin;
  bool get canManage => runs && viewOnly == null;

  /// This person sees what they added and the shared budgets. The server refuses them everything else (ADR-049).
  bool get ownOnly => sees == Sees.own;
  bool get isBusiness => kind == EntityKind.business;
  String get currency => baseCurrency.value;
}

/// With the archived ones, which past transactions still name.
final accountsProvider = FutureProvider<List<Account>>((ref) async => (await ref.watch(apiProvider).accounts.listAccounts(entityId: ref.watch(entityProvider).id, includeArchived: true)).data);

/// Accounts and categories by id.
final accountByIdProvider = Provider<Map<String, Account>>((ref) => {for (final a in ref.watch(accountsProvider).value ?? <Account>[]) a.id.value: a});

extension AccountUse on Account {
  /// Money moves through it. What customers owe and vendors are owed changes only with invoices and bills.
  bool get isWallet => (type == AccountType.asset || type == AccountType.liability) && subtype != 'receivable' && subtype != 'payable';

  /// Where a person's money is, as asked for in the setup.
  bool get holdsMoney => const {'cash', 'bank', 'wallet', 'credit_card'}.contains(subtype);

  /// To choose for an expense or income. Private expenses get a category of their own, which nobody chooses (ADR-049).
  bool isCategory(AccountType kind) => type == kind && !(system && type == AccountType.expense);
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

typedef Page<T> = ({List<T> items, String? next});

/// A list that is loaded further while scrolling.
abstract class Paged<T> extends AsyncNotifier<Page<T>> {
  bool _loading = false;

  Future<Page<T>> load(String? cursor);

  @override
  Future<Page<T>> build() {
    _loading = false;
    ref.watch(apiProvider);
    ref.watch(entityProvider);
    return load(null);
  }

  Future<void> more() async {
    final now = state.value;
    if (now == null || now.next == null || _loading) return;
    _loading = true;
    try {
      final page = await load(now.next);
      // Something was saved or other books were opened meanwhile: that list is already loading.
      if (ref.mounted && identical(state.value, now)) state = AsyncData((items: [...now.items, ...page.items], next: page.next));
    } on Problem {
      // The end of the list offers to try again.
    } finally {
      _loading = false;
    }
  }
}

/// What a list of transactions is narrowed to. `account` is an account or a category.
typedef Filter = ({String? q, TransactionKind? kind, String? account, String? from, String? to});
const Filter everything = (q: null, kind: null, account: null, from: null, to: null);

/// Transactions, newest first.
final transactionsProvider = AsyncNotifierProvider.autoDispose.family<Transactions, Page<Transaction>, Filter>(Transactions.new);

class Transactions extends Paged<Transaction> {
  Transactions(this.filter);
  final Filter filter;

  @override
  Future<Page<Transaction>> load(String? cursor) async {
    final page = await ref.read(apiProvider).transactions.listTransactions(
      entityId: ref.read(entityProvider).id, cursor: cursor, limit: 50, q: filter.q, kind: [?filter.kind].nonEmpty, accountId: filter.account.id, from: filter.from, to: filter.to,
    );
    return (items: page.data, next: page.nextCursor?.value);
  }
}

extension on String? {
  Id? get id => this == null ? null : Id(this!);
}

extension<T> on List<T> {
  List<T>? get nonEmpty => isEmpty ? null : this;
}

final budgetsProvider = FutureProvider.family<Budgets, String>((ref, month) => ref.watch(apiProvider).budgets.getBudgets(entityId: ref.watch(entityProvider).id, month: api.Month(month)));

final recurringProvider = FutureProvider<List<RecurringRule>>((ref) async => (await ref.watch(apiProvider).recurring.listRecurring(entityId: ref.watch(entityProvider).id)).data);

typedef Range = ({String from, String to});
final incomeReportProvider = FutureProvider.autoDispose.family<IncomeAndSpending, Range>((ref, r) => ref.watch(apiProvider).reports.getIncomeAndSpending(entityId: ref.watch(entityProvider).id, from: r.from, to: r.to));
final netWorthProvider = FutureProvider.autoDispose.family<NetWorth, Range>((ref, r) => ref.watch(apiProvider).reports.getNetWorth(entityId: ref.watch(entityProvider).id, from: r.from, to: r.to));
final taxReportProvider = FutureProvider.autoDispose.family<TaxReport, Range>((ref, r) => ref.watch(apiProvider).reports.getTaxReport(entityId: ref.watch(entityProvider).id, from: r.from, to: r.to));
final balanceSheetProvider = FutureProvider.autoDispose.family<BalanceSheet, String>((ref, date) => ref.watch(apiProvider).reports.getBalanceSheet(entityId: ref.watch(entityProvider).id, date: date));
final trialBalanceProvider = FutureProvider.autoDispose.family<TrialBalance, String>((ref, date) => ref.watch(apiProvider).reports.getTrialBalance(entityId: ref.watch(entityProvider).id, date: date));
final agedProvider = FutureProvider.autoDispose.family<AgedReport, ({bool sales, String date})>((ref, r) => ref.watch(apiProvider).reports.getAgedReport(entityId: ref.watch(entityProvider).id, type: r.sales ? GetAgedReportType.invoice : GetAgedReportType.bill, date: r.date));

final contactsProvider = FutureProvider<List<Contact>>((ref) async => (await ref.watch(apiProvider).contacts.listContacts(entityId: ref.watch(entityProvider).id)).data);
final taxRatesProvider = FutureProvider<TaxRates>((ref) => ref.watch(apiProvider).tax.listTaxRates(entityId: ref.watch(entityProvider).id));
final membersProvider = FutureProvider.autoDispose<List<Member>>((ref) async => (await ref.watch(apiProvider).members.listMembers(entityId: ref.watch(entityProvider).id)).data);

/// The first name of who added something, in books that more than one person uses. Null in others.
final addedByProvider = Provider.autoDispose.family<String?, String>((ref, user) {
  final members = ref.watch(membersProvider).value ?? const <Member>[];
  return members.length < 2 ? null : members.where((m) => m.userId == user).firstOrNull?.name.split(' ').first;
});

/// Whether others see these books too, so that an expense can be kept from them.
final sharedProvider = Provider.autoDispose<bool>((ref) => !ref.watch(entityProvider).isBusiness && (ref.watch(membersProvider).value ?? const []).length > 1);
final invitesProvider = FutureProvider.autoDispose<List<Invite>>((ref) async => (await ref.watch(apiProvider).members.listInvites(entityId: ref.watch(entityProvider).id)).data);

typedef DocumentFilter = ({DocumentType type, ListDocumentsState? state, String? contact, String? q});
final documentsProvider = AsyncNotifierProvider.autoDispose.family<Documents, Page<DocumentSummary>, DocumentFilter>(Documents.new);

class Documents extends Paged<DocumentSummary> {
  Documents(this.filter);
  final DocumentFilter filter;

  @override
  Future<Page<DocumentSummary>> load(String? cursor) async {
    final page = await ref.read(apiProvider).documents.listDocuments(entityId: ref.read(entityProvider).id, type: filter.type, state: filter.state, contactId: filter.contact.id, q: filter.q, cursor: cursor, limit: 50);
    return (items: page.data, next: page.nextCursor?.value);
  }
}

final documentProvider = FutureProvider.autoDispose.family<Document, String>((ref, id) => ref.watch(apiProvider).documents.getDocument(entityId: ref.watch(entityProvider).id, documentId: Id(id)));

final bankImportsProvider = FutureProvider.autoDispose<BankImports>((ref) => ref.watch(apiProvider).bank.listBankImports(entityId: ref.watch(entityProvider).id));

final bankChecksProvider = FutureProvider.autoDispose<List<BankCheck>>((ref) async => (await ref.watch(apiProvider).bank.listBankChecks(entityId: ref.watch(entityProvider).id)).data);

/// The books and the bank on a day.
final bankComparisonProvider = FutureProvider.autoDispose.family<BankComparison, ({String account, String date})>((ref, at) => ref.watch(apiProvider).bank.compareWithBank(entityId: ref.watch(entityProvider).id, accountId: Id(at.account), date: at.date));

typedef BankFilter = ({String? account, bool done});
final bankLinesProvider = AsyncNotifierProvider.autoDispose.family<BankLines, Page<BankLine>, BankFilter>(BankLines.new);

class BankLines extends Paged<BankLine> {
  BankLines(this.filter);
  final BankFilter filter;

  @override
  Future<Page<BankLine>> load(String? cursor) async {
    final page = await ref.read(apiProvider).bank.listBankLines(entityId: ref.read(entityProvider).id, accountId: filter.account.id, state: filter.done ? ListBankLinesState.done : ListBankLinesState.open, cursor: cursor);
    return (items: page.data, next: page.nextCursor?.value);
  }
}

/// Loads again what saving or deleting something can change. What isn't on a screen waits until it is.
void refreshBooks(void Function(ProviderOrFamily) invalidate) => <ProviderOrFamily>[
  setupProvider, accountsProvider, summaryProvider, latestProvider, transactionsProvider, budgetsProvider, recurringProvider, contactsProvider, taxRatesProvider, documentsProvider, documentProvider, //
  incomeReportProvider, netWorthProvider, taxReportProvider, balanceSheetProvider, trialBalanceProvider, agedProvider, membersProvider, invitesProvider, bankImportsProvider, bankLinesProvider, bankChecksProvider, bankComparisonProvider,
].forEach(invalidate);

/// Changes that send exactly this. The generated classes leave out null, which here takes a value away.
class DetailsPatch extends TransactionDetails {
  const DetailsPatch(this.values);
  final Map<String, Object?> values;
  @override
  Map<String, Object?> toJson() => values;
}

class AccountPatch extends AccountUpdate {
  const AccountPatch(this.values);
  final Map<String, Object?> values;
  @override
  Map<String, Object?> toJson() => values;
}

class ContactPatch extends ContactUpdate {
  const ContactPatch(this.values);
  final Map<String, Object?> values;
  @override
  Map<String, Object?> toJson() => values;
}

class EntityPatch extends EntityUpdate {
  const EntityPatch(this.values);
  final Map<String, Object?> values;
  @override
  Map<String, Object?> toJson() => values;
}
