import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Split;

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../money.dart';
import '../widgets.dart';

/// Records an expense or income: amount, category, done. The rest is filled in and can be changed.
class AddScreen extends ConsumerStatefulWidget {
  const AddScreen({super.key});

  @override
  ConsumerState<AddScreen> createState() => _AddScreenState();
}

class _AddScreenState extends ConsumerState<AddScreen> {
  final _key = newKey();
  final _payee = TextEditingController();
  final _worth = TextEditingController();
  var _kind = TransactionInputKind.expense;
  String _typed = '';
  String? _category;
  String? _account;
  String _date = today();
  bool _busy = false;
  bool _checked = false;
  Object? _error;

  String get _accountKey => 'account ${ref.read(entityProvider).id.value}';

  @override
  void initState() {
    super.initState();
    // Most people pay from the same account every time.
    unawaited(ref.read(storageProvider).read(key: _accountKey).then((last) {
      if (mounted && _account == null) setState(() => _account = last);
    }, onError: (_) {}));
  }

  @override
  void dispose() {
    _payee.dispose();
    _worth.dispose();
    super.dispose();
  }

  int? _worthIn(String currency) => toMinor(_worth.text.replaceAll(RegExp(r'[\s,]'), ''), currency);

  Future<void> _save(Account account, String currency) async {
    final minor = toMinor(_typed, account.currency.value);
    final foreign = account.currency.value != currency;
    final worth = foreign ? _worthIn(currency) : null;
    setState(() {
      _checked = true;
      _error = null;
    });
    if (minor == null || _category == null || (foreign && worth == null)) return;
    setState(() => _busy = true);
    final payee = _payee.text.trim();
    try {
      await ref.read(apiProvider).transactions.createTransaction(
        entityId: ref.read(entityProvider).id,
        idempotencyKey: _key,
        body: TransactionInput(
          kind: _kind, date: _date, accountId: account.id, payee: payee.isEmpty ? null : payee,
          splits: [Split(categoryId: Id(_category!), amountMinor: PositiveMinor(minor))],
          baseTotalMinor: worth == null ? null : PositiveMinor(worth),
        ),
      );
      unawaited(ref.read(storageProvider).write(key: _accountKey, value: account.id.value));
      if (!mounted) return;
      refreshBooks(ref.invalidate);
      unawaited(HapticFeedback.lightImpact());
      final messenger = ScaffoldMessenger.of(context);
      Navigator.pop(context);
      messenger.showSnackBar(SnackBar(content: Text('${_kind == TransactionInputKind.expense ? 'Expense' : 'Income'} saved: ${money(minor, account.currency.value)}')));
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = error;
        });
      }
    }
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final day = await showDatePicker(context: context, initialDate: parseDate(_date), firstDate: DateTime(now.year - 10), lastDate: DateTime(now.year + 1, now.month, now.day));
    if (day != null && mounted) setState(() => _date = isoDate(day));
  }

  Future<void> _pickAccount(List<Account> wallets) async {
    final id = await showModalBottomSheet<String>(
      context: context, showDragHandle: true, isScrollControlled: true, useSafeArea: true,
      builder: (context) => ListView(shrinkWrap: true, children: [
        for (final a in wallets)
          ListTile(leading: CategoryIcon(a.icon, a.color, fallback: Icons.account_balance_wallet_outlined), title: Text(a.name), trailing: Text(money(a.balanceMinor.value, a.currency.value)), onTap: () => Navigator.pop(context, a.id.value)),
      ]),
    );
    if (id == null || !mounted) return;
    setState(() {
      _account = id;
      // Another currency can allow fewer decimals.
      final places = decimalsOf(wallets.firstWhere((a) => a.id.value == id).currency.value);
      final [whole, ...rest] = _typed.split('.');
      if (rest.isNotEmpty) _typed = places == 0 ? whole : '$whole.${rest.first.substring(0, min(places, rest.first.length))}';
    });
  }

  @override
  Widget build(BuildContext context) {
    final expense = _kind == TransactionInputKind.expense;
    return Scaffold(
      appBar: AppBar(
        title: SegmentedButton(
          segments: const [ButtonSegment(value: TransactionInputKind.expense, label: Text('Expense')), ButtonSegment(value: TransactionInputKind.income, label: Text('Income'))],
          selected: {_kind}, showSelectedIcon: false,
          onSelectionChanged: (s) => setState(() {
            _kind = s.first;
            _category = null;
          }),
        ),
      ),
      body: SafeArea(
        child: Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (accounts) {
          final usable = accounts.where((a) => !a.archived);
          final wallets = usable.where((a) => a.isWallet).toList();
          final categories = usable.where((a) => a.type == (expense ? AccountType.expense : AccountType.income)).toList();
          if (wallets.isEmpty || categories.isEmpty) {
            return const Padding(padding: EdgeInsets.all(24), child: Text('These books have no account or category to use. Add them on the website first.'));
          }
          final account = wallets.where((a) => a.id.value == _account).firstOrNull ?? wallets.first;
          return Narrow(child: _form(context, account, wallets, categories));
        }),
      ),
    );
  }

  Widget _form(BuildContext context, Account account, List<Account> wallets, List<Account> categories) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final currency = account.currency.value;
    final base = ref.watch(entityProvider).currency;
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    final noAmount = _checked && toMinor(_typed, currency) == null;
    final noCategory = _checked && _category == null;
    void press1(String key) => setState(() => _typed = press(_typed, key, currency));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Expanded(
        child: ListView(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 8, 24, 8),
            child: Semantics(
              label: 'Amount', liveRegion: true,
              child: FittedBox(fit: BoxFit.scaleDown, child: Text('${symbolOf(currency)}${showTyped(_typed)}', style: text.displayMedium?.copyWith(color: noAmount ? scheme.error : _typed.isEmpty ? scheme.onSurfaceVariant : null))),
            ),
          ),
          if (noAmount || noCategory)
            Text(noAmount ? 'Enter an amount' : 'Choose a category', textAlign: TextAlign.center, style: TextStyle(color: scheme.error)),
          SizedBox(
            height: 88 * 2 + 8,
            child: GridView.builder(
              key: ValueKey(_kind),
              scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisExtent: 88, mainAxisSpacing: 4, crossAxisSpacing: 4),
              itemCount: categories.length,
              itemBuilder: (context, i) {
                final c = categories[i];
                final selected = c.id.value == _category;
                return Semantics(
                  button: true, selected: selected,
                  child: InkWell(
                    onTap: () => setState(() => _category = c.id.value),
                    borderRadius: BorderRadius.circular(12),
                    child: Container(
                      decoration: BoxDecoration(color: selected ? scheme.primaryContainer : null, borderRadius: BorderRadius.circular(12), border: Border.all(color: selected ? scheme.primary : Colors.transparent, width: 2)),
                      padding: const EdgeInsets.all(4),
                      child: Column(mainAxisAlignment: MainAxisAlignment.center, spacing: 4, children: [
                        CategoryIcon(c.icon, c.color),
                        Flexible(child: Text(c.name, style: text.labelSmall, maxLines: 2, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center)),
                      ]),
                    ),
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 8),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
              Wrap(spacing: 8, children: [
                ActionChip(avatar: const Icon(Icons.account_balance_wallet_outlined, size: 18), label: Text(account.name), tooltip: 'Account', onPressed: () => _pickAccount(wallets)),
                ActionChip(avatar: const Icon(Icons.calendar_today_outlined, size: 18), label: Text(showDay(_date)), tooltip: 'Date', onPressed: _pickDate),
              ]),
              TextField(controller: _payee, maxLength: 200, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(isDense: true, labelText: _kind == TransactionInputKind.expense ? 'Paid to (optional)' : 'Received from (optional)', counterText: '')),
              if (currency != base)
                TextField(
                  controller: _worth, keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(isDense: true, labelText: 'Worth in $base', errorText: _checked && _worthIn(base) == null ? 'Enter what this is worth in $base' : null),
                ),
              Failure(_error),
            ]),
          ),
        ]),
      ),
      // The phone's own keyboard takes its place while typing text.
      if (!typing) _Keypad(decimals: decimalsOf(currency) > 0, onPressed: press1),
      Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: BusyButton(busy: _busy, onPressed: () => _save(account, base), child: const Text('Save'))),
    ]);
  }
}

class _Keypad extends StatelessWidget {
  const _Keypad({required this.decimals, required this.onPressed});
  final bool decimals;
  final void Function(String key) onPressed;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 12),
    child: Column(children: [
      for (final row in const ['123', '456', '789', '.0<'])
        Row(children: [
          for (final key in row.split(''))
            Expanded(
              child: SizedBox(
                height: 52,
                child: TextButton(
                  style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.onSurface, textStyle: Theme.of(context).textTheme.headlineSmall),
                  onPressed: key == '.' && !decimals ? null : () {
                    unawaited(HapticFeedback.selectionClick());
                    onPressed(key);
                  },
                  onLongPress: key == '<' ? () {
                    for (var i = 0; i < 15; i++) {
                      onPressed('<');
                    }
                  } : null,
                  child: key == '<' ? const Icon(Icons.backspace_outlined, semanticLabel: 'Delete') : Text(key),
                ),
              ),
            ),
        ]),
    ]),
  );
}
