import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../theme.dart';
import '../widgets.dart';

/// Everything recorded, by day, newest first, with search and filters.
class TransactionsTab extends ConsumerStatefulWidget {
  const TransactionsTab({super.key});

  @override
  ConsumerState<TransactionsTab> createState() => _TransactionsTabState();
}

class _TransactionsTabState extends ConsumerState<TransactionsTab> {
  final _search = TextEditingController();
  Timer? _typing;
  Filter _filter = everything;

  @override
  void initState() {
    super.initState();
    // An account of other books means nothing in these.
    ref.listenManual(entityProvider, (before, now) {
      if (before?.id.value != now.id.value && _filter != everything) _clear();
    });
  }

  @override
  void dispose() {
    _typing?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _clear() {
    _typing?.cancel();
    _search.clear();
    setState(() => _filter = everything);
  }

  void _set({String? Function()? q, TransactionKind? Function()? kind, String? Function()? account, String? Function()? from, String? Function()? to}) => setState(() {
    _filter = (q: q == null ? _filter.q : q(), kind: kind == null ? _filter.kind : kind(), account: account == null ? _filter.account : account(), from: from == null ? _filter.from : from(), to: to == null ? _filter.to : to());
  });

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final accounts = ref.watch(accountByIdProvider);
    final scheme = Theme.of(context).colorScheme;
    final kinds = <TransactionKind?, String>{
      null: 'All', TransactionKind.expense: 'Expenses', TransactionKind.income: 'Income', TransactionKind.transfer: 'Transfers', if (entity.isBusiness) TransactionKind.payment: 'Payments', //
    };
    Widget chip(String label, {required bool on, required VoidCallback onTap, VoidCallback? clear}) => Padding(
      padding: const EdgeInsets.only(right: 8),
      child: InputChip(
        label: Text(label), selected: on, showCheckmark: false, onPressed: onTap, onDeleted: on ? clear : null, deleteButtonTooltipMessage: 'Remove filter',
        labelStyle: TextStyle(color: on ? scheme.surface : scheme.onSurface), deleteIconColor: scheme.surface, color: WidgetStatePropertyAll(scheme.onSurface.withValues(alpha: on ? 1 : 0.07)),
      ),
    );
    return TransactionList(
      _filter,
      empty: _filter == everything
          ? Nothing('Nothing recorded yet', text: entity.canPost ? 'Use the + button to record your first expense or income.' : null, icon: Icons.swap_vert_rounded)
          : Nothing('Nothing matches', text: 'Try another word or fewer filters.', icon: Icons.search_off_rounded, child: OutlinedButton(onPressed: _clear, child: const Text('Clear filters'))),
      header: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const TabTitle('Transactions'),
        Narrow(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
            child: TextField(
              controller: _search, maxLength: 100, textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                border: noLabel, hintText: 'Search payee or notes', counterText: '', isDense: true, prefixIcon: const Icon(Icons.search_rounded),
                suffixIcon: _filter.q == null ? null : IconButton(tooltip: 'Clear search', icon: const Icon(Icons.close_rounded), onPressed: () {
                  _search.clear();
                  _set(q: () => null);
                }),
              ),
              onChanged: (text) {
                _typing?.cancel();
                _typing = Timer(const Duration(milliseconds: 350), () => _set(q: () => text.trim().isEmpty ? null : text.trim()));
              },
            ),
          ),
        ),
        Narrow(
          child: SizedBox(
            height: 52,
            child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
              for (final MapEntry(key: kind, value: label) in kinds.entries)
                chip(label, on: _filter.kind == kind, onTap: () {
                  unawaited(HapticFeedback.selectionClick());
                  _set(kind: () => kind);
                }),
              chip(accounts[_filter.account]?.name ?? 'Account or category', on: _filter.account != null, clear: () => _set(account: () => null), onTap: () async {
                final order = [for (final type in [null, AccountType.expense, AccountType.income]) ...accounts.values.where((a) => type == null ? a.isWallet : a.type == type)];
                final chosen = await choose(context, 'Account or category', accountOptions(order, selected: _filter.account), selected: _filter.account);
                if (chosen != null) _set(account: () => chosen.value);
              }),
              chip(
                _filter.from == null && _filter.to == null ? 'Dates' : [if (_filter.from != null) showDate(_filter.from!) else '…', if (_filter.to != null) showDate(_filter.to!) else '…'].join(' – '),
                on: _filter.from != null || _filter.to != null, clear: () => _set(from: () => null, to: () => null),
                onTap: () async {
                  final now = DateTime.now();
                  final chosen = await showDateRangePicker(
                    context: context, firstDate: DateTime(now.year - 10), lastDate: DateTime(now.year + 1, 12, 31), //
                    initialDateRange: _filter.from == null || _filter.to == null ? null : DateTimeRange(start: parseDate(_filter.from!), end: parseDate(_filter.to!)),
                  );
                  if (chosen != null) _set(from: () => isoDate(chosen.start), to: () => isoDate(chosen.end));
                },
              ),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// The same list, opened for one account or category.
class TransactionsPage extends StatelessWidget {
  const TransactionsPage(this.title, this.filter, {super.key});
  final String title;
  final Filter filter;

  @override
  Widget build(BuildContext context) => SubPage(
    title: title,
    child: TransactionList(
      filter, below: 32, empty: const Nothing('Nothing recorded here', icon: Icons.swap_vert_rounded),
      header: filter.from == null || filter.to == null ? null : Narrow(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Text('${showDate(filter.from!)} – ${showDate(filter.to!)}', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)))),
    ),
  );
}

class TransactionList extends ConsumerWidget {
  const TransactionList(this.filter, {super.key, this.header, required this.empty, this.below});
  final Filter filter;
  final Widget? header;
  final Widget empty;
  final double? below;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = transactionsProvider(filter);
    return PagedList(
      ref.watch(provider), about: filter, header: header, empty: empty, below: below, more: () => ref.read(provider.notifier).more(), retry: () => ref.invalidate(provider),
      refresh: () async {
        refreshBooks(ref.invalidate);
        await ref.read(provider.future);
      },
      keyOf: (t) => t.id.value,
      row: (items, i) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (i == 0 || items[i - 1].date != items[i].date)
          Padding(padding: const EdgeInsets.fromLTRB(20, 20, 20, 4), child: Semantics(header: true, child: Text(showDay(items[i].date), style: Theme.of(context).textTheme.titleSmall?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)))),
        TransactionRow(items[i]),
      ]),
    );
  }
}
