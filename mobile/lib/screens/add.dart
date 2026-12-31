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
import '../motion.dart';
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
  bool _saved = false;
  int _refused = 0;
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
    if (minor == null || _category == null || (foreign && worth == null)) {
      unawaited(HapticFeedback.heavyImpact());
      setState(() => _refused++);
      return;
    }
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
      unawaited(HapticFeedback.mediumImpact());
      final messenger = ScaffoldMessenger.of(context);
      if (!still(context)) {
        setState(() => _saved = true);
        await Future<void>.delayed(SavedTick.time);
        // Closed meanwhile, for example because the session ended.
        if (!mounted) return;
      }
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
    final hue = colorOf(ref.watch(accountByIdProvider)[_category]?.color) ?? Theme.of(context).colorScheme.primary;
    return PopScope(
      canPop: !_saved,
      child: Stack(children: [
        // The screen takes on the colour of the chosen category.
        Positioned.fill(child: LivingLight(Mood.soft(hue, Theme.of(context).brightness))),
        Scaffold(
          backgroundColor: Colors.transparent,
          body: SafeArea(
            child: Narrow(
              child: Column(children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 8, 16, 0),
                  child: Row(spacing: 8, children: [
                    const CloseButton(),
                    Expanded(
                      child: Toggle(
                        options: {TransactionInputKind.expense: 'Expense', TransactionInputKind.income: 'Income'}, value: _kind,
                        onChanged: (kind) => setState(() {
                          if (kind != _kind) _category = null;
                          _kind = kind;
                        }),
                      ),
                    ),
                    const SizedBox(width: 40),
                  ]),
                ),
                Expanded(
                  child: Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (accounts) {
                    final usable = accounts.where((a) => !a.archived);
                    final wallets = usable.where((a) => a.isWallet).toList();
                    final categories = usable.where((a) => a.type == (expense ? AccountType.expense : AccountType.income)).toList();
                    if (wallets.isEmpty || categories.isEmpty) {
                      return const Padding(padding: EdgeInsets.all(24), child: Text('These books have no account or category to use. Add them on the website first.'));
                    }
                    final account = wallets.where((a) => a.id.value == _account).firstOrNull ?? wallets.first;
                    return _form(context, account, wallets, categories);
                  }),
                ),
              ]),
            ),
          ),
        ),
        if (_saved) Positioned.fill(child: Semantics(label: 'Saved', liveRegion: true, child: SavedTick(color: Theme.of(context).colorScheme.primary))),
      ]),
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
    final fields = InputDecoration(isDense: true, counterText: '', fillColor: scheme.onSurface.withValues(alpha: 0.07));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Expanded(
        child: ListView(padding: EdgeInsets.zero, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 20, 24, 12),
            child: Shake(
              times: _refused,
              child: Semantics(
                label: 'Amount', value: '${symbolOf(currency)}${showTyped(_typed)}', liveRegion: true,
                child: ExcludeSemantics(
                  child: SizedBox(
                    height: 76,
                    child: FittedBox(fit: BoxFit.scaleDown, child: _Typed(symbolOf(currency), showTyped(_typed), style: text.displayLarge!.copyWith(fontSize: 64, height: 1.1, color: noAmount ? scheme.error : _typed.isEmpty ? scheme.onSurfaceVariant.withValues(alpha: 0.6) : scheme.onSurface))),
                  ),
                ),
              ),
            ),
          ),
          if (noAmount || noCategory)
            Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(noAmount ? 'Enter an amount' : 'Choose a category', textAlign: TextAlign.center, style: TextStyle(color: scheme.error, fontWeight: FontWeight.w600))),
          SizedBox(
            height: 92 * 2 + 4,
            child: GridView.builder(
              key: ValueKey(_kind),
              scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisExtent: 88, mainAxisSpacing: 4, crossAxisSpacing: 4),
              itemCount: categories.length,
              itemBuilder: (context, i) {
                final c = categories[i];
                return _Choice(c, selected: c.id.value == _category, order: i, onTap: () {
                  unawaited(HapticFeedback.selectionClick());
                  setState(() => _category = c.id.value);
                });
              },
            ),
          ),
          const SizedBox(height: 8),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
              Wrap(spacing: 8, children: [
                ActionChip(avatar: const Icon(Icons.account_balance_wallet_outlined, size: 18), label: Text(account.name), tooltip: 'Account', onPressed: () => _pickAccount(wallets)),
                ActionChip(avatar: const Icon(Icons.calendar_today_outlined, size: 18), label: Text(showDay(_date)), tooltip: 'Date', onPressed: _pickDate),
              ]),
              TextField(controller: _payee, maxLength: 200, textCapitalization: TextCapitalization.sentences, decoration: fields.copyWith(labelText: _kind == TransactionInputKind.expense ? 'Paid to (optional)' : 'Received from (optional)')),
              if (currency != base)
                TextField(
                  controller: _worth, keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: fields.copyWith(labelText: 'Worth in $base', errorText: _checked && _worthIn(base) == null ? 'Enter what this is worth in $base' : null),
                ),
              Failure(_error),
            ]),
          ),
        ]),
      ),
      // The phone's own keyboard takes its place while typing text.
      if (!typing) _Keypad(decimals: decimalsOf(currency) > 0, onPressed: (key) => setState(() => _typed = press(_typed, key, currency))),
      Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: BusyButton(busy: _busy && !_saved, onPressed: () => _save(account, base), child: const Text('Save'))),
    ]);
  }
}

/// The amount being typed. Each new digit springs up into its place.
class _Typed extends StatelessWidget {
  const _Typed(this.symbol, this.amount, {required this.style});
  final String symbol, amount;
  final TextStyle style;

  @override
  Widget build(BuildContext context) {
    var digit = 0;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Text(symbol, style: style),
      for (final c in amount.split(''))
        if (int.tryParse(c) == null || still(context))
          Text(c, style: style)
        else
          // By its place among the digits: the commas move while typing, the digits don't change.
          TweenAnimationBuilder<double>(
            key: ValueKey('${digit++}$c'), tween: Tween(begin: 0, end: 1), duration: const Duration(milliseconds: 420), curve: Curves.easeOutBack,
            builder: (_, value, child) => Opacity(opacity: value.clamp(0, 1), child: Transform.translate(offset: Offset(0, 34 * (1 - value)), child: child)),
            child: Text(c, style: style),
          ),
    ]);
  }
}

class _Choice extends StatelessWidget {
  const _Choice(this.category, {required this.selected, required this.order, required this.onTap});
  final Account category;
  final bool selected;
  final int order;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final time = still(context) ? Duration.zero : const Duration(milliseconds: 500);
    return Enter(
      order: order ~/ 2 + 3,
      child: Springy(
        onTap: onTap, selected: selected,
        child: AnimatedContainer(
          duration: time ~/ 2, padding: const EdgeInsets.all(4),
          decoration: BoxDecoration(color: scheme.onSurface.withValues(alpha: selected ? 1 : 0), borderRadius: BorderRadius.circular(22)),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, spacing: 4, children: [
            AnimatedScale(scale: selected ? 1.12 : 1, duration: time, curve: selected ? Curves.elasticOut : Curves.easeOut, child: CategoryIcon(category.icon, category.color)),
            Flexible(child: Text(category.name, style: Theme.of(context).textTheme.labelSmall?.copyWith(color: selected ? scheme.surface : scheme.onSurface), maxLines: 2, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center)),
          ]),
        ),
      ),
    );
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
