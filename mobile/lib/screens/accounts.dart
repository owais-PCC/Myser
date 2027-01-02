import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../currencies.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../widgets.dart';
import 'bank.dart';
import 'transactions.dart';

const _kinds = {
  'asset/bank': 'Bank account', 'asset/cash': 'Cash', 'asset/wallet': 'Mobile wallet', 'liability/credit_card': 'Credit card', 'asset/loan_given': 'Money I lent', //
  'liability/loan_taken': 'Money I borrowed', 'asset/other': 'Something else I own', 'liability/other': 'Something else I owe',
};
const _system = {'receivable': 'Unpaid invoices', 'payable': 'Unpaid bills', 'tax_payable': 'Tax on invoices and bills'};
String kindOf(Account a) => _system[a.subtype] ?? _kinds['${a.type.toJson()}/${a.subtype}'] ?? 'Account';

/// What is owned and owed.
class AccountsPage extends ConsumerWidget {
  const AccountsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final can = ref.watch(entityProvider).canPost;
    final waiting = {for (final o in ref.watch(bankImportsProvider).value?.open ?? const <BankImportsOpenItem>[]) o.accountId.value: o.lines};
    Widget group(String title, List<Account> list, int order) => Section(title: title, order: order, children: [
      for (final a in list)
        ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2), leading: CategoryIcon(a.icon, a.color, fallback: walletIcon(a)), title: Text(a.name), subtitle: Text([kindOf(a), if (waiting[a.id.value] case final n?) '$n to review'].join(' · ')),
          trailing: AtEnd(child: Text(money(a.balanceMinor.value, a.currency.value), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()]))),
          onTap: () => openSheet<void>(context, (_) => _AccountSheet(a.id.value)),
        ),
    ]);
    return SubPage(
      title: 'Accounts',
      button: can ? AddButton('Add account', onPressed: () => openSheet<void>(context, (_) => const AccountForm())) : null,
      child: ListView(padding: const EdgeInsets.only(bottom: 104), children: [
        Narrow(
          child: Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (all) {
            final money = all.where((a) => a.type == AccountType.asset || a.type == AccountType.liability);
            final open = money.where((a) => !a.archived);
            final owned = open.where((a) => a.type == AccountType.asset).toList();
            final owed = open.where((a) => a.type == AccountType.liability).toList();
            final archived = money.where((a) => a.archived).toList();
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (owned.isNotEmpty) group('What you have', owned, 0),
              if (owed.isNotEmpty) group('What you owe', owed, 2),
              if (archived.isNotEmpty) group('Archived', archived, 4),
            ]);
          }),
        ),
      ]),
    );
  }
}

class _AccountSheet extends ConsumerWidget {
  const _AccountSheet(this.id);
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final a = ref.watch(accountByIdProvider)[id];
    final can = ref.watch(entityProvider).canPost;
    if (a == null) return const SizedBox.shrink();
    return Sheet(children: [
      Row(spacing: 14, children: [
        CategoryIcon(a.icon, a.color, fallback: walletIcon(a)),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(a.name, style: Theme.of(context).textTheme.titleLarge), Text(kindOf(a))])),
      ]),
      FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Rolling(money(a.balanceMinor.value, a.currency.value), style: Theme.of(context).textTheme.displaySmall)),
      if (a.balanceConfirmedAt == null && a.isWallet && can) const Text('Tell Myserly the real balance once, and it keeps it up to date from there.'),
      if (can && a.isWallet && !a.archived) FilledButton(onPressed: () => openSheet<void>(context, (_) => BalanceForm(a)), child: const Text('Set balance')),
      if (can && a.isWallet && !a.archived) OutlinedButton(onPressed: () => openPage<void>(context, BankPage(account: a.id.value)), child: const Text('Bank statements')),
      Row(spacing: 10, children: [
        Expanded(child: OutlinedButton(onPressed: () => openPage<void>(context, TransactionsPage(a.name, (q: null, kind: null, account: a.id.value, from: null, to: null))), child: const Text('Transactions'))),
        if (can) Expanded(child: OutlinedButton(onPressed: () => openSheet<void>(context, (_) => AccountForm(account: a)), child: const Text('Edit'))),
      ]),
    ]);
  }
}

/// Says what an account really holds.
class BalanceForm extends ConsumerStatefulWidget {
  const BalanceForm(this.account, {super.key, this.date, this.minor});
  final Account account;

  /// The day and the balance to begin with.
  final String? date;
  final int? minor;

  @override
  ConsumerState<BalanceForm> createState() => BalanceFormState();
}

class BalanceFormState extends ConsumerState<BalanceForm> with Working {
  final _key = newKey();
  late final _balance = TextEditingController(text: widget.minor != null ? toText(widget.minor!, widget.account.currency.value) : widget.account.balanceConfirmedAt == null ? '' : toText(widget.account.balanceMinor.value, widget.account.currency.value));
  final _worth = TextEditingController();
  late String _date = widget.date ?? today();
  bool _checked = false;

  @override
  void dispose() {
    _balance.dispose();
    _worth.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.account;
    final base = ref.watch(entityProvider).currency;
    final foreign = a.currency.value != base;
    final balance = parseMinor(_balance.text, a.currency.value, negative: true);
    final worth = parseMinor(_worth.text, base, negative: true);
    const wrong = 'Enter an amount. Zero is fine.';
    return Sheet(title: 'Set balance: ${a.name}', children: [
      TextBox('${a.type == AccountType.liability ? 'Amount you owe' : 'Balance'} (${a.currency.value})', _balance, type: const TextInputType.numberWithOptions(decimal: true, signed: true), max: 20, focus: true, onChanged: (_) => setState(() {}), error: _checked && balance == null ? wrong : null, help: 'Myserly records the difference. It won’t count as income or spending.'),
      if (foreign) TextBox('Worth in $base', _worth, type: number, max: 20, onChanged: (_) => setState(() {}), error: _checked && worth == null ? wrong : null),
      DateBox('As of the end of', _date, onChanged: (d) => setState(() => _date = d)),
      Failure(error),
      BusyButton(busy: busy, child: const Text('Save'), onPressed: () async {
        setState(() => _checked = true);
        if (balance == null || (foreign && worth == null)) return;
        final ok = await work(() => ref.read(apiProvider).accounts.setAccountBalance(
          entityId: ref.read(entityProvider).id, accountId: a.id, idempotencyKey: _key, body: SetAccountBalanceRequest(date: _date, balanceMinor: SignedMinor(balance), baseBalanceMinor: foreign ? SignedMinor(worth!) : null),
        ));
        if (ok && mounted) done('Balance updated');
      }),
    ]);
  }
}

/// The colours offered for categories.
const _colors = ['#FF6B6B', '#F0932B', '#FDCB6E', '#6AB04C', '#22A6B3', '#74B9FF', '#4834D4', '#A29BFE', '#E056FD', '#FD79A8', '#B2BEC3'];

/// Adds an account from where one is being chosen. Returns its id once it is among the others.
Future<String?> addWallet(BuildContext context, WidgetRef ref, {String? currency}) async {
  final id = await openSheet<String>(context, (_) => AccountForm(currency: currency));
  if (id == null || !context.mounted) return null;
  try {
    return (await ref.read(accountsProvider.future)).any((a) => a.id.value == id && (currency == null || a.currency.value == currency)) ? id : null;
  } on Problem {
    return null; // Loading again fails: the screen says so itself.
  }
}

/// Adds or changes an account, or a category when [category] is given.
class AccountForm extends ConsumerStatefulWidget {
  const AccountForm({super.key, this.account, this.category, this.currency});
  final Account? account;

  /// What to begin with for a new one. Else that of the books.
  final String? currency;
  final AccountType? category;

  @override
  ConsumerState<AccountForm> createState() => _AccountFormState();
}

class _AccountFormState extends ConsumerState<AccountForm> with Working {
  final _key = newKey();
  late final _name = TextEditingController(text: widget.account?.name);
  late final _icon = TextEditingController(text: widget.account?.icon);
  late String? _color = widget.account?.color ?? (widget.category == null ? null : _colors[5]);
  late bool _deductible = widget.account?.deductible ?? false;
  String _kind = 'asset/bank';
  late String _currency = widget.currency ?? ref.read(entityProvider).currency;
  bool _checked = false;

  @override
  void dispose() {
    _name.dispose();
    _icon.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _checked = true);
    final name = _name.text.trim();
    if (name.isEmpty) return;
    final icon = _icon.text.trim().isEmpty ? null : _icon.text.trim();
    final api = ref.read(apiProvider).accounts;
    final books = ref.read(entityProvider).id;
    final category = widget.category;
    final deductible = category == AccountType.expense ? _deductible : null;
    String? made;
    final ok = await work(() async {
      if (widget.account case final a?) {
        await api.updateAccount(entityId: books, accountId: a.id, body: AccountPatch({'name': name, if (category != null) ...{'icon': icon, 'color': _color, 'deductible': ?deductible}}));
      } else {
        final [type, subtype] = category == null ? _kind.split('/') : [category.toJson(), 'category'];
        final account = await api.createAccount(entityId: books, idempotencyKey: _key, body: AccountCreate(
          type: AccountType.fromJson(type), subtype: AccountCreateSubtype.fromJson(subtype), name: name, deductible: deductible, icon: category == null ? null : icon, color: category == null ? null : _color, currency: category == null ? Currency(_currency) : null,
        ));
        made = account.id.value;
      }
    });
    if (ok && mounted) done('Saved', made);
  }

  @override
  Widget build(BuildContext context) {
    final category = widget.category != null;
    final a = widget.account;
    final scheme = Theme.of(context).colorScheme;
    return Sheet(title: '${a == null ? 'Add' : 'Edit'} ${category ? 'category' : 'account'}', children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
        if (category) SizedBox(width: 84, child: TextBox('Icon', _icon, max: 8, hint: '🍎')),
        Expanded(child: TextBox('Name', _name, max: 100, focus: a == null, hint: category ? null : 'The name of your bank, for example', onChanged: (_) => setState(() {}), error: _checked && _name.text.trim().isEmpty ? 'Enter a name' : null)),
      ]),
      if (category)
        Wrap(spacing: 10, runSpacing: 10, children: [
          for (final c in {..._colors, ?_color})
            Springy(
              onTap: () => setState(() => _color = c), selected: c == _color, label: 'Colour ${_colors.indexOf(c) + 1}',
              child: Container(
                width: 40, height: 40, decoration: BoxDecoration(color: colorOf(c), shape: BoxShape.circle, border: c == _color ? Border.all(color: scheme.onSurface, width: 3) : null),
                child: c == _color ? Icon(Icons.check_rounded, size: 20, color: scheme.onSurface) : null,
              ),
            ),
        ]),
      if (widget.category == AccountType.expense)
        SwitchListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 4), title: const Text('Tax-deductible'), subtitle: const Text('Adds it up for you in Reports'), value: _deductible, onChanged: (v) => setState(() => _deductible = v)),
      if (a == null && !category) ...[
        Chooser('Kind', options: [for (final k in _kinds.entries) option(k.key, k.value)], value: _kind, onChanged: (k) => setState(() => _kind = k)),
        Chooser('Currency', options: currencyOptions, value: _currency, onChanged: (c) => setState(() => _currency = c)),
      ],
      Failure(error),
      BusyButton(busy: busy, onPressed: _save, child: const Text('Save')),
      if (a != null && !a.system) ...[
        OutlinedButton(
          onPressed: busy ? null : () async {
            final ok = await work(() => ref.read(apiProvider).accounts.updateAccount(entityId: ref.read(entityProvider).id, accountId: a.id, body: AccountUpdate(archived: !a.archived)));
            if (ok && mounted) done(a.archived ? 'Restored' : 'Archived');
          },
          child: Text(a.archived ? 'Restore' : 'Archive'),
        ),
        if (!a.archived) Text('Archiving hides it from new entries. Past transactions stay as they are.', style: TextStyle(color: scheme.onSurfaceVariant)),
      ],
    ]);
  }
}

class CategoriesPage extends ConsumerStatefulWidget {
  const CategoriesPage({super.key});

  @override
  ConsumerState<CategoriesPage> createState() => _CategoriesPageState();
}

class _CategoriesPageState extends ConsumerState<CategoriesPage> {
  AccountType _type = AccountType.expense;

  @override
  Widget build(BuildContext context) {
    final can = ref.watch(entityProvider).canPost;
    void open([Account? a]) => unawaited(openSheet<void>(context, (_) => AccountForm(account: a, category: _type)));
    Widget list(Iterable<Account> all) => Column(children: [
      for (final a in all) ListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2), leading: CategoryIcon(a.icon, a.color), title: Text(a.name), subtitle: a.deductible ? const Text('Tax-deductible') : null, onTap: can ? () => open(a) : null),
    ]);
    return SubPage(
      title: 'Categories',
      button: can ? AddButton('Add category', onPressed: open) : null,
      child: ListView(padding: const EdgeInsets.only(bottom: 104), children: [
        Narrow(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 12), child: Toggle(options: {AccountType.expense: ref.watch(entityProvider).isBusiness ? 'Expenses' : 'Spending', AccountType.income: 'Income'}, value: _type, onChanged: (t) => setState(() => _type = t))),
            Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (all) {
              final mine = all.where((a) => a.isCategory(_type));
              final archived = mine.where((a) => a.archived);
              return Column(key: ValueKey(_type), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Section(children: [list(mine.where((a) => !a.archived))]),
                if (archived.isNotEmpty) Section(title: 'Archived', order: 2, children: [list(archived)]),
              ]);
            }),
          ]),
        ),
      ]),
    );
  }
}
