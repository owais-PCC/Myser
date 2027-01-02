import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' as api show Month;
import '../api/myser_api.dart' hide Problem, Month;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../widgets.dart';
import 'accounts.dart';
import 'add.dart';
import 'document_edit.dart';
import 'recurring.dart';
import 'settings.dart';

/// The steps this version of the app knows, with what the overview calls them.
final _steps = <SetupStepId, (IconData, String)>{
  SetupStepId.accounts: (Icons.account_balance_wallet_outlined, 'Add the places you keep money'), SetupStepId.balances: (Icons.pin_outlined, 'Say how much is in each'), //
  SetupStepId.invoiceDetails: (Icons.storefront_outlined, 'Add your business details'), SetupStepId.budget: (Icons.savings_outlined, 'Set a budget'),
  SetupStepId.people: (Icons.group_add_outlined, 'Add another person'), SetupStepId.recurring: (Icons.event_repeat_rounded, 'Add regular payments'), SetupStepId.firstEntry: (Icons.bolt_rounded, 'Record your first expense'),
};

/// Leads through setting up the books, one thing at a time (ADR-048). Everything can be skipped: the overview keeps what is left.
class SetupScreen extends ConsumerWidget {
  const SetupScreen({super.key, required this.close, this.start});

  /// Leaves for the books.
  final VoidCallback close;

  /// Where to begin. Else at the first step that isn't done.
  final SetupStepId? start;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final setup = ref.watch(setupProvider);
    if (setup case AsyncValue(hasValue: true, :final value?)) {
      final steps = [for (final s in value.steps) if (_steps.containsKey(s.id)) s];
      if (steps.isNotEmpty) return _Wizard(steps, start: start, close: close);
    }
    return Scaffold(
      appBar: AppBar(automaticallyImplyLeading: false, actions: [IconButton(onPressed: close, icon: const Icon(Icons.close_rounded), tooltip: 'Do this later')]),
      body: setup.hasError ? LoadError(setup.error!, retry: () => ref.invalidate(setupProvider)) : const Loading(),
    );
  }
}

class _Wizard extends StatefulWidget {
  const _Wizard(this.steps, {required this.start, required this.close});
  final List<SetupStepsItem> steps;
  final SetupStepId? start;
  final VoidCallback close;

  @override
  State<_Wizard> createState() => _WizardState();
}

class _WizardState extends State<_Wizard> {
  late int _at = _first();
  bool _forward = true;

  int _first() {
    final at = widget.steps.indexWhere((s) => widget.start == null ? !s.done : s.id == widget.start);
    return at < 0 ? 0 : at;
  }

  void _go(int to) {
    FocusScope.of(context).unfocus();
    setState(() {
      _forward = to > _at;
      _at = to;
    });
  }

  @override
  Widget build(BuildContext context) {
    final steps = widget.steps;
    final end = _at >= steps.length;
    final time = still(context) ? Duration.zero : const Duration(milliseconds: 420);
    void next() => _go(_at + 1);
    void back() => _go(_at - 1);
    return PopScope(
      canPop: _at == 0 || end,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) back();
      },
      child: AnnotatedRegion(
        value: SystemUiOverlayStyle.light,
        // Each step is a page of its own, so that a message stands above its buttons.
        child: Material(
          child: LivingLight(
            Mood.forest,
            child: SafeArea(
              bottom: false,
              child: Column(children: [
                if (!end)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(8, 4, 8, 0),
                    child: Row(spacing: 8, children: [
                      SizedBox(width: 48, height: 48, child: _at == 0 ? null : IconButton(onPressed: back, icon: const Icon(Icons.arrow_back_rounded), color: Colors.white, tooltip: 'Back')),
                      Expanded(
                        child: Semantics(
                          label: 'Step ${_at + 1} of ${steps.length}', excludeSemantics: true,
                          child: Row(spacing: 5, children: [
                            for (var i = 0; i < steps.length; i++)
                              Expanded(child: AnimatedContainer(duration: time, height: 5, decoration: BoxDecoration(color: Colors.white.withValues(alpha: i <= _at ? 1 : 0.28), borderRadius: BorderRadius.circular(3)))),
                          ]),
                        ),
                      ),
                      IconButton(onPressed: widget.close, icon: const Icon(Icons.close_rounded), color: Colors.white, tooltip: 'Do this later'),
                    ]),
                  ),
                Expanded(
                  child: AnimatedSwitcher(
                    duration: time, switchInCurve: settle, switchOutCurve: Curves.easeIn,
                    transitionBuilder: (child, animation) => FadeTransition(
                      opacity: animation,
                      child: SlideTransition(position: animation.drive(Tween(begin: Offset((child.key == ValueKey(_at)) == _forward ? 0.16 : -0.16, 0), end: Offset.zero)), child: child),
                    ),
                    child: KeyedSubtree(
                      key: ValueKey(_at),
                      child: end ? _Done(close: widget.close) : switch (steps[_at].id) {
                        SetupStepId.accounts => _Places(next: next, done: steps[_at].done),
                        SetupStepId.balances => _Balances(next: next, done: steps[_at].done),
                        SetupStepId.invoiceDetails => _BusinessDetails(next: next, done: steps[_at].done),
                        SetupStepId.budget => _Budget(next: next, done: steps[_at].done),
                        SetupStepId.people => _People(next: next, done: steps[_at].done),
                        SetupStepId.recurring => _Regular(next: next, done: steps[_at].done),
                        _ => _FirstEntry(next: next, done: steps[_at].done),
                      },
                    ),
                  ),
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

/// A step: what it is about on the light, and a page over it with what to do. The buttons always stay in sight.
class _Step extends StatelessWidget {
  const _Step({required this.title, required this.text, required this.children, required this.next, this.save, this.busy = false, this.skip = true, this.error});
  final String title, text;
  final List<Widget> children;
  final VoidCallback next;

  /// What the main button does first. Without it, the button only goes on.
  final VoidCallback? save;
  final bool busy;

  /// Nothing was entered yet, so going on is skipping.
  final bool skip;
  final Object? error;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final words = Theme.of(context).textTheme;
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;
    return Scaffold(
      backgroundColor: Colors.transparent, resizeToAvoidBottomInset: false,
      body: CustomScrollView(slivers: [
        SliverToBoxAdapter(
          child: Narrow(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 20, 24, 28),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
                Enter(child: Semantics(header: true, child: Text(title, style: words.headlineLarge?.copyWith(color: Colors.white, height: 1.08)))),
                Enter(order: 1, child: Text(text, style: words.bodyLarge?.copyWith(color: Colors.white.withValues(alpha: 0.86)))),
              ]),
            ),
          ),
        ),
        SliverToBoxAdapter(
          child: Material(
            color: scheme.surface, borderRadius: const BorderRadius.vertical(top: Radius.circular(36)),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
              child: Narrow(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: children)),
            ),
          ),
        ),
        // The page reaches down to the buttons, however little is on it.
        SliverFillRemaining(hasScrollBody: false, child: ColoredBox(color: scheme.surface)),
      ]),
      bottomNavigationBar: Material(
        color: scheme.surface,
        child: SafeArea(
          top: false, minimum: EdgeInsets.only(bottom: 16 + keyboard),
          child: Narrow(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, spacing: 8, children: [
                Failure(error),
                if (save != null) BusyButton(busy: busy, onPressed: save, child: const Text('Save and continue')) else if (!skip) FilledButton(onPressed: next, child: const Text('Continue')),
                if (skip) OutlinedButton(onPressed: busy ? null : next, child: const Text('Skip for now')),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

/// A large button with what it adds.
class _Tile extends StatelessWidget {
  const _Tile(this.icon, this.title, this.about, {required this.onTap, this.order = 0});
  final IconData icon;
  final String title, about;
  final VoidCallback onTap;
  final int order;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Enter(
      order: order + 2,
      child: Springy(
        depth: 0.97, label: '$title. $about',
        onTap: () {
          unawaited(HapticFeedback.selectionClick());
          onTap();
        },
        child: ExcludeSemantics(
          child: Container(
            padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: scheme.surfaceContainerHighest, borderRadius: BorderRadius.circular(24)),
            child: Row(spacing: 14, children: [
              Container(width: 48, height: 48, decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(17)), child: Icon(icon, size: 22, color: scheme.onPrimaryContainer)),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: Theme.of(context).textTheme.titleMedium), Text(about, style: TextStyle(color: scheme.onSurfaceVariant)),
              ])),
              Icon(Icons.add_rounded, color: scheme.onSurfaceVariant),
            ]),
          ),
        ),
      ),
    );
  }
}

List<Account> _money(WidgetRef ref) => [for (final a in ref.watch(accountsProvider).value ?? const <Account>[]) if (a.holdsMoney && !a.archived) a];

class _Places extends ConsumerWidget {
  const _Places({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final places = _money(ref);
    void add(String kind) => unawaited(openSheet<void>(context, (_) => _PlaceForm(kind)));
    return _Step(
      title: 'Where do you keep your money?', text: 'Add every place. With each expense you choose where the money came from, so you always know how much is where.', //
      next: next, skip: !done && places.length < 2,
      children: [
        Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (_) => Section(inset: 0, children: [
          for (final a in places)
            ListTile(
              key: ValueKey(a.id.value), contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: CategoryIcon(a.icon, a.color, fallback: walletIcon(a)), title: Text(a.name), subtitle: kindOf(a) == a.name ? null : Text(kindOf(a)),
              trailing: const Icon(Icons.edit_outlined, size: 20), onTap: () => openSheet<void>(context, (_) => AccountForm(account: a)),
            ),
        ])),
        _Tile(Icons.account_balance_outlined, 'Bank account', 'Choose your bank or type its name', onTap: () => add('bank')),
        _Tile(Icons.account_balance_wallet_outlined, 'Mobile wallet', ref.watch(entityProvider).country == 'PK' ? 'Easypaisa, JazzCash, NayaPay, …' : 'PayPal, Wise, …', order: 1, onTap: () => add('wallet')),
        _Tile(Icons.credit_card_rounded, 'Credit card', 'Counts as money you owe', order: 2, onTap: () => add('credit_card')),
        _Tile(Icons.payments_outlined, 'More cash', 'Savings at home or a shop till, for example', order: 3, onTap: () => add('cash')),
      ],
    );
  }
}

/// Names to tap instead of typing them, in the countries we know best.
const _banks = {
  'PK': ['Meezan Bank', 'HBL', 'UBL', 'MCB Bank', 'Bank Alfalah', 'Allied Bank', 'Bank Al Habib', 'Faysal Bank', 'Askari Bank', 'Standard Chartered'], 'AU': ['CommBank', 'Westpac', 'ANZ', 'NAB', 'ING', 'Macquarie', 'Bendigo Bank'], //
};
const _wallets = {'PK': ['Easypaisa', 'JazzCash', 'NayaPay', 'SadaPay'], 'AU': ['PayPal', 'Wise']};

class _PlaceForm extends ConsumerStatefulWidget {
  const _PlaceForm(this.kind);
  final String kind;

  @override
  ConsumerState<_PlaceForm> createState() => _PlaceFormState();
}

class _PlaceFormState extends ConsumerState<_PlaceForm> with Working {
  final _key = newKey();
  final _name = TextEditingController();
  bool _checked = false;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _save(String name) async {
    setState(() => _checked = true);
    if (name.isEmpty) return;
    final entity = ref.read(entityProvider);
    final ok = await work(() => ref.read(apiProvider).accounts.createAccount(entityId: entity.id, idempotencyKey: _key, body: AccountCreate(
      type: widget.kind == 'credit_card' ? AccountType.liability : AccountType.asset, subtype: AccountCreateSubtype.fromJson(widget.kind), name: name, currency: Currency(entity.currency),
    )));
    if (ok && mounted) done('$name added');
  }

  @override
  Widget build(BuildContext context) {
    final country = ref.watch(entityProvider).country;
    final taken = {for (final a in _money(ref)) a.name};
    final known = [for (final n in (widget.kind == 'wallet' ? _wallets : widget.kind == 'cash' ? const <String, List<String>>{} : _banks)[country] ?? const <String>[]) if (!taken.contains(n)) n];
    final (title, hint) = switch (widget.kind) {
      'bank' => ('Which bank?', 'The name of your bank'), 'wallet' => ('Which wallet?', 'The name of the wallet'), 'credit_card' => ('Which credit card?', 'The bank or the card’s name'), _ => ('Where is this cash?', 'Savings at home'),
    };
    return Sheet(title: title, children: [
      if (known.isNotEmpty)
        Wrap(spacing: 8, children: [
          for (final n in known) ActionChip(label: Text(n), onPressed: busy ? null : () {
            final name = widget.kind == 'credit_card' ? '$n card' : n;
            _name.text = name;
            unawaited(_save(name));
          }),
        ]),
      TextBox(known.isEmpty ? 'Name' : 'Or type a name', _name, max: 100, hint: hint, focus: known.isEmpty, onChanged: (_) => setState(() {}), error: _checked && _name.text.trim().isEmpty ? 'Enter a name' : null),
      Text('The name is enough. Myserly isn’t connected to your bank and never asks for its password.', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      Failure(error),
      BusyButton(busy: busy, onPressed: () => _save(_name.text.trim()), child: const Text('Add')),
    ]);
  }
}

class _Balances extends ConsumerStatefulWidget {
  const _Balances({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  ConsumerState<_Balances> createState() => _BalancesState();
}

class _BalancesState extends ConsumerState<_Balances> with Working {
  /// Both by account: what is in it, and for another currency, what that is worth.
  final _amounts = <String, TextEditingController>{}, _worth = <String, TextEditingController>{};
  final _keys = <String, String>{};
  bool _checked = false;

  @override
  void dispose() {
    for (final c in [..._amounts.values, ..._worth.values]) {
      c.dispose();
    }
    super.dispose();
  }

  String _start(Account a) => a.balanceConfirmedAt == null ? '' : toText(a.balanceMinor.value, a.currency.value);
  TextEditingController _of(Account a) => _amounts[a.id.value] ??= TextEditingController(text: _start(a));
  TextEditingController _worthOf(Account a) => _worth[a.id.value] ??= TextEditingController();

  Future<void> _save(List<Account> changed, String base) async {
    setState(() => _checked = true);
    bool foreign(Account a) => a.currency.value != base;
    if (changed.any((a) => parseMinor(_of(a).text, a.currency.value, negative: true) == null || (foreign(a) && parseMinor(_worthOf(a).text, base, negative: true) == null))) return;
    final books = ref.read(entityProvider).id;
    final ok = await work(() async {
      // One after the other, so that after a failure only the rest is sent again.
      for (final a in changed) {
        await ref.read(apiProvider).accounts.setAccountBalance(entityId: books, accountId: a.id, idempotencyKey: _keys['${a.id.value} ${_of(a).text} ${_worthOf(a).text}'] ??= newKey(), body: SetAccountBalanceRequest(
          date: today(), balanceMinor: SignedMinor(parseMinor(_of(a).text, a.currency.value, negative: true)!), baseBalanceMinor: foreign(a) ? SignedMinor(parseMinor(_worthOf(a).text, base, negative: true)!) : null,
        ));
      }
    });
    if (ok) widget.next();
  }

  @override
  Widget build(BuildContext context) {
    final base = ref.watch(entityProvider).currency;
    final places = _money(ref);
    final changed = [for (final a in places) if (_of(a).text.trim().isNotEmpty && _of(a).text != _start(a)) a];
    final total = places.fold(0, (sum, a) => a.currency.value != base ? sum : sum + (a.type == AccountType.liability ? -1 : 1) * (parseMinor(_of(a).text, base, negative: true) ?? 0));
    String? wrong(TextEditingController c, String currency) => _checked && parseMinor(c.text, currency, negative: true) == null ? 'Enter an amount. Zero is fine.' : null;
    return _Step(
      title: 'How much is in each right now?', text: 'This is the amount you currently have in each place. You can skip this, but your balances and reports are only accurate once Myserly knows where you start.', //
      next: widget.next, busy: busy, error: error, skip: !widget.done && changed.isEmpty, save: changed.isEmpty ? null : () => _save(changed, base),
      children: [
        for (final a in places) ...[
          Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
            Padding(padding: const EdgeInsets.only(top: 6), child: CategoryIcon(a.icon, a.color, fallback: walletIcon(a))),
            Expanded(child: TextBox(a.type == AccountType.liability ? '${a.name}: what you owe' : a.name, _of(a), type: const TextInputType.numberWithOptions(decimal: true, signed: true), max: 20, hint: '${symbolOf(a.currency.value)}0', onChanged: (_) => setState(() {}), error: changed.contains(a) ? wrong(_of(a), a.currency.value) : null)),
          ]),
          if (a.currency.value != base && changed.contains(a))
            Padding(padding: const EdgeInsets.only(left: 56), child: TextBox('Worth in $base', _worthOf(a), type: number, max: 20, onChanged: (_) => setState(() {}), error: wrong(_worthOf(a), base))),
        ],
        if (places.length > 1) Line('Together', money(total, base), strong: true),
        Text('This isn’t counted as income. Any amount can be corrected later under Accounts.', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      ],
    );
  }
}

/// What invoices show, and whether tax is added.
class _BusinessDetails extends ConsumerStatefulWidget {
  const _BusinessDetails({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  ConsumerState<_BusinessDetails> createState() => _BusinessDetailsState();
}

class _BusinessDetailsState extends ConsumerState<_BusinessDetails> with Working {
  late final _details = TextEditingController(text: ref.read(entityProvider).invoiceDetails);
  late final _number = TextEditingController(text: ref.read(entityProvider).taxNumber);
  late bool _registered = ref.read(entityProvider).taxRegistered;

  @override
  void dispose() {
    _details.dispose();
    _number.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final australia = entity.country == 'AU';
    final tax = australia ? 'GST' : 'sales tax';
    String? text(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    final empty = text(_details) == null && text(_number) == null && !_registered;
    return _Step(
      title: 'What should your invoices say?', text: 'Customers see this under “${entity.name}” on every invoice and estimate.', next: widget.next, busy: busy, error: error, skip: !widget.done && empty,
      save: empty ? null : () async {
        final ok = await work(() => ref.read(apiProvider).entities.updateEntity(entityId: entity.id, body: EntityPatch({'invoice_details': text(_details), 'tax_number': text(_number), 'tax_registered': _registered})));
        if (!ok) return;
        ref.invalidate(meProvider);
        widget.next();
      },
      children: [
        TextBox('Your business details', _details, max: 1000, lines: 6, onChanged: (_) => setState(() {}), help: 'Address, phone, and the bank account to pay into, for example.'),
        TextBox(australia ? 'ABN' : 'Tax number (optional)', _number, max: 50, onChanged: (_) => setState(() {})),
        SwitchListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 4), title: Text('Registered for $tax'), subtitle: Text('Turn this on only if you charge your customers $tax. You choose the rates in Settings.'), value: _registered, onChanged: (v) => setState(() => _registered = v)),
      ],
    );
  }
}

class _Budget extends ConsumerStatefulWidget {
  const _Budget({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  ConsumerState<_Budget> createState() => _BudgetState();
}

class _BudgetState extends ConsumerState<_Budget> with Working {
  final _income = TextEditingController(), _limit = TextEditingController();
  final _amounts = <String, TextEditingController>{};
  bool _open = false, _checked = false;

  @override
  void dispose() {
    for (final c in [_income, _limit, ..._amounts.values]) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _of(String category) => _amounts[category] ??= TextEditingController();

  /// The server knows how a first budget is divided.
  Future<void> _suggest(int income) async {
    FocusScope.of(context).unfocus();
    final currency = ref.read(entityProvider).currency;
    BudgetSuggestion? found;
    final ok = await work(() async => found = await ref.read(apiProvider).budgets.suggestBudget(entityId: ref.read(entityProvider).id, incomeMinor: PositiveMinor(income)));
    if (!ok || !mounted) return;
    unawaited(HapticFeedback.mediumImpact());
    setState(() {
      _limit.text = toText(found!.totalMinor.value, currency);
      for (final c in _amounts.values) {
        c.clear();
      }
      for (final c in found!.categories) {
        _of(c.accountId.value).text = toText(c.amountMinor.value, currency);
      }
      _open = true;
    });
  }

  Future<void> _save(Map<String?, int> amounts) async {
    final books = ref.read(entityProvider).id;
    final month = api.Month(today().substring(0, 7));
    final ok = await work(() => Future.wait([
      for (final MapEntry(key: category, value: minor) in amounts.entries) ref.read(apiProvider).budgets.setBudget(entityId: books, body: BudgetInput(month: month, accountId: category, amountMinor: minor)),
    ]));
    if (ok) widget.next();
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final currency = entity.currency;
    final all = [for (final a in ref.watch(accountsProvider).value ?? const <Account>[]) if (a.isCategory(AccountType.expense) && !a.archived) a];
    bool filled(String id) => (_amounts[id]?.text.trim() ?? '').isNotEmpty;
    final income = parseMinor(_income.text, currency) ?? 0;
    final bad = [_limit, ..._amounts.values].any((c) => c.text.trim().isNotEmpty && parseMinor(c.text, currency) == null);
    final amounts = <String?, int>{
      if (parseMinor(_limit.text, currency) case final limit? when limit > 0) null: limit,
      for (final a in all) if (filled(a.id.value)) if (parseMinor(_of(a.id.value).text, currency) case final minor? when minor > 0) a.id.value: minor,
    };
    final sum = amounts.entries.fold(0, (sum, e) => e.key == null ? sum : sum + e.value);
    final over = amounts[null] != null && sum > amounts[null]!;
    final scheme = Theme.of(context).colorScheme;
    String? wrong(TextEditingController c) => _checked && c.text.trim().isNotEmpty && parseMinor(c.text, currency) == null ? 'Enter an amount' : null;
    return _Step(
      title: 'Do you want to set a budget?', text: 'A limit for the month, and one for each category if you like. Myserly shows what is left as you spend.', next: widget.next, busy: busy, error: error, skip: !widget.done && amounts.isEmpty,
      save: amounts.isEmpty && !bad ? null : () {
        setState(() => _checked = true);
        if (!bad) unawaited(_save(amounts));
      },
      children: [
        if (!entity.isBusiness) ...[
          TextBox('What comes in each month?', _income, type: number, max: 20, hint: '${symbolOf(currency)}0', onChanged: (_) => setState(() {}), help: 'Only to suggest amounts. It isn’t saved.'),
          OutlinedButton.icon(onPressed: income <= 0 || busy ? null : () => _suggest(income), icon: const Icon(Icons.auto_awesome_rounded, size: 18), label: const Text('Suggest a budget')),
        ],
        TextBox('Limit for the whole month', _limit, type: number, max: 20, hint: '${symbolOf(currency)}0', onChanged: (_) => setState(() {}), error: wrong(_limit)),
        if (!_open)
          Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => setState(() => _open = true), icon: const Icon(Icons.add_rounded, size: 18), label: const Text('Set amounts by category')))
        else ...[
          Padding(padding: const EdgeInsets.fromLTRB(4, 8, 4, 0), child: Semantics(header: true, child: Text('By category', style: Theme.of(context).textTheme.titleSmall))),
          Text('Change any amount. Leave a category empty if it needs no limit.', style: TextStyle(color: scheme.onSurfaceVariant)),
          for (final a in all)
            Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
              Padding(padding: const EdgeInsets.only(top: 6), child: CategoryIcon(a.icon, a.color)),
              Expanded(child: TextBox(a.name, _of(a.id.value), type: number, max: 20, hint: '${symbolOf(currency)}0', onChanged: (_) => setState(() {}), error: wrong(_of(a.id.value)))),
            ]),
          if (sum > 0) Line('Categories together', money(sum, currency), strong: true),
          if (over) Text('That is more than your limit for the whole month.', style: TextStyle(color: scheme.error)),
        ],
      ],
    );
  }
}

class _People extends ConsumerWidget {
  const _People({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final me = ref.watch(meProvider).value?.id;
    final others = [
      for (final m in ref.watch(membersProvider).value ?? const <Member>[]) if (m.userId != me) (m.name, 'Has joined'), //
      for (final i in ref.watch(invitesProvider).value ?? const <Invite>[]) (i.email, 'Invited, not joined yet'),
    ];
    void invite(String choice) => unawaited(openSheet<void>(context, (_) => InviteForm(choice: choice)));
    return _Step(
      title: 'Does someone else add expenses too?', text: entity.isBusiness ? 'A partner, an employee or your accountant, for example. They get an email to join.' : 'Your husband, wife or anyone in the family, for example. They get an email to join.', //
      next: next, skip: !done && others.isEmpty,
      children: [
        if (others.isNotEmpty) Section(inset: 0, children: [for (final (name, state) in others) ListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: const CategoryIcon(null, null, fallback: Icons.person_outline_rounded), title: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(state))]),
        _Tile(Icons.visibility_outlined, 'Someone who sees everything', 'All entries and balances, and they add their own', onTap: () => invite('bookkeeper')),
        _Tile(Icons.person_outline_rounded, 'Someone who sees only their own', 'What they added, and what is left of the budget', order: 1, onTap: () => invite('own')),
        if (entity.isBusiness) _Tile(Icons.calculate_outlined, 'Your accountant', 'Sees and downloads everything, but can’t change it', order: 2, onTap: () => invite('viewer')),
        if (!entity.isBusiness)
          Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
            Icon(Icons.lock_outline_rounded, size: 20, color: Theme.of(context).colorScheme.onSurfaceVariant),
            Expanded(child: Text('A surprise gift? Mark an expense as private, and the others only see the amount.', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant))),
          ]),
      ],
    );
  }
}

class _Regular extends ConsumerWidget {
  const _Regular({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final business = ref.watch(entityProvider).isBusiness;
    final accounts = ref.watch(accountsProvider).value ?? const <Account>[];
    final rules = ref.watch(recurringProvider).value ?? const <RecurringRule>[];
    // Only names the books started with are found. Another name leaves the category to be chosen.
    void add(EntryKind kind, String? category, {String? payee}) {
      final type = kind == EntryKind.income ? AccountType.income : AccountType.expense;
      unawaited(openPage<void>(context, AddScreen(repeating: true, kind: kind, payee: payee, category: accounts.where((a) => a.isCategory(type) && !a.archived && a.name == category).firstOrNull?.id.value)));
    }

    return _Step(
      title: 'What repeats every month?', text: 'Enter it once, and Myserly records it on its date from then on.', next: next, skip: !done && rules.isEmpty,
      children: [
        if (rules.isNotEmpty) Section(inset: 0, children: [for (final r in rules) RuleRow(r, onTap: () => openPage<void>(context, AddScreen(rule: r)))]),
        if (business) ...[
          _Tile(Icons.storefront_outlined, 'Rent', 'For your shop or office', onTap: () => add(EntryKind.expense, 'Rent', payee: 'Rent')),
          _Tile(Icons.groups_outlined, 'Salaries', 'What you pay your staff', order: 1, onTap: () => add(EntryKind.expense, 'Salaries & Wages', payee: 'Salaries')),
          _Tile(Icons.wifi_rounded, 'Phone and internet', 'The monthly bill', order: 2, onTap: () => add(EntryKind.expense, 'Phone & Internet')),
        ] else ...[
          _Tile(Icons.work_outline_rounded, 'Salary', 'What you are paid', onTap: () => add(EntryKind.income, 'Salary', payee: 'Salary')),
          _Tile(Icons.home_outlined, 'Rent', 'Or a home loan', order: 1, onTap: () => add(EntryKind.expense, 'Rent', payee: 'Rent')),
          _Tile(Icons.school_outlined, 'School fees', 'School, tuition or a course', order: 2, onTap: () => add(EntryKind.expense, 'Education', payee: 'School fees')),
          _Tile(Icons.wifi_rounded, 'Phone and internet', 'The monthly bill', order: 3, onTap: () => add(EntryKind.expense, 'Utilities', payee: 'Internet')),
        ],
        _Tile(Icons.event_repeat_rounded, 'Something else', 'A subscription, a committee, savings, …', order: 4, onTap: () => add(EntryKind.expense, null)),
      ],
    );
  }
}

class _FirstEntry extends ConsumerWidget {
  const _FirstEntry({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final business = ref.watch(entityProvider).isBusiness;
    void add(EntryKind kind) => unawaited(Navigator.push(context, MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => AddScreen(kind: kind))));
    return _Step(
      title: done ? 'Your first entry is in' : 'Record your first expense', text: done ? 'That is all there is to it. The + button on the overview does the same.' : 'What did you last spend money on? Choose where it was paid from, and watch the balance change.', //
      next: next, skip: !done,
      children: [
        _Tile(Icons.north_east_rounded, done ? 'Add another expense' : 'Add an expense', 'The amount, what it was for, and where it was paid from', onTap: () => add(EntryKind.expense)),
        _Tile(Icons.south_west_rounded, 'Add income', 'Money that came in', order: 1, onTap: () => add(EntryKind.income)),
        if (business) _Tile(Icons.description_outlined, 'Write an invoice', 'Ask a customer to pay you', order: 2, onTap: () => openPage<void>(context, const DocumentEdit(type: DocumentType.invoice))),
        Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
          Icon(Icons.receipt_long_outlined, size: 20, color: Theme.of(context).colorScheme.onSurfaceVariant),
          Expanded(child: Text('Have a picture of a receipt? Share it to Myserly from any app, and it fills in the amount for you.', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant))),
        ]),
      ],
    );
  }
}

class _Done extends ConsumerWidget {
  const _Done({required this.close});
  final VoidCallback close;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme;
    final left = ref.watch(setupProvider).value?.steps.where((s) => !s.done).length ?? 0;
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 0, 24, 32 + MediaQuery.paddingOf(context).bottom),
      child: Narrow(
        child: LayoutBuilder(builder: (context, box) => SingleChildScrollView(
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: box.maxHeight),
            child: Column(mainAxisAlignment: MainAxisAlignment.end, crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
              const Align(alignment: Alignment.centerLeft, child: Mark(size: 60)),
              const SizedBox(height: 8),
              Enter(order: 4, child: Semantics(header: true, child: Text('You’re ready', style: text.displayMedium?.copyWith(color: Colors.white)))),
              Enter(order: 6, child: Text(left == 0 ? 'Everything is set up. From now on, just add what you spend.' : 'What you skipped waits on your overview, whenever you want it.', style: text.bodyLarge?.copyWith(color: Colors.white.withValues(alpha: 0.86)))),
              const SizedBox(height: 8),
              Enter(
                order: 8,
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: const Color(0xff0b3b2c)), onPressed: close, child: const Text('Open my books')),
                ),
              ),
            ]),
          ),
        )),
      ),
    );
  }
}

/// What was skipped in the setup, until it is done or hidden.
class SetupList extends ConsumerStatefulWidget {
  const SetupList({super.key});

  @override
  ConsumerState<SetupList> createState() => _SetupListState();
}

class _SetupListState extends ConsumerState<SetupList> with Working {
  @override
  Widget build(BuildContext context) {
    final setup = ref.watch(setupProvider).value;
    final left = [for (final s in setup?.steps ?? const <SetupStepsItem>[]) if (!s.done && _steps.containsKey(s.id)) s.id];
    if (setup == null || setup.closed || left.isEmpty) return const SizedBox.shrink();
    void open(SetupStepId id) => unawaited(openPage<void>(context, Builder(builder: (context) => SetupScreen(start: id, close: () => Navigator.pop(context)))));
    return Section(
      title: 'Finish your setup',
      action: TextButton(
        onPressed: busy ? null : () async {
          final messenger = ScaffoldMessenger.of(context);
          if (await work(() => ref.read(apiProvider).entities.closeSetup(entityId: ref.read(entityProvider).id))) say(messenger, 'Hidden. You find all of it under More.');
        },
        child: const Text('Hide'),
      ),
      children: [
        for (final id in left.take(3))
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: CategoryIcon(null, null, fallback: _steps[id]!.$1), title: Text(_steps[id]!.$2), trailing: const Icon(Icons.chevron_right_rounded),
            onTap: () => open(id),
          ),
        if (left.length > 3) ListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: const CategoryIcon(null, null, fallback: Icons.more_horiz_rounded), title: Text('And ${left.length - 3} more'), trailing: const Icon(Icons.chevron_right_rounded), onTap: () => open(left[3])),
        if (error != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Failure(error)),
      ],
    );
  }
}
