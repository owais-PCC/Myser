import 'dart:async';
import 'dart:math';

import 'package:file_selector/file_selector.dart' show XFile;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Split;

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../receipts.dart';
import '../recurring.dart';
import '../scan.dart';
import '../widgets.dart';
import 'accounts.dart';

/// Asks about a receipt that was shared from another app. Returns whether it was recorded.
Future<bool> checkReceipt(BuildContext context, XFile receipt) async =>
    await Navigator.push(context, MaterialPageRoute<bool>(fullscreenDialog: true, builder: (_) => AddScreen(receipt: receipt))) ?? false;

enum EntryKind { expense, income, transfer }

/// One category and its part of the amount. Most entries have a single one.
class _Part {
  _Part({this.category, this.typed = '', this.description});
  String? category;
  String typed;
  final String? description;
}

/// Records an expense, income or transfer: amount, category, done. The rest is filled in and can be changed.
/// The same screen changes one, and everything that repeats.
class AddScreen extends ConsumerStatefulWidget {
  const AddScreen({super.key, this.transaction, this.rule, this.due, this.kind = EntryKind.expense, this.repeating = false, this.receipt, this.line, this.category, this.payee});

  /// What to change.
  final Transaction? transaction;

  /// A recurring entry to change, or with [due], the waiting date of it to record.
  final RecurringRule? rule;
  final String? due;
  final bool repeating;

  /// What to start with when adding something.
  final EntryKind kind;

  /// A receipt shared from another app, to read and attach. It waits on the phone until this is saved.
  final XFile? receipt;

  /// The line of a bank statement this records. Its account and amount are given.
  final BankLine? line;
  final String? category, payee;

  @override
  ConsumerState<AddScreen> createState() => _AddScreenState();
}

class _AddScreenState extends ConsumerState<AddScreen> with Working {
  final _key = newKey();
  final _payee = TextEditingController();
  final _notes = TextEditingController();
  final _worth = TextEditingController();
  final _received = TextEditingController();
  late var _kind = widget.kind;
  var _parts = [_Part()];
  int _at = 0;
  String _sent = '';
  String? _account, _to;
  /// The account that stands first in the row, so that tapping another doesn't move them around.
  String? _first;
  String _date = today();
  bool _dated = false;
  Repeat? _repeat;
  List<Receipt> _receipts = [];
  ({XFile file, Uint8List bytes, String key})? _reading;
  Object? _unread;
  bool _filled = false, _again = false;

  /// The others who use these books only see the amount (ADR-049).
  late bool _private = widget.transaction?.private ?? false;
  bool _checked = false, _saved = false;
  int _refused = 0;
  final _scroll = ScrollController();
  Timer? _recall;

  Transaction? get _old => widget.transaction;
  BankLine? get _line => widget.line;
  bool get _into => _line != null && _line!.amountMinor.value > 0;
  bool get _unasked => widget.receipt != null && _account == null && !_transfer;
  bool get _editingRule => widget.rule != null && widget.due == null;
  bool get _transfer => _kind == EntryKind.transfer;
  bool get _hides => _private && _kind == EntryKind.expense && _repeat == null;
  String get _typed => _transfer ? _sent : _parts[_at].typed;
  set _typed(String value) => _transfer ? _sent = value : _parts[_at].typed = value;
  String get _accountKey => 'account ${ref.read(entityProvider).id.value}';

  @override
  void initState() {
    super.initState();
    final accounts = ref.read(accountByIdProvider);
    final start = switch (widget) {
      AddScreen(:final transaction?) => Planned.of(transaction),
      AddScreen(:final rule?) => Planned.from(rule, widget.due ?? rule.startDate),
      _ => null,
    };
    if (start != null) {
      final base = ref.read(entityProvider).currency;
      final currency = accounts[start.account]?.currency.value ?? base;
      _kind = start.kind;
      _account = start.account;
      _to = start.to;
      _date = start.date;
      _dated = true;
      _sent = toText(start.total, currency);
      if (start.splits.isNotEmpty) _parts = [for (final s in start.splits) _Part(category: _private ? null : s.categoryId.value, typed: toText(s.amountMinor.value, currency), description: s.description)];
      _payee.text = start.payee ?? '';
      _notes.text = start.notes ?? '';
      if (start.worth != null) _worth.text = toText(start.worth!, base);
      if (start.received != null) _received.text = toText(start.received!, accounts[start.to]?.currency.value ?? base);
      _receipts = [...?_old?.receipts];
    } else if (_line case final line?) {
      final amount = toText(line.amountMinor.value.abs(), line.currency.value);
      _date = line.date;
      _dated = true;
      if (_transfer) {
        _to = _into ? line.accountId.value : null;
        // Most transfers are between accounts in the same currency.
        final others = accounts.values.where((a) => a.isWallet && !a.archived && a.id.value != line.accountId.value);
        _account = _into ? (others.where((a) => a.currency.value == line.currency.value).firstOrNull ?? others.firstOrNull)?.id.value : line.accountId.value;
        _startLine();
      } else {
        _account = line.accountId.value;
        _parts = [_Part(category: widget.category, typed: amount)];
        _payee.text = line.payee;
      }
    } else {
      _parts = [_Part(category: widget.category)];
      _payee.text = widget.payee ?? '';
      // Most people pay from the same account every time.
      unawaited(ref.read(storageProvider).read(key: _accountKey).then((last) {
        if (mounted && _account == null) {
          setState(() {
            _first = last;
            // Nobody knows yet what a shared receipt was paid with.
            if (widget.receipt == null) _account = last;
          });
        }
      }, onError: (_) {}));
    }
    if (_editingRule) _repeat = Repeat.of(widget.rule!);
    if (widget.repeating) _repeat = const Repeat('monthly:1');
    if (widget.receipt case final receipt?) unawaited(Future.microtask(() => _attach(receipt)));
  }

  /// The bank says what left or arrived. The other side is only known in the same currency.
  void _startLine() {
    final line = _line!;
    final amount = toText(line.amountMinor.value.abs(), line.currency.value);
    final same = ref.read(accountByIdProvider)[_account]?.currency.value == line.currency.value;
    _sent = same ? amount : '';
    if (_into) _received.text = amount;
  }

  @override
  void dispose() {
    _recall?.cancel();
    _scroll.dispose();
    for (final c in [_payee, _notes, _worth, _received]) {
      c.dispose();
    }
    super.dispose();
  }

  void _refuse() {
    unawaited(HapticFeedback.heavyImpact());
    setState(() => _refused++);
    // What is wrong stands at the top.
    if (_scroll.hasClients) unawaited(_scroll.animateTo(0, duration: still(context) ? const Duration(milliseconds: 1) : const Duration(milliseconds: 260), curve: Curves.easeOutCubic));
  }

  /// What keeps this from being saved, about the amount or a category. The fields say their own.
  String? _problem(Account account, Account? to) {
    if (_unasked) return _kind == EntryKind.expense ? 'Choose what it was paid from' : 'Choose where it was paid into';
    if (_transfer) {
      if (toMinor(_sent, account.currency.value) == null) return 'Enter an amount';
      if (to == null) return 'Choose where it goes';
      if (to.id.value == account.id.value) return 'Choose two different accounts';
      final there = _needsReceived(account, to) ? parseMinor(_received.text, to.currency.value) : toMinor(_sent, account.currency.value);
      return _differs(_into ? there : toMinor(_sent, account.currency.value));
    }
    for (final part in _parts) {
      if (toMinor(part.typed, account.currency.value) == null) return 'Enter an amount';
      if (part.category == null && !_hides) return 'Choose a category';
    }
    return _differs(_parts.fold(0, (sum, p) => sum! + toMinor(p.typed, account.currency.value)!));
  }

  String? _differs(int? amount) {
    final line = _line;
    return line == null || amount == line.amountMinor.value.abs() ? null : 'It has to be ${money(line.amountMinor.value.abs(), line.currency.value)}, as your bank says';
  }

  bool _needsReceived(Account account, Account? to) => _transfer && to != null && to.currency.value != account.currency.value;

  /// The server keeps every entry in the currency of the books as well.
  bool _needsWorth(Account account, Account? to, String base) =>
      account.currency.value != base && (!_transfer || to != null && to.currency.value != base);

  Future<void> _save(Account account, Account? to) async {
    final entity = ref.read(entityProvider);
    final api = ref.read(apiProvider);
    final (currency, base) = (account.currency.value, entity.currency);
    final worth = _needsWorth(account, to, base) ? parseMinor(_worth.text, base) ?? 0 : null;
    final received = _needsReceived(account, to) ? parseMinor(_received.text, to!.currency.value) ?? 0 : null;
    setState(() {
      _checked = true;
      error = null;
      // Shows the part that isn't complete.
      final missing = _parts.indexWhere((p) => (p.category == null && !_hides) || toMinor(p.typed, currency) == null);
      if (!_transfer && missing >= 0) _at = missing;
    });
    if (_problem(account, to) != null || worth == 0 || received == 0) return _refuse();

    final old = _old;
    final rule = widget.rule;
    String? text(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    final (payee, notes) = (text(_payee), text(_notes));
    final ids = [for (final r in _receipts) r.id];
    final description = old?.description ?? rule?.transaction?.description ?? rule?.transfer?.description;
    final baseTotal = worth == null ? null : PositiveMinor(worth);
    final int total;
    final Future<void> Function() run;
    final RecurringTransaction? repeated;
    final RecurringTransfer? repeatedTransfer;
    if (_transfer) {
      total = toMinor(_sent, currency)!;
      final arrived = received == null ? null : PositiveMinor(received);
      final body = TransferInput(
        date: _date, fromAccountId: account.id, toAccountId: to!.id, amountMinor: PositiveMinor(total), receivedMinor: arrived, baseTotalMinor: baseTotal, //
        description: description, notes: notes, receiptIds: ids, bankLineId: _line?.id,
      );
      repeated = null;
      repeatedTransfer = RecurringTransfer(fromAccountId: account.id, toAccountId: to.id, amountMinor: PositiveMinor(total), receivedMinor: arrived, baseTotalMinor: baseTotal, description: description, notes: notes);
      final same = old != null && old.date == _date && old.accountId.value == account.id.value && old.toAccountId == to.id.value && old.totalMinor.value == total && //
          old.receivedMinor == (received ?? total) && (worth == null || old.baseTotalMinor.value == worth);
      run = rule != null ? () => api.recurring.confirmRecurringDate(entityId: entity.id, recurringId: rule.id, dueDate: widget.due!, idempotencyKey: _key, body: RecurringConfirm(transfer: body))
          : old == null ? () => api.transfers.createTransfer(entityId: entity.id, idempotencyKey: _key, body: body)
          : same ? () => _change(old, {'notes': notes, 'receipt_ids': [for (final id in ids) id.value]})
          : () => api.transfers.replaceTransfer(entityId: entity.id, transactionId: old.id, idempotencyKey: _key, body: body);
    } else {
      final kind = _kind == EntryKind.expense ? TransactionInputKind.expense : TransactionInputKind.income;
      // The server keeps private expenses in a category of their own, whatever is sent here.
      final any = _old?.private ?? false ? _old!.splits.first.categoryId.value : ref.read(accountsProvider).requireValue.firstWhere((a) => a.isCategory(AccountType.expense) && !a.archived).id.value;
      final splits = [for (final p in _parts) Split(categoryId: Id(_hides ? any : p.category!), amountMinor: PositiveMinor(toMinor(p.typed, currency)!), description: p.description)];
      total = splits.fold(0, (sum, s) => sum + s.amountMinor.value);
      final sameKind = old != null && old.kind.toJson() == kind.toJson();
      final body = TransactionInput(
        kind: kind, date: _date, accountId: account.id, splits: splits, baseTotalMinor: baseTotal, payee: payee, description: description, notes: notes, receiptIds: ids,
        // Kept from the original, because a correction sends the whole record again.
        receiptTaxMinor: old?.receiptTaxMinor, items: sameKind && old.items.isNotEmpty ? old.items : null, bankLineId: _line?.id, private: _hides ? true : null,
      );
      repeatedTransfer = null;
      repeated = RecurringTransaction(
        kind: _kind == EntryKind.expense ? RecurringTransactionKind.expense : RecurringTransactionKind.income, accountId: account.id, splits: splits, baseTotalMinor: baseTotal, payee: payee, description: description, notes: notes,
      );
      final same = sameKind && old.private == _hides && old.date == _date && old.accountId.value == account.id.value && (worth == null || old.baseTotalMinor.value == worth) && old.splits.length == splits.length && //
          old.splits.indexed.every((s) => s.$2.categoryId.value == splits[s.$1].categoryId.value && s.$2.amountMinor.value == splits[s.$1].amountMinor.value);
      run = rule != null ? () => api.recurring.confirmRecurringDate(entityId: entity.id, recurringId: rule.id, dueDate: widget.due!, idempotencyKey: _key, body: RecurringConfirm(transaction: body))
          : old == null ? () => api.transactions.createTransaction(entityId: entity.id, idempotencyKey: _key, body: body)
          : same ? () => _change(old, {'payee': payee, 'notes': notes, 'receipt_ids': [for (final id in ids) id.value]})
          : () => api.transactions.replaceTransaction(entityId: entity.id, transactionId: old.id, idempotencyKey: _key, body: body);
    }

    var message = old != null || _editingRule ? 'Changes saved' : '${switch (_kind) { EntryKind.expense => 'Expense', EntryKind.income => 'Income', EntryKind.transfer => 'Transfer' }} saved: ${money(total, currency)}';
    final ok = await work(() async {
      final repeat = _repeat;
      if (repeat == null) return run();
      final foreign = currency != base || (to != null && _transfer && to.currency.value != base);
      final input = repeat.input(transaction: repeated, transfer: repeatedTransfer, start: _date, ask: foreign, paused: rule?.paused ?? false);
      final saved = _editingRule
          ? await api.recurring.updateRecurring(entityId: entity.id, recurringId: rule!.id, body: input)
          : await api.recurring.createRecurring(entityId: entity.id, idempotencyKey: _key, body: input);
      if (!_editingRule && saved.nextDate != null) message = 'Saved. The next date is ${showDate(saved.nextDate!)}.';
    });
    if (!ok || !mounted) return;
    if (_line == null) unawaited(ref.read(storageProvider).write(key: _accountKey, value: account.id.value));
    if (widget.receipt case final receipt?) await forgetShared(ref, receipt);
    if (!mounted) return;
    if (!still(context)) {
      setState(() => _saved = true);
      await Future<void>.delayed(SavedTick.time);
      // Closed meanwhile, for example because the session ended.
      if (!mounted) return;
    }
    done(message, widget.receipt == null ? null : true);
  }

  Future<void> _change(Transaction old, Map<String, Object?> values) => ref.read(apiProvider).transactions.updateTransactionDetails(entityId: ref.read(entityProvider).id, transactionId: old.id, body: DetailsPatch(values));

  /// Sends the receipt, and reads it meanwhile to fill in what is still empty.
  Future<void> _attach(XFile file, {String? key, Uint8List? bytes}) async {
    final entity = ref.read(entityProvider);
    final again = key != null;
    final content = bytes ?? await file.readAsBytes();
    if (!mounted) return;
    setState(() {
      _reading = (file: file, bytes: content, key: key ?? newKey());
      _unread = null;
    });
    final read = again || _old != null || widget.rule != null ? Future<Scan?>.value() : scanReceipt(ref, file, content);
    try {
      final (receipt, found) = await (uploadReceipt(ref, file, content, _reading!.key), read).wait;
      if (!mounted) return;
      setState(() {
        _receipts = [..._receipts, receipt];
        _reading = null;
        _again = receipt.duplicateOfId != null;
        if (found != null) _fill(found);
      });
      if (found != null) await _suggest(text: found.text);
    } catch (e) {
      if (!mounted || ref.read(entityProvider).id.value != entity.id.value) return;
      final scan = await read.then<Scan?>((s) => s, onError: (_) => null);
      if (mounted) {
        setState(() {
          _unread = e is ParallelWaitError<Object?, (AsyncError?, AsyncError?)> ? e.errors.$1?.error ?? e.errors.$2?.error : e;
          if (scan != null) _fill(scan);
        });
      }
    }
  }

  void _fill(Scan found) {
    var any = false;
    if (found.amount != null && !_transfer && _parts.length == 1 && _typed.isEmpty) {
      _typed = found.amount!;
      any = true;
    }
    if (found.date != null && !_dated) {
      _date = found.date!;
      any = true;
    }
    if (found.payee != null && _payee.text.trim().isEmpty) {
      _payee.text = found.payee!;
      any = true;
    }
    _filled = any;
    if (any) unawaited(HapticFeedback.mediumImpact());
  }

  /// Chooses the category used last time for the same shop or person, or the one the receipt's words fit.
  Future<void> _suggest({String? text}) async {
    final payee = _payee.text.trim();
    if (_transfer || _hides || _parts.length > 1 || _parts.first.category != null) return;
    final kind = _kind;
    final type = kind == EntryKind.expense ? AccountType.expense : AccountType.income;
    final usable = {for (final a in ref.read(accountByIdProvider).values) if (a.isCategory(type) && !a.archived) a.id.value: a.name};
    String? found;
    if (payee.length > 1) {
      try {
        final page = await ref.read(apiProvider).transactions.listTransactions(
          entityId: ref.read(entityProvider).id, q: payee, kind: [kind == EntryKind.expense ? TransactionKind.expense : TransactionKind.income], limit: 5,
        );
        found = page.data.where((t) => t.payee?.toLowerCase() == payee.toLowerCase()).map((t) => t.splits.firstOrNull?.categoryId.value).nonNulls.where(usable.containsKey).firstOrNull;
      } on Problem {
        // Only a suggestion.
      }
    }
    if (found == null && text != null) {
      final name = guessCategory(text, usable.values);
      found = usable.entries.where((e) => e.value == name).firstOrNull?.key;
    }
    if (mounted && found != null && _kind == kind && _parts.length == 1 && _parts.first.category == null) setState(() => _parts.first.category = found);
  }

  Future<void> _addReceipt() async {
    FocusScope.of(context).unfocus();
    try {
      final file = await askForReceipt(context, ref.read(phoneProvider));
      if (file != null && mounted) await _attach(file);
    } on Problem catch (e) {
      if (mounted) setState(() => error = e);
    }
  }

  Future<void> _pickDate() async {
    final day = await pickDate(context, _date);
    if (day != null && mounted) {
      setState(() {
        _date = day;
        _dated = true;
      });
    }
  }

  Future<String?> _pickWallet(String title, List<Account> wallets, String? selected) async {
    final chosen = (await choose(context, title, [...accountOptions(wallets, selected: selected, balances: true), option('', 'Add account', leading: const Icon(Icons.add_rounded))], selected: selected))?.value;
    return chosen != '' || !mounted ? chosen : addWallet(context, ref);
  }

  Future<void> _addWallet() async {
    FocusScope.of(context).unfocus();
    final id = await addWallet(context, ref);
    if (id != null && mounted) setState(() => _useAccount(id, [...ref.read(accountByIdProvider).values]));
  }

  void _useAccount(String id, List<Account> wallets) {
    _account = id;
    // Another currency can allow fewer decimals.
    final places = decimalsOf(wallets.firstWhere((a) => a.id.value == id).currency.value);
    String cut(String typed) {
      final [whole, ...rest] = typed.split('.');
      return rest.isEmpty ? typed : places == 0 ? whole : '$whole.${rest.first.substring(0, min(places, rest.first.length))}';
    }

    _sent = cut(_sent);
    for (final p in _parts) {
      p.typed = cut(p.typed);
    }
  }

  void _switch(EntryKind kind) => setState(() {
    if (kind == _kind) return;
    final typed = _typed;
    // Expense and income have different categories.
    if (kind != EntryKind.transfer) {
      for (final p in _parts) {
        p.category = null;
      }
    }
    _kind = kind;
    _checked = false;
    if (_typed.isEmpty) _typed = typed;
  });

  Future<void> _pause() async {
    final rule = widget.rule!;
    final ok = await work(() => ref.read(apiProvider).recurring.updateRecurring(
      entityId: ref.read(entityProvider).id, recurringId: rule.id,
      body: Repeat.of(rule).input(transaction: rule.transaction, transfer: rule.transfer, start: rule.startDate, ask: !rule.autoPost, paused: !rule.paused),
    ));
    if (ok && mounted) done(rule.paused ? 'Resumed' : 'Paused');
  }

  Future<void> _stop() async {
    final rule = widget.rule!;
    final gone = await confirm(
      context, title: 'Stop repeating this?', action: 'Delete',
      text: 'No more will be added, and dates still waiting for you are removed. Transactions it already added stay.',
      run: () => ref.read(apiProvider).recurring.deleteRecurring(entityId: ref.read(entityProvider).id, recurringId: rule.id),
    );
    if (gone && mounted) done('Deleted');
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final hue = (_transfer ? null : colorOf(ref.watch(accountByIdProvider)[_parts[_at].category]?.color)) ?? scheme.primary;
    final own = ref.watch(entityProvider).ownOnly;
    final kinds = _line != null ? {_kind: switch (_kind) { EntryKind.expense => 'Add expense', EntryKind.income => 'Add income', EntryKind.transfer => 'Add transfer' }} : {
      if (_old?.kind != TransactionKind.transfer) EntryKind.expense: 'Expense',
      if (_old?.kind != TransactionKind.transfer) EntryKind.income: 'Income',
      if (!own && (_old == null || _old!.kind == TransactionKind.transfer)) EntryKind.transfer: 'Transfer',
    };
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
                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                  child: Row(spacing: 8, children: [
                    const CloseButton(),
                    Expanded(child: kinds.length == 1 ? Text(_line == null ? 'Edit transfer' : kinds.values.first, style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center) : Toggle(options: kinds, value: _kind, onChanged: _switch)),
                    if (_editingRule)
                      PopupMenuButton<VoidCallback>(
                        tooltip: 'More', enabled: !busy, onSelected: (act) => act(),
                        itemBuilder: (_) => [PopupMenuItem(value: _pause, child: Text(widget.rule!.paused ? 'Resume' : 'Pause')), PopupMenuItem(value: _stop, child: const Text('Delete'))],
                      )
                    else
                      const SizedBox(width: 48),
                  ]),
                ),
                Expanded(
                  child: Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (accounts) {
                    bool usable(Account a) => !a.archived || a.id.value == _account || a.id.value == _to || _parts.any((p) => p.category == a.id.value);
                    final wallets = accounts.where((a) => a.isWallet && usable(a)).toList();
                    final categories = accounts.where((a) => usable(a) && a.isCategory(_kind == EntryKind.expense ? AccountType.expense : AccountType.income)).toList();
                    if (wallets.isEmpty || (categories.isEmpty && !_transfer)) {
                      return Nothing(wallets.isEmpty ? 'No account to use' : 'No category to use', text: 'Add one under More first.');
                    }
                    final account = wallets.where((a) => a.id.value == _account).firstOrNull ?? wallets.first;
                    final to = wallets.where((a) => a.id.value == _to).firstOrNull;
                    return _form(context, account, to, wallets, categories);
                  }),
                ),
              ]),
            ),
          ),
        ),
        if (_saved) Positioned.fill(child: Semantics(label: 'Saved', liveRegion: true, child: SavedTick(color: scheme.primary))),
      ]),
    );
  }

  Widget _form(BuildContext context, Account account, Account? to, List<Account> wallets, List<Account> categories) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final currency = account.currency.value;
    final entity = ref.watch(entityProvider);
    final base = entity.currency;
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    final problem = _checked ? _problem(account, to) : null;
    final fields = InputDecoration(counterText: '', fillColor: scheme.onSurface.withValues(alpha: 0.07));
    final part = _parts[_at];
    final repeat = _repeat;
    Widget field(TextEditingController c, String label, {int max = 200, int lines = 1, String? error, TextInputType? type, ValueChanged<String>? onChanged}) => TextField(
      controller: c, maxLength: max, minLines: 1, maxLines: lines, keyboardType: type, textCapitalization: TextCapitalization.sentences, onChanged: onChanged, //
      decoration: fields.copyWith(labelText: label, errorText: error),
    );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Expanded(
        child: ListView(controller: _scroll, padding: EdgeInsets.zero, children: [
          Padding(
            padding: EdgeInsets.fromLTRB(24, 20, 24, _parts.length > 1 && !_transfer ? 4 : 12),
            child: Shake(
              times: _refused,
              child: Semantics(
                label: 'Amount', value: '${symbolOf(currency)}${showTyped(_typed)}', liveRegion: true,
                child: ExcludeSemantics(
                  child: SizedBox(
                    height: 76,
                    child: FittedBox(fit: BoxFit.scaleDown, child: _Typed(symbolOf(currency), showTyped(_typed), style: text.displayLarge!.copyWith(fontSize: 64, height: 1.1, color: problem == 'Enter an amount' ? scheme.error : _typed.isEmpty ? scheme.onSurfaceVariant.withValues(alpha: 0.6) : scheme.onSurface))),
                  ),
                ),
              ),
            ),
          ),
          if (problem != null)
            Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(problem, textAlign: TextAlign.center, style: TextStyle(color: scheme.error, fontWeight: FontWeight.w600))),
          if (!_transfer && _line == null)
            _Wallets(
              _kind == EntryKind.expense ? 'Paid from' : 'Paid into', [...wallets.where((a) => a.id.value == _first), ...wallets.where((a) => a.id.value != _first)],
              selected: _unasked ? null : account.id.value, wrong: _checked && _unasked, onAdd: entity.ownOnly ? null : _addWallet,
              onChanged: (id) {
                unawaited(HapticFeedback.selectionClick());
                setState(() => _useAccount(id, wallets));
              },
            ),
          if (_transfer)
            _Between(
              from: account, to: to,
              onFrom: _line != null && !_into ? null : () async {
                final id = await _pickWallet('From', [for (final a in wallets) if (!_into || a.id.value != _to) a], account.id.value);
                if (id == null || !mounted) return;
                setState(() {
                  _useAccount(id, [...ref.read(accountByIdProvider).values]);
                  if (_line != null) _startLine();
                });
              },
              onTo: _into ? null : () async {
                final id = await _pickWallet('To', [for (final a in wallets) if (a.id.value != account.id.value) a], _to);
                if (id != null && mounted) setState(() => _to = id);
              },
              onSwap: to == null || _line != null ? null : () => setState(() {
                final from = account.id.value;
                _useAccount(to.id.value, wallets);
                _to = from;
              }),
            )
          else ...[
            if (_parts.length > 1) _splits(context, currency),
            if (_hides)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
                child: _Notice(Icons.lock_outline_rounded, 'Private. The others see the amount and the date, but not what it was for.', onClose: () => setState(() => _private = false), close: 'Make it visible'),
              )
            else SizedBox(
              height: 92 * 2 + 4,
              child: GridView.builder(
                key: ValueKey(_kind),
                scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12),
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisExtent: 88, mainAxisSpacing: 4, crossAxisSpacing: 4),
                itemCount: categories.length,
                itemBuilder: (context, i) {
                  final c = categories[i];
                  return _Choice(c, selected: c.id.value == part.category, order: i, onTap: () {
                    unawaited(HapticFeedback.selectionClick());
                    setState(() => part.category = c.id.value);
                  });
                },
              ),
            ),
          ],
          const SizedBox(height: 8),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
              if (_line case final line?)
                Text('Your bank says: ${line.description}, ${money(line.amountMinor.value.abs(), line.currency.value)} ${_into ? 'in' : 'out'} on ${showDate(line.date)}', style: TextStyle(color: scheme.onSurfaceVariant)),
              if (_reading case final reading?)
                _unread == null ? Scanning(reading.bytes) : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Failure(_unread),
                  Row(children: [
                    TextButton(onPressed: () => _attach(reading.file, key: reading.key, bytes: reading.bytes), child: const Text('Try again')),
                    TextButton(onPressed: () => setState(() => _reading = null), child: const Text('Leave the receipt out')),
                  ]),
                ]),
              if (_filled) Enter(child: _Notice(Icons.auto_awesome_rounded, 'Filled in from the receipt. Check that it’s right.', onClose: () => setState(() => _filled = false))),
              if (_again) _Notice(Icons.warning_amber_rounded, 'You added this receipt before. Check that it isn’t recorded twice.', onClose: () => setState(() => _again = false)),
              Wrap(spacing: 8, runSpacing: 2, children: [
                ActionChip(avatar: const Icon(Icons.calendar_today_outlined, size: 18), label: Text(repeat == null ? showDay(_date) : 'From ${showDate(_date)}'), tooltip: repeat == null ? 'Date' : 'First date', onPressed: _pickDate),
                if (_receipts.length < 20 && repeat == null && _reading == null) ActionChip(avatar: const Icon(Icons.receipt_long_outlined, size: 18), label: const Text('Receipt'), tooltip: 'Add a receipt', onPressed: _addReceipt),
                if (!_hides && (_private || ref.watch(sharedProvider)) && _kind == EntryKind.expense && repeat == null && widget.rule == null)
                  ActionChip(avatar: const Icon(Icons.lock_outline_rounded, size: 18), label: const Text('Private'), tooltip: 'Hide what it was for from the others', onPressed: () => setState(() {
                    final total = _parts.fold(0, (sum, p) => sum + (toMinor(p.typed, currency) ?? 0));
                    if (_parts.length > 1) _parts = [_Part(typed: total == 0 ? '' : toText(total, currency))];
                    _at = 0;
                    _private = true;
                  })),
                if (!entity.ownOnly && !_hides && _old == null && _line == null && widget.due == null && _receipts.isEmpty && _reading == null)
                  ActionChip(avatar: const Icon(Icons.repeat_rounded, size: 18), label: Text(repeat == null ? 'Repeat' : every(repeat.key)), tooltip: 'Repeat', onPressed: () async {
                    final foreign = currency != base || (_transfer && to != null && to.currency.value != base);
                    final chosen = await openSheet<Repeat>(context, (_) => RepeatSheet(repeat ?? const Repeat(null), first: _date, foreign: foreign, required: _editingRule));
                    if (chosen != null && mounted) setState(() => _repeat = chosen.key == null ? null : chosen);
                  }),
                if (!_transfer && !_hides && _parts.length < 50)
                  ActionChip(avatar: const Icon(Icons.call_split_rounded, size: 18), label: const Text('Split'), tooltip: 'Split between categories', onPressed: () => setState(() {
                    _parts.add(_Part());
                    _at = _parts.length - 1;
                  })),
              ]),
              if (_receipts.isNotEmpty)
                Wrap(spacing: 8, children: [
                  for (final r in _receipts)
                    InputChip(
                      avatar: const Icon(Icons.attach_file_rounded, size: 18), label: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 180), child: Text(r.fileName, overflow: TextOverflow.ellipsis)),
                      onPressed: () => openPage<void>(context, ReceiptPage(r)), onDeleted: () => setState(() => _receipts = [..._receipts]..remove(r)), deleteButtonTooltipMessage: 'Remove ${r.fileName}',
                    ),
                ]),
              if (_needsReceived(account, to)) field(_received, 'Arrives as (${to!.currency.value})', type: number, error: _checked && (parseMinor(_received.text, to.currency.value) ?? 0) == 0 ? 'Enter how much arrives' : null),
              if (_needsWorth(account, to, base)) field(_worth, 'Worth in $base', type: number, error: _checked && (parseMinor(_worth.text, base) ?? 0) == 0 ? 'Enter what this is worth in $base' : null),
              if (!_transfer)
                field(_payee, _kind == EntryKind.expense ? 'Paid to (optional)' : 'Received from (optional)', onChanged: (_) {
                  _recall?.cancel();
                  _recall = Timer(const Duration(milliseconds: 600), _suggest);
                }),
              field(_notes, 'Notes (optional)', max: 2000, lines: 5),
              if (_editingRule) Text('Changes apply to dates still to come or waiting. What it already added stays as it is.', style: TextStyle(color: scheme.onSurfaceVariant)),
              Failure(error),
            ]),
          ),
        ]),
      ),
      // The phone's own keyboard takes its place while typing text.
      if (!typing) _Keypad(decimals: decimalsOf(currency) > 0, onPressed: (key) => setState(() => _typed = press(_typed, key, currency))),
      Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: BusyButton(busy: busy && !_saved, onPressed: _reading != null ? null : () => _save(account, to), child: const Text('Save'))),
    ]);
  }

  /// The parts of a split amount. The chosen one is what the keypad and the categories are about.
  Widget _splits(BuildContext context, String currency) {
    final accounts = ref.watch(accountByIdProvider);
    final scheme = Theme.of(context).colorScheme;
    final total = _parts.fold(0, (sum, p) => sum + (toMinor(p.typed, currency) ?? 0));
    return Column(children: [
      Text('${money(total, currency)} in all', style: TextStyle(color: scheme.onSurfaceVariant, fontFeatures: const [FontFeature.tabularFigures()])),
      SizedBox(
        height: 56,
        child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
          for (final (i, p) in _parts.indexed)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: InputChip(
                label: Text('${accounts[p.category]?.icon ?? '•'} ${accounts[p.category]?.name ?? 'Part ${i + 1}'} ${money(toMinor(p.typed, currency) ?? 0, currency)}'),
                selected: i == _at, showCheckmark: false, onPressed: () => setState(() => _at = i), deleteButtonTooltipMessage: 'Remove part ${i + 1}',
                labelStyle: TextStyle(color: i == _at ? scheme.surface : scheme.onSurface), deleteIconColor: i == _at ? scheme.surface : scheme.onSurface,
                color: WidgetStatePropertyAll(scheme.onSurface.withValues(alpha: i == _at ? 1 : 0.07)),
                onDeleted: () => setState(() {
                  _parts.removeAt(i);
                  if (_at >= i && _at > 0) _at--;
                }),
              ),
            ),
        ]),
      ),
    ]);
  }
}

class _Notice extends StatelessWidget {
  const _Notice(this.icon, this.text, {required this.onClose, this.close = 'Hide'});
  final String close;
  final IconData icon;
  final String text;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 4, 4, 4), decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(18)),
        child: Row(spacing: 10, children: [
          Icon(icon, size: 20, color: scheme.onPrimaryContainer),
          Expanded(child: Text(text, style: TextStyle(color: scheme.onPrimaryContainer))),
          IconButton(onPressed: onClose, icon: const Icon(Icons.close_rounded, size: 18), tooltip: close, color: scheme.onPrimaryContainer),
        ]),
      ),
    );
  }
}

/// The accounts money can leave from or arrive in, all in sight, and a way to add one.
class _Wallets extends StatelessWidget {
  const _Wallets(this.label, this.wallets, {required this.selected, required this.wrong, required this.onChanged, required this.onAdd});
  final String label;
  final List<Account> wallets;
  final String? selected;
  final bool wrong;
  final ValueChanged<String> onChanged;
  final VoidCallback? onAdd;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(20, 0, 20, 6),
      child: Row(spacing: 8, children: [
        Text(label, style: Theme.of(context).textTheme.titleSmall?.copyWith(color: wrong ? scheme.error : scheme.onSurfaceVariant)),
        for (final a in wallets)
          ChoiceChip(
            avatar: Icon(walletIcon(a), size: 18, color: a.id.value == selected ? scheme.surface : scheme.onSurface), label: Text(a.name), selected: a.id.value == selected, showCheckmark: false,
            labelStyle: TextStyle(color: a.id.value == selected ? scheme.surface : scheme.onSurface), color: WidgetStatePropertyAll(scheme.onSurface.withValues(alpha: a.id.value == selected ? 1 : 0.07)),
            onSelected: (_) => onChanged(a.id.value),
          ),
        if (onAdd != null) ActionChip(avatar: const Icon(Icons.add_rounded, size: 18), label: const Text('Add account'), onPressed: onAdd),
      ]),
    );
  }
}

/// Where a transfer comes from and goes to.
class _Between extends StatelessWidget {
  const _Between({required this.from, required this.to, required this.onFrom, required this.onTo, required this.onSwap});
  final Account from;
  final Account? to;
  final VoidCallback? onFrom, onTo, onSwap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    Widget side(String label, Account? a, VoidCallback? onTap) => Springy(
      onTap: onTap, depth: 0.97, label: '$label: ${a?.name ?? 'choose an account'}',
      child: ExcludeSemantics(
        child: Container(
          padding: const EdgeInsets.fromLTRB(12, 10, 16, 10), decoration: BoxDecoration(color: scheme.onSurface.withValues(alpha: 0.07), borderRadius: BorderRadius.circular(22)),
          child: Row(spacing: 12, children: [
            CategoryIcon(a?.icon, a?.color, fallback: a == null ? Icons.add_rounded : walletIcon(a)),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(label, style: text.bodySmall?.copyWith(color: scheme.onSurfaceVariant)),
                Text(a?.name ?? 'Choose an account', style: text.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
              ]),
            ),
            if (a != null) Text(money(a.balanceMinor.value, a.currency.value), style: TextStyle(color: scheme.onSurfaceVariant, fontFeatures: const [FontFeature.tabularFigures()])),
          ]),
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Stack(alignment: Alignment.center, children: [
        Column(spacing: 8, children: [Enter(order: 3, child: side('From', from, onFrom)), Enter(order: 5, child: side('To', to, onTo))]),
        if (onSwap != null)
          IconButton.filled(
            onPressed: () {
              unawaited(HapticFeedback.selectionClick());
              onSwap!();
            },
            icon: const Icon(Icons.swap_vert_rounded), tooltip: 'Swap', style: IconButton.styleFrom(backgroundColor: scheme.onSurface, foregroundColor: scheme.surface),
          ),
      ]),
    );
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
