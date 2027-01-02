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
import '../receipts.dart' show canReadPhotos;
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

/// Sets up the books (ADR-052). New books only ask where the money is kept. The overview keeps the rest, to open one at a time.
class SetupScreen extends ConsumerWidget {
  const SetupScreen({super.key, required this.close, this.start});

  /// Leaves for the books.
  final VoidCallback close;

  /// The one thing to set up. Without it, the books are new.
  final SetupStepId? start;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final setup = ref.watch(setupProvider);
    if (setup case AsyncValue(hasValue: true, :final value?)) {
      final steps = [for (final s in value.steps) if (_steps.containsKey(s.id)) s];
      if (steps.isNotEmpty) return _Wizard({for (final s in steps) s.id: s.done}, start: start, close: close);
    }
    return Scaffold(
      appBar: AppBar(automaticallyImplyLeading: false, actions: [IconButton(onPressed: close, icon: const Icon(Icons.close_rounded), tooltip: 'Do this later')]),
      body: setup.hasError ? LoadError(setup.error!, retry: () => ref.invalidate(setupProvider)) : const Loading(),
    );
  }
}

class _Wizard extends StatefulWidget {
  const _Wizard(this.done, {required this.start, required this.close});

  /// Every step of these books, and whether it is done.
  final Map<SetupStepId, bool> done;
  final SetupStepId? start;
  final VoidCallback close;

  @override
  State<_Wizard> createState() => _WizardState();
}

class _WizardState extends State<_Wizard> {
  /// The steps to go through. They don't change when one is done, so the person always knows where they are.
  late List<SetupStepId> _steps = [widget.start ?? SetupStepId.accounts];
  int _at = 0;
  bool _forward = true, _all = false;

  /// Adding a place also asks what is in it.
  List<SetupStepId> get _left => [for (final MapEntry(key: id, value: done) in widget.done.entries) if (!done && id != SetupStepId.accounts && id != SetupStepId.balances) id];

  void _more() {
    _steps = [..._steps, ..._left];
    _all = true;
    _go(_at);
  }

  void _go(int to) {
    FocusScope.of(context).unfocus();
    setState(() {
      _forward = to >= _at;
      _at = to;
    });
  }

  @override
  Widget build(BuildContext context) {
    final steps = _steps;
    final end = _at >= steps.length;
    final time = still(context) ? Duration.zero : const Duration(milliseconds: 420);
    void next() => widget.start == null ? _go(_at + 1) : widget.close();
    final done = end ? false : widget.done[steps[_at]] ?? false;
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
                        child: steps.length == 1 ? const SizedBox() : Semantics(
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
                      child: SlideTransition(position: animation.drive(Tween(begin: Offset((child.key == ValueKey((_at, end))) == _forward ? 0.16 : -0.16, 0), end: Offset.zero)), child: child),
                    ),
                    child: KeyedSubtree(
                      key: ValueKey((_at, end)),
                      child: end ? _Done(close: widget.close, more: _all || _left.isEmpty ? null : _more) : switch (steps[_at]) {
                        SetupStepId.accounts || SetupStepId.balances => _Places(next: next, done: done),
                        SetupStepId.invoiceDetails => _BusinessDetails(next: next, done: done),
                        SetupStepId.budget => _Budget(next: next, done: done),
                        SetupStepId.people => _People(next: next, done: done),
                        SetupStepId.recurring => _Regular(next: next, done: done),
                        _ => _FirstEntry(next: next, done: done),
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
  const _Step({required this.title, required this.text, required this.children, required this.next, this.save, this.busy = false, this.skip = true, this.error, this.go = 'Continue'});
  final String title, text;

  /// What the button says that only goes on.
  final String go;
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
        SliverFillRemaining(hasScrollBody: false, child: DecoratedBox(decoration: BoxDecoration(color: scheme.surface, boxShadow: [BoxShadow(color: scheme.surface, spreadRadius: 1)]))),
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
                if (save != null) BusyButton(busy: busy, onPressed: save, child: const Text('Save and continue')) else if (!skip) FilledButton(onPressed: next, child: Text(go)),
                if (skip) OutlinedButton(onPressed: busy ? null : next, child: const Text('Skip for now')),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

/// Says what the things below it are.
class _Head extends StatelessWidget {
  const _Head(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(4, 6, 4, 0), child: Semantics(header: true, child: Text(text, style: Theme.of(context).textTheme.titleMedium)));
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

class _Places extends ConsumerStatefulWidget {
  const _Places({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  ConsumerState<_Places> createState() => _PlacesState();
}

class _PlacesState extends ConsumerState<_Places> {
  bool _choosing = false;
  final _choices = GlobalKey();

  void _choose() {
    setState(() => _choosing = true);
    // On a small phone they open below what fits on the screen.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_choices.currentContext case final context?) unawaited(Scrollable.ensureVisible(context, duration: still(context) ? Duration.zero : const Duration(milliseconds: 420), curve: settle));
    });
  }

  @override
  Widget build(BuildContext context) {
    final places = _money(ref);
    final scheme = Theme.of(context).colorScheme;
    final base = ref.watch(entityProvider).currency;
    // All books begin with Cash. Whoever has added a place sees what they have, and no longer something that looks like a question.
    final some = places.length > 1;
    Future<void> add(String kind) async {
      await openSheet<void>(context, (_) => _PlaceForm(kind));
      if (mounted) setState(() => _choosing = false);
    }

    void change(Account a) => unawaited(openSheet<void>(context, (_) => a.currency.value == base ? _PlaceForm(a.subtype, account: a) : BalanceForm(a)));
    return _Step(
      title: some ? 'The places you keep money' : 'Where do you keep your money?',
      text: some ? 'Is that all of them? You can add another at any time, under More and Accounts.' : 'Add your bank, your wallet or a card. With each expense you then choose where the money came from.', //
      next: widget.next, skip: !widget.done && !some, go: 'That’s all',
      children: [
        _Head(some ? 'Added (${places.length})' : 'You already have'),
        Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (_) => Section(inset: 0, children: [
          for (final a in places)
            ListTile(
              key: ValueKey(a.id.value), contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: CategoryIcon(a.icon, a.color, fallback: walletIcon(a)), title: Text(a.name), subtitle: kindOf(a) == a.name ? null : Text(kindOf(a)),
              trailing: AtEnd(child: a.balanceConfirmedAt == null
                ? Text('Add amount', style: Theme.of(context).textTheme.titleSmall?.copyWith(color: scheme.primary))
                : Text(money(a.balanceMinor.value, a.currency.value), style: Theme.of(context).textTheme.titleMedium)),
              onTap: () => change(a),
            ),
        ])),
        if (some && !_choosing)
          OutlinedButton.icon(onPressed: _choose, icon: const Icon(Icons.add_rounded, size: 18), label: const Text('Add another place'))
        else ...[
          _Head(some ? 'What do you want to add?' : 'Add a place', key: _choices),
          _Tile(Icons.account_balance_outlined, some ? 'Another bank account' : 'Bank account', 'Choose your bank or type its name', onTap: () => add('bank')),
          _Tile(Icons.account_balance_wallet_outlined, 'Mobile wallet', ref.watch(entityProvider).country == 'PK' ? 'Easypaisa, JazzCash, NayaPay, …' : 'PayPal, Wise, …', order: 1, onTap: () => add('wallet')),
          _Tile(Icons.credit_card_rounded, 'Credit card', 'Counts as money you owe', order: 2, onTap: () => add('credit_card')),
          _Tile(Icons.payments_outlined, 'More cash', 'Savings at home or a shop till, for example', order: 3, onTap: () => add('cash')),
        ],
      ],
    );
  }
}

/// Names to tap instead of typing them, in the countries we know best.
const _banks = {
  'PK': ['Meezan Bank', 'HBL', 'UBL', 'MCB Bank', 'Bank Alfalah', 'Allied Bank', 'Bank Al Habib', 'Faysal Bank', 'Askari Bank', 'Standard Chartered'], 'AU': ['CommBank', 'Westpac', 'ANZ', 'NAB', 'ING', 'Macquarie', 'Bendigo Bank'], //
};
const _wallets = {'PK': ['Easypaisa', 'JazzCash', 'NayaPay', 'SadaPay'], 'AU': ['PayPal', 'Wise']};

/// Adds a place and what is in it, or changes one.
class _PlaceForm extends ConsumerStatefulWidget {
  const _PlaceForm(this.kind, {this.account});
  final String kind;
  final Account? account;

  @override
  ConsumerState<_PlaceForm> createState() => _PlaceFormState();
}

class _PlaceFormState extends ConsumerState<_PlaceForm> with Working {
  final _key = newKey();

  /// By what is sent, so that only trying the same again counts as the same.
  final _balanceKeys = <String, String>{};
  late final _name = TextEditingController(text: widget.account?.name);
  late final _start = switch (widget.account) {
    final a? when a.balanceConfirmedAt != null => toText(a.balanceMinor.value, a.currency.value),
    _ => '',
  };
  late final _amount = TextEditingController(text: _start);
  late Id? _id = widget.account?.id;
  bool _checked = false;

  @override
  void dispose() {
    _name.dispose();
    _amount.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _checked = true);
    final entity = ref.read(entityProvider);
    final name = _name.text.trim(), amount = _amount.text.trim();
    final minor = parseMinor(amount, entity.currency, negative: true);
    if (name.isEmpty || (amount.isNotEmpty && minor == null)) return;
    final accounts = ref.read(apiProvider).accounts;
    final ok = await work(() async {
      if (_id == null) {
        _id = (await accounts.createAccount(entityId: entity.id, idempotencyKey: _key, body: AccountCreate(
          type: widget.kind == 'credit_card' ? AccountType.liability : AccountType.asset, subtype: AccountCreateSubtype.fromJson(widget.kind), name: name, currency: Currency(entity.currency),
        ))).id;
      } else if (widget.account != null && name != widget.account!.name) {
        await accounts.updateAccount(entityId: entity.id, accountId: _id!, body: AccountUpdate(name: name));
      }
      if (minor != null && amount != _start) {
        await accounts.setAccountBalance(entityId: entity.id, accountId: _id!, idempotencyKey: _balanceKeys[amount] ??= newKey(), body: SetAccountBalanceRequest(date: today(), balanceMinor: SignedMinor(minor)));
      }
    });
    if (!ok || !mounted) return;
    unawaited(HapticFeedback.mediumImpact());
    // The list behind this shows it. A message would cover the buttons.
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final old = widget.account;
    final taken = {for (final a in _money(ref)) a.name};
    final known = old != null ? const <String>[] : [for (final n in (widget.kind == 'wallet' ? _wallets : widget.kind == 'cash' ? const <String, List<String>>{} : _banks)[entity.country] ?? const <String>[]) widget.kind == 'credit_card' ? '$n card' : n].where((n) => !taken.contains(n)).toList();
    final (title, hint) = switch (widget.kind) {
      'bank' => ('Which bank?', 'The name of your bank'), 'wallet' => ('Which wallet?', 'The name of the wallet'), 'credit_card' => ('Which credit card?', 'The bank or the card’s name'), _ => ('Where is this cash?', 'Savings at home'),
    };
    final scheme = Theme.of(context).colorScheme;
    // Once it is stored, a second attempt only sends the amount.
    final named = old == null && _id != null;
    return Sheet(title: old?.name ?? title, children: [
      if (known.isNotEmpty)
        Wrap(spacing: 8, children: [
          for (final n in known) ChoiceChip(label: Text(n, style: _name.text == n ? TextStyle(color: scheme.onPrimary) : null), showCheckmark: false, color: _name.text == n ? WidgetStatePropertyAll(scheme.primary) : null, selected: _name.text == n, onSelected: busy || named ? null : (_) => setState(() => _name.text = n)),
        ]),
      TextBox(known.isEmpty ? 'Name' : 'Or type a name', _name, max: 100, hint: hint, enabled: !named, focus: known.isEmpty && old == null, onChanged: (_) => setState(() {}), error: _checked && _name.text.trim().isEmpty ? 'Choose or type a name' : null),
      TextBox(
        widget.kind == 'credit_card' ? 'What do you owe on it now?' : 'How much is in it now?', _amount, type: const TextInputType.numberWithOptions(decimal: true, signed: true), max: 20, hint: '${symbolOf(entity.currency)}0', focus: old != null, onChanged: (_) => setState(() {}),
        error: _checked && _amount.text.trim().isNotEmpty && parseMinor(_amount.text, entity.currency, negative: true) == null ? 'Enter an amount' : null, help: 'You can leave this empty and add it later. It isn’t counted as income.',
      ),
      if (old == null) Text('Myserly isn’t connected to your bank and never asks for its password.', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      Failure(error),
      BusyButton(busy: busy, onPressed: _save, child: Text(old == null ? 'Add' : 'Save')),
    ]);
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
  final _limit = TextEditingController();
  final _amounts = <String, TextEditingController>{};

  /// What the person typed or emptied themselves. Myserly leaves that alone.
  final _decided = <String>{};
  BudgetSuggestionBasedOn? _basis;
  bool _open = false, _checked = false;

  @override
  void dispose() {
    for (final c in [_limit, ..._amounts.values]) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _of(String category) => _amounts[category] ??= TextEditingController();

  /// The server knows how people share out a budget, and what this person spent before.
  Future<void> _share(int rest) async {
    FocusScope.of(context).unfocus();
    final entity = ref.read(entityProvider);
    BudgetSuggestion? found;
    final ok = await work(() async => found = await ref.read(apiProvider).budgets.suggestBudget(entityId: entity.id, amountMinor: PositiveMinor(rest), without: _decided.isEmpty ? null : _decided.join(',')));
    if (!ok || !mounted) return;
    unawaited(HapticFeedback.mediumImpact());
    setState(() {
      for (final MapEntry(key: id, value: c) in _amounts.entries) {
        if (!_decided.contains(id)) c.clear();
      }
      for (final c in found!.categories) {
        _of(c.accountId.value).text = toText(c.amountMinor.value, entity.currency);
      }
      _basis = found!.basedOn;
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
    final bad = [_limit, ..._amounts.values].any((c) => c.text.trim().isNotEmpty && parseMinor(c.text, currency) == null);
    final amounts = <String?, int>{
      if (parseMinor(_limit.text, currency) case final limit? when limit > 0) null: limit,
      for (final a in all) if (filled(a.id.value)) if (parseMinor(_of(a.id.value).text, currency) case final minor? when minor > 0) a.id.value: minor,
    };
    final sum = amounts.entries.fold(0, (sum, e) => e.key == null ? sum : sum + e.value);
    final limit = amounts[null];
    final over = limit != null && sum > limit;
    final rest = (limit ?? 0) - amounts.entries.fold<int>(0, (sum, e) => _decided.contains(e.key) ? sum + e.value : sum);
    final scheme = Theme.of(context).colorScheme;
    String? wrong(TextEditingController c) => _checked && c.text.trim().isNotEmpty && parseMinor(c.text, currency) == null ? 'Enter an amount' : null;
    return _Step(
      title: 'Do you want to set a budget?', text: 'One limit for the whole month is enough to start with. Myserly shows what is left as you spend.', next: widget.next, busy: busy, error: error, skip: !widget.done && amounts.isEmpty,
      save: amounts.isEmpty && !bad ? null : () {
        setState(() => _checked = true);
        if (!bad) unawaited(_save(amounts));
      },
      children: [
        TextBox('The most you want to spend in a month', _limit, type: number, max: 20, hint: '${symbolOf(currency)}0', onChanged: (_) => setState(() {}), error: wrong(_limit)),
        if (!_open)
          Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => setState(() => _open = true), icon: const Icon(Icons.add_rounded, size: 18), label: const Text('Also set limits by category')))
        else ...[
          const _Head('By category'),
          Text(
            entity.isBusiness ? 'Fill in only what you want to limit.'
              : limit == null ? 'Type your limit for the month first. Then fill in what you know, such as your rent.'
              : 'Fill in what you know, such as your rent. Myserly can share out what is left among the others.',
            style: TextStyle(color: scheme.onSurfaceVariant),
          ),
          if (!entity.isBusiness)
            OutlinedButton.icon(onPressed: rest <= 0 || busy ? null : () => _share(rest), icon: const Icon(Icons.auto_awesome_rounded, size: 18), label: Text(rest > 0 ? 'Share out ${money(rest, currency)}' : 'Share out the rest')),
          if (_basis case final basis?)
            Text(basis == BudgetSuggestionBasedOn.spending ? 'This goes by what you spent in the last three months. Change anything you like.' : 'This is only a rough guess, because Myserly doesn’t know your spending yet. Change or empty anything.', style: TextStyle(color: scheme.onSurfaceVariant)),
          for (final a in all)
            Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
              Padding(padding: const EdgeInsets.only(top: 6), child: CategoryIcon(a.icon, a.color)),
              Expanded(child: TextBox(a.name, _of(a.id.value), type: number, max: 20, hint: '${symbolOf(currency)}0', onChanged: (_) => setState(() => _decided.add(a.id.value)), error: wrong(_of(a.id.value)))),
            ]),
          if (sum > 0) Line('Categories together', money(sum, currency), strong: true),
          if (over) Text('That is ${money(sum - limit, currency)} more than your limit for the month.', style: TextStyle(color: scheme.error))
          else if (sum > 0 && limit != null && limit > sum) Text('${money(limit - sum, currency)} isn’t set aside for anything.', style: TextStyle(color: scheme.onSurfaceVariant)),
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
      title: 'Does someone else add expenses too?', text: entity.isBusiness ? 'A partner, an employee or your accountant, for example. Each gets a link to join.' : 'Your husband, wife or anyone in the family, for example. Each gets a link to join.', //
      next: next, skip: !done && others.isEmpty, go: 'That’s all',
      children: [
        if (others.isNotEmpty) const _Head('Added'),
        if (others.isNotEmpty) Section(inset: 0, children: [for (final (name, state) in others) ListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: const CategoryIcon(null, null, fallback: Icons.person_outline_rounded), title: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(state))]),
        if (others.isNotEmpty) const _Head('Anyone else?'),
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
    final income = [for (final r in _usual) if (r.income && !business) r], spending = [for (final r in _usual) if (!r.income && r.business == business) r];
    // Only names the books started with are found. Another name leaves the category to be chosen.
    String? find(_Usual u) => accounts.where((a) => a.isCategory(u.income ? AccountType.income : AccountType.expense) && !a.archived && a.name == u.category).firstOrNull?.id.value;
    void add([_Usual? u]) => unawaited(openPage<void>(context, AddScreen(repeating: true, kind: u?.income ?? false ? EntryKind.income : EntryKind.expense, payee: u?.payee, category: u == null ? null : find(u))));
    // What is added already isn't asked for again.
    final have = {for (final r in rules) for (final s in r.transaction?.splits ?? const []) s.categoryId.value};
    List<Widget> tiles(List<_Usual> all) => [for (final (i, u) in all.where((u) => !have.contains(find(u))).indexed) _Tile(u.icon, u.title, u.about, order: i, onTap: () => add(u))];
    final earns = tiles(income);
    return _Step(
      title: 'What repeats every month?', text: business ? 'Enter a bill once, and Myserly records it on its date from then on.' : 'Enter your salary or a bill once, and Myserly records it on its date from then on.', next: next, skip: !done && rules.isEmpty, go: 'That’s all',
      children: [
        if (rules.isNotEmpty) ...[_Head('Added (${rules.length})'), Section(inset: 0, children: [for (final r in rules) RuleRow(r, onTap: () => openPage<void>(context, AddScreen(rule: r)))])],
        if (earns.isNotEmpty) ...[const _Head('Money that comes in'), ...earns],
        _Head(rules.isEmpty ? 'Money that goes out' : 'Another payment that repeats?'),
        ...tiles(spending),
        _Tile(Icons.event_repeat_rounded, 'Something else', 'A subscription, a committee, savings, …', order: 4, onTap: add),
      ],
    );
  }
}

/// Something most people pay or get every month.
typedef _Usual = ({IconData icon, String title, String about, String category, String? payee, bool income, bool business});
const List<_Usual> _usual = [
  (icon: Icons.work_outline_rounded, title: 'Salary', about: 'What you are paid', category: 'Salary', payee: 'Salary', income: true, business: false),
  (icon: Icons.home_outlined, title: 'Rent', about: 'Or a home loan', category: 'Rent', payee: 'Rent', income: false, business: false),
  (icon: Icons.school_outlined, title: 'School fees', about: 'School, tuition or a course', category: 'Education', payee: 'School fees', income: false, business: false),
  (icon: Icons.wifi_rounded, title: 'Phone and internet', about: 'The monthly bill', category: 'Utilities', payee: 'Internet', income: false, business: false),
  (icon: Icons.storefront_outlined, title: 'Rent', about: 'For your shop or office', category: 'Rent', payee: 'Rent', income: false, business: true),
  (icon: Icons.groups_outlined, title: 'Salaries', about: 'What you pay your staff', category: 'Salaries & Wages', payee: 'Salaries', income: false, business: true),
  (icon: Icons.wifi_rounded, title: 'Phone and internet', about: 'The monthly bill', category: 'Phone & Internet', payee: null, income: false, business: true),
];

class _FirstEntry extends ConsumerWidget {
  const _FirstEntry({required this.next, required this.done});
  final VoidCallback next;
  final bool done;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final business = ref.watch(entityProvider).isBusiness;
    void add() => unawaited(Navigator.push(context, MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => const AddScreen(kind: EntryKind.expense))));
    return _Step(
      title: done ? 'Your first entry is in' : 'Record your first expense', text: done ? 'That is all there is to it. The + button on the overview does the same.' : 'What did you last spend money on? Choose where it was paid from, and watch the balance change.', //
      next: next, skip: !done,
      children: [
        _Tile(Icons.north_east_rounded, done ? 'Add another expense' : 'Add an expense', 'The amount, what it was for, and where it was paid from', onTap: add),
        if (business) _Tile(Icons.description_outlined, 'Write an invoice', 'Ask a customer to pay you', order: 1, onTap: () => openPage<void>(context, const DocumentEdit(type: DocumentType.invoice))),
        if (canReadPhotos) Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
          Icon(Icons.receipt_long_outlined, size: 20, color: Theme.of(context).colorScheme.onSurfaceVariant),
          Expanded(child: Text('Have a picture of a receipt? Share it to Myserly from any app, and it fills in the amount for you.', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant))),
        ]),
      ],
    );
  }
}

class _Done extends ConsumerWidget {
  const _Done({required this.close, this.more});
  final VoidCallback close;

  /// Goes on with the rest of the setup.
  final VoidCallback? more;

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
              Enter(order: 6, child: Text(left == 0 ? 'Everything is set up. From now on, just add what you spend.' : more == null ? 'What you skipped waits on your overview, whenever you want it.' : 'Look around and try things out. Everything you enter can be changed. A budget, regular payments and other people wait on your overview, whenever you want them.', style: text.bodyLarge?.copyWith(color: Colors.white.withValues(alpha: 0.86)))),
              const SizedBox(height: 8),
              Enter(
                order: 8,
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: const Color(0xff0b3b2c)), onPressed: close, child: const Text('Open my books')),
                ),
              ),
              if (more != null) Enter(order: 9, child: TextButton(style: TextButton.styleFrom(foregroundColor: Colors.white), onPressed: more, child: const Text('Set up the rest now'))),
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
    // Both are on the same page.
    if (left.contains(SetupStepId.accounts)) left.remove(SetupStepId.balances);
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
