import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../theme.dart';
import '../widgets.dart';
import 'add.dart';
import 'check.dart';
import 'statement.dart';

/// The server takes this many lines at a time.
const _atOnce = 8;

String _signed(int amount, String currency) => '${amount > 0 ? '+' : '−'}${money(amount.abs(), currency)}';
String _count(int n) => n == 1 ? '1 line' : '$n lines';
const _kinds = {'expense': 'Expense', 'income': 'Income', 'transfer': 'Transfer', 'payment': 'Payment'};

enum _More { transfer, details, ignore }

/// Lines of bank statements: what is still to go through, and what was decided (ADR-037). Same as web/src/pages/Bank.tsx.
class BankPage extends ConsumerStatefulWidget {
  const BankPage({super.key, this.account, this.importing = false});
  final String? account;

  /// Starts with choosing a file.
  final bool importing;

  @override
  ConsumerState<BankPage> createState() => _BankPageState();
}

class _BankPageState extends ConsumerState<BankPage> with Working {
  late String? _account = widget.account;
  bool _done = false;

  /// What someone chose here, instead of what was suggested.
  final _categories = <String, String>{};
  final _refused = <String>{};

  /// Dealt with, and folding away until the list is loaded again.
  final _gone = <String>{};
  ({int done, int of})? _progress;

  @override
  void initState() {
    super.initState();
    if (widget.importing) WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_import()));
  }

  Future<void> _import() async {
    final account = await openPage<String>(context, StatementPage(account: _account));
    if (account == null || !mounted) return;
    setState(() {
      _account = account;
      _done = false;
    });
  }

  bool _asks(BankLine l) => !_refused.contains(l.id.value) && (l.suggestion.transaction != null || l.suggestion.document != null);
  String? _category(BankLine l) => _categories[l.id.value] ?? l.suggestion.categoryId;

  /// What a line becomes with one tap, if that is known.
  BankSettleLine? _ready(BankLine l) {
    if (_asks(l)) return l.suggestion.transaction == null ? null : BankSettleLine(id: l.id, transactionId: l.suggestion.transaction!.id);
    final category = _category(l);
    return category == null || l.currency.value != ref.read(entityProvider).currency ? null : BankSettleLine(id: l.id, categoryId: Id(category), payee: l.payee);
  }

  void _choose(BankLine line, List<BankLine> lines, String category) => setState(() {
    _categories[line.id.value] = category;
    // The other lines of the same shop are most likely the same.
    for (final other in lines) {
      if (other.payee == line.payee && (other.amountMinor.value > 0) == (line.amountMinor.value > 0) && _category(other) == null) _categories[other.id.value] = category;
    }
  });

  Future<void> _settle(List<BankSettleLine> chosen) async {
    final messenger = ScaffoldMessenger.of(context);
    unawaited(HapticFeedback.mediumImpact());
    final ok = await work(() async {
      final (api, books) = (ref.read(apiProvider), ref.read(entityProvider).id);
      try {
        for (var i = 0; i < chosen.length; i += _atOnce) {
          final part = chosen.skip(i).take(_atOnce).toList();
          final ids = [for (final l in part) l.id.value];
          if (mounted) {
            setState(() {
              _gone.addAll(ids);
              if (chosen.length > _atOnce) _progress = (done: i, of: chosen.length);
            });
          }
          try {
            // A line can only be recorded once, whatever the key, so trying again is safe.
            await api.bank.settleBankLines(entityId: books, idempotencyKey: newKey(), body: BankSettle(lines: part));
          } catch (_) {
            _gone.removeAll(ids);
            // What went before it is in the books.
            if (i > 0 && mounted) refreshBooks(ref.invalidate);
            rethrow;
          }
        }
      } finally {
        _progress = null;
      }
    });
    if (!ok) return;
    final added = chosen.where((l) => l.categoryId != null).length;
    say(messenger, [if (added > 0) '$added added', if (chosen.length > added) '${chosen.length - added} matched'].join(', '));
  }

  Future<void> _act(BankLine line, String message, Future<void> Function(MyserApi api, Id books) run) async {
    final messenger = ScaffoldMessenger.of(context);
    unawaited(HapticFeedback.mediumImpact());
    setState(() => _gone.add(line.id.value));
    if (await work(() => run(ref.read(apiProvider), ref.read(entityProvider).id))) {
      say(messenger, message);
    } else if (mounted) {
      setState(() => _gone.remove(line.id.value));
    }
  }

  void _details(BankLine line, {bool transfer = false}) => unawaited(openPage<void>(context, AddScreen(
    line: line, category: transfer ? null : _category(line), kind: transfer ? EntryKind.transfer : line.amountMinor.value < 0 ? EntryKind.expense : EntryKind.income,
  )));

  Future<void> _more(BankLine line) async {
    final out = line.amountMinor.value < 0;
    final scheme = Theme.of(context).colorScheme;
    Widget icon(IconData i) => Icon(i, color: scheme.onPrimaryContainer);
    final chosen = await choose(context, line.payee, [
      option(_More.transfer, 'Transfer', detail: out ? 'It went to another account of yours' : 'It came from another account of yours', leading: icon(Icons.swap_horiz_rounded)),
      option(_More.details, 'Add with details', detail: 'Split it, attach a receipt, change the name or date', leading: icon(Icons.tune_rounded)),
      option(_More.ignore, 'Ignore', detail: 'It doesn’t belong in these books', leading: icon(Icons.visibility_off_outlined)),
    ]);
    if (!mounted) return;
    switch (chosen?.value) {
      case _More.transfer: _details(line, transfer: true);
      case _More.details: _details(line);
      case _More.ignore: await _act(line, 'Ignored', (api, books) => api.bank.ignoreBankLine(entityId: books, bankLineId: line.id));
      case null: return;
    }
  }

  Future<void> _pick(List<Account> used) async {
    final chosen = await choose<String?>(context, 'Show', [option(null, 'All accounts'), for (final a in used) option(a.id.value, a.name)], selected: _account);
    if (chosen != null && mounted) setState(() => _account = chosen.value);
  }

  @override
  Widget build(BuildContext context) {
    final can = ref.watch(entityProvider).canPost;
    final imports = ref.watch(bankImportsProvider);
    final accounts = ref.watch(accountByIdProvider);
    final all = imports.value;
    final used = [...{for (final i in all?.data ?? const <BankImport>[]) i.accountId.value}.map((id) => accounts[id]).nonNulls];
    final account = used.any((a) => a.id.value == _account) ? _account : used.length == 1 ? used.first.id.value : null;
    final filter = (account: account, done: _done);
    final value = all == null || all.data.isEmpty ? null : ref.watch(bankLinesProvider(filter));
    final lines = value?.value?.items ?? const <BankLine>[];
    final sure = _done || !can ? const <BankSettleLine>[] : [
      for (final l in lines)
        if (!_gone.contains(l.id.value) && (!_asks(l) || l.suggestion.sure)) ?_ready(l),
    ];
    return SubPage(
      title: 'Bank',
      actions: [
        if (all != null && all.data.isNotEmpty) IconButton(onPressed: () => openPage<void>(context, _Files(account)), icon: const Icon(Icons.folder_outlined), tooltip: 'Imported files'),
        if (can && all != null && all.data.isNotEmpty) IconButton(onPressed: _import, icon: const Icon(Icons.upload_file_rounded), tooltip: 'Import statement'),
      ],
      button: _progress == null && sure.length < 2 ? null : FloatingActionButton.extended(
        onPressed: busy ? null : () => _settle(sure), elevation: 0, highlightElevation: 0, shape: const StadiumBorder(), backgroundColor: Theme.of(context).colorScheme.primary, foregroundColor: Colors.white,
        icon: _progress == null ? const Icon(Icons.done_all_rounded) : SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white, value: _progress!.done / _progress!.of)),
        label: Text(_progress == null ? 'Confirm ${sure.length}' : '${_progress!.done} of ${_progress!.of}'),
      ),
      child: value == null
          ? ListView(children: [
              Narrow(child: Loaded(imports, retry: () => ref.invalidate(bankImportsProvider), builder: (_) => Nothing(
                'Let your bank do the typing', icon: Icons.account_balance_outlined,
                text: 'Download a statement from your bank as Excel, CSV, PDF or OFX and bring it in here. Myserly finds what you already entered, suggests a category for the rest, and you confirm. Nothing is added to your books until you do.',
                child: can ? FilledButton(onPressed: _import, child: const Text('Choose a file')) : null,
              ))),
            ])
          : PagedList<BankLine>(
              value, about: filter, below: 112, keyOf: (l) => l.id.value, more: ref.read(bankLinesProvider(filter).notifier).more,
              retry: () => ref.invalidate(bankLinesProvider(filter)), refresh: () {
                ref.invalidate(bankImportsProvider);
                return ref.refresh(bankLinesProvider(filter).future);
              },
              header: Narrow(child: _header(all!, used, account, sure.length)),
              empty: _done ? const Nothing('Nothing here yet', text: 'Lines you add, match or ignore are listed here, and can be undone.') : _finished(accounts[account], can),
              row: (items, i) => _folding(items[i], _row(items, items[i], named: account == null, can: can)),
            ),
    );
  }

  Widget _header(BankImports all, List<Account> used, String? account, int sure) {
    final scheme = Theme.of(context).colorScheme;
    final waiting = all.open.where((o) => account == null || o.accountId.value == account).fold(0, (n, o) => n + o.lines);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
        Toggle(options: {false: waiting > 0 ? 'To review ($waiting)' : 'To review', true: 'Done'}, value: _done, onChanged: (v) => setState(() {
          _done = v;
          _gone.clear();
        })),
        if (ref.watch(accountByIdProvider)[account] case final a?) CheckedLine(a, onTap: a.archived || !ref.watch(entityProvider).canPost ? null : () => openPage<void>(context, CheckPage(a))),
        if (used.length > 1) ActionChip(avatar: const Icon(Icons.account_balance_wallet_outlined, size: 18), label: Text(ref.watch(accountByIdProvider)[account]?.name ?? 'All accounts'), tooltip: 'Account', onPressed: () => _pick(used)),
        if (sure > 1) Text('$sure are ready: already in your books, or with a category. Check them, then confirm them together.', style: TextStyle(color: scheme.onSurfaceVariant)),
        Failure(error),
      ]),
    );
  }

  Widget _finished(Account? a, bool can) => Nothing(
    'Everything is dealt with', icon: Icons.done_all_rounded,
    text: a == null ? null : 'Your books say ${a.name} ${a.type == AccountType.liability ? 'owes' : 'has'} ${money(a.balanceMinor.value, a.currency.value)}. Does your bank say the same?',
    child: a == null || !can || a.archived ? null : FilledButton.icon(onPressed: () => openPage<void>(context, CheckPage(a)), icon: const Icon(Icons.balance_rounded), label: const Text('Check the balance')),
  );

  Widget _folding(BankLine line, Widget child) {
    final gone = _gone.contains(line.id.value);
    final time = still(context) ? Duration.zero : const Duration(milliseconds: 320);
    return IgnorePointer(
      ignoring: gone,
      child: ExcludeSemantics(
        excluding: gone,
        child: ClipRect(
          child: AnimatedAlign(alignment: Alignment.topCenter, heightFactor: gone ? 0 : 1, duration: time, curve: Curves.easeInOutCubic, child: AnimatedOpacity(opacity: gone ? 0 : 1, duration: time, child: child)),
        ),
      ),
    );
  }

  Widget _row(List<BankLine> lines, BankLine line, {required bool named, required bool can}) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final amount = line.amountMinor.value;
    final quiet = TextStyle(color: scheme.onSurfaceVariant);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
      child: Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 8, 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(line.payee, style: text.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                  Text([
                    showDate(line.date), if (named) ?ref.watch(accountByIdProvider)[line.accountId.value]?.name, if (line.description.toLowerCase() != line.payee.toLowerCase()) line.description, //
                  ].join(' · '), style: quiet, maxLines: 2, overflow: TextOverflow.ellipsis),
                ])),
                AtEnd(child: Text(_signed(amount, line.currency.value), style: text.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()], color: amount > 0 ? MoneyColors.of(context).moneyIn : null))),
              ]),
            ),
            const SizedBox(height: 8),
            if (_done) _decided(line, can) else if (can) _decide(lines, line),
          ]),
        ),
      ),
    );
  }

  /// What an open line probably is, and the button that says so.
  Widget _decide(List<BankLine> lines, BankLine line) {
    final scheme = Theme.of(context).colorScheme;
    final BankSuggestion(:transaction, :document, :sure) = line.suggestion;
    final about = '${line.payee}, ${showDate(line.date)}, ${_signed(line.amountMinor.value, line.currency.value)}';
    final asks = _asks(line);
    final category = ref.watch(accountByIdProvider)[_category(line)];
    final (title, detail, action) = !asks ? ('', '', 'Add')
        : transaction != null ? (sure ? 'In your books' : 'Is it this one?', '${transaction.label ?? _kinds[transaction.kind.toJson()] ?? ''}, ${showDate(transaction.date)}', 'Match')
        : ('${document!.type == BankDocumentType.invoice ? 'Pays invoice' : 'Pays bill'} ${document.number ?? ''}', document.contactName, 'Record');

    Future<void> confirm() async {
      if (asks && document != null) {
        return _act(line, 'Payment recorded', (api, books) => api.documents.createPayment(entityId: books, idempotencyKey: newKey(), body: PaymentInput(
          date: line.date, accountId: line.accountId, bankLineId: line.id, documents: [PaymentInputDocumentsItem(documentId: document.id, amountMinor: PositiveMinor(line.amountMinor.value.abs()))],
        )));
      }
      final ready = _ready(line);
      ready == null ? _details(line) : await _settle([ready]);
    }

    Future<void> pick() async {
      final type = line.amountMinor.value < 0 ? AccountType.expense : AccountType.income;
      final chosen = await choose(context, 'Category', accountOptions(ref.read(accountByIdProvider).values.where((a) => a.isCategory(type)), selected: category?.id.value), selected: category?.id.value);
      if (chosen != null && mounted) _choose(line, lines, chosen.value);
    }

    final pressed = busy || (!asks && category == null) ? null : confirm;
    final label = Text(action, semanticsLabel: '$action $about');
    final strong = asks ? sure || document != null : category != null;
    const size = Size(64, 44);
    return Row(spacing: 4, children: [
      Expanded(
        child: asks
            ? Container(
                padding: const EdgeInsets.fromLTRB(14, 4, 2, 4), decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(18)),
                child: Row(children: [
                  Expanded(child: DefaultTextStyle.merge(
                    style: TextStyle(color: scheme.onPrimaryContainer), maxLines: 1, overflow: TextOverflow.ellipsis,
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: const TextStyle(fontWeight: FontWeight.w600)), Text(detail)]),
                  )),
                  IconButton(onPressed: () => setState(() => _refused.add(line.id.value)), icon: const Icon(Icons.close_rounded, size: 18), tooltip: 'Not this: $about', color: scheme.onPrimaryContainer),
                ]),
              )
            : Semantics(
                container: true, button: true, label: 'Category for $about: ${category?.name ?? 'none'}', excludeSemantics: true, onTap: pick,
                child: Springy(
                  onTap: pick, depth: 0.97,
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 48), padding: const EdgeInsets.symmetric(horizontal: 14), decoration: BoxDecoration(color: scheme.onSurface.withValues(alpha: 0.06), borderRadius: BorderRadius.circular(18)),
                    child: Row(spacing: 8, children: [
                      if (category?.icon case final icon?) Text(icon),
                      Expanded(child: Text(category?.name ?? 'Choose a category', maxLines: 1, overflow: TextOverflow.ellipsis)),
                      Icon(Icons.expand_more_rounded, size: 20, color: scheme.onSurfaceVariant),
                    ]),
                  ),
                ),
              ),
      ),
      const SizedBox(width: 4),
      if (strong) FilledButton(style: FilledButton.styleFrom(minimumSize: size, padding: const EdgeInsets.symmetric(horizontal: 16)), onPressed: pressed, child: label)
      else OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: size, padding: const EdgeInsets.symmetric(horizontal: 16)), onPressed: pressed, child: label),
      IconButton(onPressed: busy ? null : () => _more(line), icon: const Icon(Icons.more_horiz_rounded), tooltip: 'More for $about'),
    ]);
  }

  Widget _decided(BankLine line, bool can) {
    final scheme = Theme.of(context).colorScheme;
    final entry = line.transaction;
    final category = ref.watch(accountByIdProvider)[entry?.categoryId];
    final added = line.state == BankLineState.added;
    final what = added ? 'Added' : line.state == BankLineState.matched ? 'Matched' : 'Ignored';
    return Row(spacing: 12, children: [
      CategoryIcon(category?.icon, category?.color, fallback: entry == null ? Icons.visibility_off_outlined : Icons.check_rounded),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(what, style: const TextStyle(fontWeight: FontWeight.w600)),
        Text(entry == null ? 'Not in your books' : [category?.name ?? _kinds[entry.kind.toJson()] ?? '', if (!added) showDate(entry.date)].join(', '), style: TextStyle(color: scheme.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
      ])),
      if (can) TextButton(
        onPressed: busy ? null : () => _act(line, added ? 'Undone. It no longer counts in your books.' : 'Back to review', (api, books) => api.bank.reopenBankLine(entityId: books, bankLineId: line.id)),
        child: Text('Undo', semanticsLabel: 'Undo ${line.payee}, ${showDate(line.date)}'),
      ),
    ]);
  }
}

/// The files brought in so far. One can be taken back.
class _Files extends ConsumerWidget {
  const _Files(this.account);
  final String? account;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final can = ref.watch(entityProvider).canPost;
    final accounts = ref.watch(accountByIdProvider);
    return SubPage(
      title: 'Imported files',
      child: ListView(children: [
        Narrow(child: Loaded(ref.watch(bankImportsProvider), retry: () => ref.invalidate(bankImportsProvider), builder: (all) {
          final files = all.data.where((i) => account == null || i.accountId.value == account).toList();
          if (files.isEmpty) return const Nothing('No files', icon: Icons.folder_outlined);
          return Section(children: [
            for (final i in files)
              ListTile(
                contentPadding: const EdgeInsets.fromLTRB(20, 2, 8, 2), title: Text(i.fileName),
                subtitle: Text([accounts[i.accountId.value]?.name ?? '', showDate(isoDate(i.createdAt.toLocal())), '${_count(i.lines)}${i.open > 0 ? ', ${i.open} to review' : ''}'].join(' · ')),
                trailing: !can || i.open == 0 ? null : TextButton(
                  child: Text('Take back', semanticsLabel: 'Take back ${i.fileName}'),
                  onPressed: () async {
                    final messenger = ScaffoldMessenger.of(context);
                    final gone = await confirm(
                      context, title: 'Take back this file?', action: 'Take back',
                      text: 'Its lines that aren’t in your books disappear from here. What you already added or matched stays. You can import the file again.',
                      run: () => ref.read(apiProvider).bank.removeBankImport(entityId: ref.read(entityProvider).id, bankImportId: i.id),
                    );
                    if (gone) say(messenger, 'File taken back');
                  },
                ),
              ),
          ]);
        })),
      ]),
    );
  }
}
