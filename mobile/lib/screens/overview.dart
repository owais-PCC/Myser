import 'dart:math';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../data.dart';
import '../dates.dart';
import '../money.dart';
import '../theme.dart';
import '../widgets.dart';

class OverviewTab extends ConsumerWidget {
  const OverviewTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final month = ref.watch(monthProvider);
    final now = month == today().substring(0, 7);
    final summary = ref.watch(summaryProvider(month));
    final latest = ref.watch(latestProvider(month));
    final move = ref.read(monthProvider.notifier).move;
    void retry() => refreshBooks(ref.invalidate);
    return RefreshIndicator(
      onRefresh: () async {
        retry();
        await ref.read(summaryProvider(month).future).then((_) {}, onError: (_) {});
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 96),
        children: [
          Narrow(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                IconButton(onPressed: () => move(-1), icon: const Icon(Icons.chevron_left), tooltip: 'Previous month'),
                Flexible(child: Text(showMonth(month), style: Theme.of(context).textTheme.titleMedium)),
                IconButton(onPressed: now ? null : () => move(1), icon: const Icon(Icons.chevron_right), tooltip: 'Next month'),
              ]),
              Loaded(summary, retry: retry, builder: (s) => _Summary(s, month: month, now: now)),
              if (summary.hasValue)
                Card(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    const _Heading('Latest this month'),
                    Loaded(latest, retry: retry, builder: (items) => items.isEmpty
                        ? const _Nothing('Nothing recorded yet')
                        : Column(children: [for (final t in items) TransactionRow(t, showDate: true)])),
                  ]),
                ),
            ]),
          ),
        ],
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
    child: Semantics(header: true, child: Text(text, style: Theme.of(context).textTheme.titleSmall)),
  );
}

class _Nothing extends StatelessWidget {
  const _Nothing(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
    child: Text(text, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
  );
}

class _Summary extends ConsumerWidget {
  const _Summary(this.summary, {required this.month, required this.now});
  final Summary summary;
  final String month;
  final bool now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final accounts = ref.watch(accountByIdProvider);
    final text = Theme.of(context).textTheme;
    final quiet = text.bodyMedium?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant);
    final spending = summary.categories.where((c) => c.type == SummaryCategoriesItemType.expense && c.amountMinor.value > 0).toList();
    final shown = spending.take(6);
    Widget stat(String label, int minor, TextStyle? style, [String? note]) => Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 2, children: [
          Text(label, style: quiet),
          FittedBox(fit: BoxFit.scaleDown, child: Text(money(minor, entity.currency), style: style)),
          if (note != null) Text(note, style: quiet),
        ]),
      ),
    );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
      stat(entity.isBusiness ? 'Expenses' : 'Spent', summary.spendingMinor.value, text.displaySmall),
      IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
          Expanded(child: stat('Income', summary.incomeMinor.value, text.titleLarge)),
          Expanded(child: stat(now ? 'Net worth' : 'Net worth then', summary.netWorthMinor.value, text.titleLarge)),
        ]),
      ),
      Card(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const _Heading('Where it went'),
          if (spending.isEmpty) _Nothing(entity.isBusiness ? 'No expenses this month' : 'No spending this month'),
          for (final c in shown)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Row(spacing: 12, children: [
                CategoryIcon(accounts[c.accountId.value]?.icon, accounts[c.accountId.value]?.color),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 6, children: [
                    Row(spacing: 12, children: [
                      Expanded(child: Text(accounts[c.accountId.value]?.name ?? '', maxLines: 1, overflow: TextOverflow.ellipsis)),
                      Text(money(c.amountMinor.value, entity.currency), style: text.titleSmall),
                    ]),
                    FractionallySizedBox(
                      widthFactor: max(c.amountMinor.value / shown.first.amountMinor.value, 0.01),
                      child: Container(height: 6, decoration: BoxDecoration(color: MoneyColors.of(context).bar, borderRadius: const BorderRadius.horizontal(right: Radius.circular(4)))),
                    ),
                  ]),
                ),
              ]),
            ),
          if (spending.length > shown.length) _Nothing('and ${spending.length - shown.length} smaller') else const SizedBox(height: 8),
        ]),
      ),
    ]);
  }
}
