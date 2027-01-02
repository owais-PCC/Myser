import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../plan.dart';
import '../receipts.dart';
import '../api/myser_api.dart' hide Problem;
import '../charts.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../widgets.dart';
import 'accounts.dart';
import 'recurring.dart';
import 'reports.dart';
import 'setup.dart';
import 'transactions.dart';
import 'waiting.dart';

/// The month: its light, what was spent, where it went and what was last recorded.
class OverviewTab extends ConsumerStatefulWidget {
  const OverviewTab({super.key});

  @override
  ConsumerState<OverviewTab> createState() => _OverviewTabState();
}

class _OverviewTabState extends ConsumerState<OverviewTab> {
  final _scroll = ScrollController();
  // Shown until another month has loaded, so that its figures roll on from these.
  ({Id books, Summary summary})? _last;

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _move(int by) {
    if (by > 0 && ref.read(monthProvider) == today().substring(0, 7)) return;
    unawaited(HapticFeedback.selectionClick());
    ref.read(monthProvider.notifier).move(by);
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final month = ref.watch(monthProvider);
    final now = month == today().substring(0, 7);
    final loaded = ref.watch(summaryProvider(month));
    final latest = ref.watch(latestProvider(month));
    void retry() => refreshBooks(ref.invalidate);
    if (loaded.value case final summary?) _last = (books: entity.id, summary: summary);
    final summary = loaded.value ?? (loaded.hasError || _last?.books.value != entity.id.value ? null : _last!.summary);
    final scheme = Theme.of(context).colorScheme;
    final top = MediaQuery.paddingOf(context).top;
    final light = Theme.of(context).brightness == Brightness.light;

    final hero = GestureDetector(
      behavior: HitTestBehavior.opaque,
      onHorizontalDragEnd: (d) {
        final speed = d.primaryVelocity ?? 0;
        if (speed.abs() > 200) _move(speed > 0 ? -1 : 1);
      },
      child: Narrow(child: _Hero(summary, month: month, now: now, move: _move)),
    );
    final sheet = Material(color: scheme.surface, borderRadius: const BorderRadius.vertical(top: Radius.circular(36)), child: Container(
      constraints: BoxConstraints(minHeight: MediaQuery.sizeOf(context).height * 0.6),
      padding: EdgeInsets.only(top: 12, bottom: dockSpace(context)),
      child: Narrow(
        child: loaded.hasError && !loaded.hasValue
            ? LoadError(loaded.error!, retry: retry)
            : summary == null
            ? const Loading()
            : AnimatedOpacity(
                opacity: loaded.hasValue ? 1 : 0.45, duration: still(context) ? Duration.zero : const Duration(milliseconds: 200),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  const _Plan(),
                  if (now) const _Receipts(),
                  if (now && !entity.ownOnly) const _ForYou(),
                  if (now && entity.canManage) const SetupList(),
                  Enter(child: _Figures(summary, now: now)),
                  if (now && !entity.ownOnly) const _Accounts(),
                  Enter(order: 2, child: _Categories(summary)),
                  if (!entity.ownOnly) _Months(month),
                  const _Heading('Latest this month'),
                  Loaded(latest, retry: retry, builder: (items) => items.isEmpty
                      ? const _Nothing('Nothing recorded yet')
                      : Column(children: [for (final (i, t) in items.indexed) Enter(key: ValueKey(t.id.value), order: i + 4, child: TransactionRow(t, showDate: true))])),
                ]),
              ),
      ),
    ));

    return Stack(children: [
      // The light stays behind and moves away more slowly than the page over it.
      AnimatedBuilder(
        animation: _scroll,
        builder: (context, child) {
          final by = _scroll.hasClients ? _scroll.offset : 0.0;
          return Positioned(top: min(0, -by * 0.4), left: 0, right: 0, height: 460 + top + max(0, -by), child: child!);
        },
        child: const LivingLight(Mood.forest),
      ),
      RefreshIndicator(
        edgeOffset: top,
        onRefresh: () async {
          retry();
          await ref.read(summaryProvider(month).future).then((_) {}, onError: (_) {});
        },
        child: ListView(controller: _scroll, padding: EdgeInsets.only(top: top), physics: const AlwaysScrollableScrollPhysics(), children: [hero, sheet]),
      ),
      // Behind the clock and battery: nothing at first, the page's own colour once the light is gone.
      AnimatedBuilder(
        animation: _scroll,
        builder: (context, _) {
          final away = _scroll.hasClients && _scroll.offset > 300;
          return AnnotatedRegion(
            value: (away && light ? SystemUiOverlayStyle.dark : SystemUiOverlayStyle.light).copyWith(statusBarColor: Colors.transparent),
            child: AnimatedContainer(duration: const Duration(milliseconds: 160), height: max(top, 1), color: scheme.surface.withValues(alpha: away ? 1 : 0)),
          );
        },
      ),
    ]);
  }
}

class _Hero extends ConsumerWidget {
  const _Hero(this.summary, {required this.month, required this.now, required this.move});
  final Summary? summary;
  final String month;
  final bool now;
  final void Function(int by) move;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final text = Theme.of(context).textTheme.apply(bodyColor: Colors.white, displayColor: Colors.white);
    final income = summary?.incomeMinor.value ?? 0;
    final spent = summary?.spendingMinor.value ?? 0;
    // Against the limit when there is one, or else against what came in.
    // What one person added is no profit, only what they spent.
    final business = entity.isBusiness && !entity.ownOnly;
    final profit = summary?.savedMinor.value ?? 0;
    final limit = business ? null : ref.watch(budgetsProvider(month)).value?.overall;
    final left = limit?.remainingMinor.value ?? 0;
    final time = still(context) ? Duration.zero : const Duration(milliseconds: 420);
    Widget arrow(IconData icon, String label, VoidCallback? onTap) => IconButton(
      onPressed: onTap, icon: Icon(icon), tooltip: label, color: Colors.white, disabledColor: Colors.white38,
      style: IconButton.styleFrom(backgroundColor: Colors.black.withValues(alpha: 0.2), disabledBackgroundColor: Colors.black.withValues(alpha: 0.1)),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 32),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(entity.name, style: text.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
        const SizedBox(height: 56),
        AnimatedSwitcher(
          duration: time, switchInCurve: settle, layoutBuilder: (child, before) => Stack(alignment: Alignment.centerLeft, children: [...before, ?child]),
          transitionBuilder: (child, animation) => FadeTransition(opacity: animation, child: SlideTransition(position: animation.drive(Tween(begin: const Offset(0, 0.5), end: Offset.zero)), child: child)),
          child: Text('${entity.ownOnly ? 'You spent' : !business ? 'Spent' : profit < 0 ? 'Loss' : 'Profit'} in ${showMonth(month)}', key: ValueKey((month, profit < 0)), style: text.titleMedium),
        ),
        const SizedBox(height: 4),
        SizedBox(
          width: double.infinity,
          child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Rolling(money(business ? profit.abs() : spent, entity.currency), style: text.displayLarge?.copyWith(fontSize: 60, height: 1.1))),
        ),
        const SizedBox(height: 20),
        ExcludeSemantics(
          child: Container(
            height: 8, clipBehavior: Clip.antiAlias, alignment: Alignment.centerLeft,
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.24), borderRadius: BorderRadius.circular(4)),
            child: AnimatedFractionallySizedBox(
              duration: time * 2.5, curve: settle, heightFactor: 1,
              widthFactor: limit != null ? (limit.budgetMinor <= 0 ? 1 : (limit.spentMinor.value / limit.budgetMinor).clamp(0.0, 1.0)) : income <= 0 ? (spent > 0 ? 1 : 0) : (spent / income).clamp(0.0, 1.0),
              child: DecoratedBox(decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(4))),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Row(spacing: 8, children: [
          Expanded(child: Text(
            limit != null ? '${money(left.abs(), entity.currency)} ${left < 0 ? 'over' : 'left of'} ${entity.ownOnly ? 'the shared' : 'your'} limit' : business && income > 0 ? 'Expenses took ${money(spent, entity.currency)} of ${money(income, entity.currency)}'
                : income > 0 ? 'of ${money(income, entity.currency)} that came in' : now ? 'Nothing came in yet' : 'Nothing came in during ${showMonth(month)}',
            style: text.bodyMedium,
          )),
          arrow(Icons.chevron_left_rounded, 'Previous month', () => move(-1)),
          arrow(Icons.chevron_right_rounded, 'Next month', now ? null : () => move(1)),
        ]),
      ]),
    );
  }
}

class _Figures extends ConsumerWidget {
  const _Figures(this.summary, {required this.now});
  final Summary summary;
  final bool now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currency = ref.watch(entityProvider).currency;
    final text = Theme.of(context).textTheme;
    final entity = ref.watch(entityProvider);
    if (entity.ownOnly) {
      // Only their own, which the list further down shows as well. No balances (ADR-049).
      if (summary.incomeMinor.value == 0) return const SizedBox.shrink();
      return Padding(padding: const EdgeInsets.fromLTRB(20, 16, 20, 8), child: Row(children: [_figure(context, text, currency, 'You added as income', summary.incomeMinor.value, null)]));
    }
    Widget owed(String label, {required bool sales}) {
      final aged = ref.watch(agedProvider((sales: sales, date: today()))).value;
      final late = aged?.buckets.skip(1).fold<int>(0, (sum, b) => sum + b.value) ?? 0;
      return _figure(context, text, currency, label, aged?.totalMinor.value ?? 0, ReportsPage(view: sales ? 'invoice' : 'bill'), late: late);
    }
    Widget figure(String label, int minor, Widget page) => _figure(context, text, currency, label, minor, page);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
      child: Column(spacing: 16, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
          figure('Income', summary.incomeMinor.value, const ReportsPage()),
          if (entity.isBusiness)
            figure('Expenses', summary.spendingMinor.value, const ReportsPage())
          else
            figure(now ? 'Net worth' : 'Net worth then', summary.netWorthMinor.value, const AccountsPage()),
        ]),
        if (entity.isBusiness && now)
          Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [owed('Customers owe you', sales: true), owed('You owe vendors', sales: false)]),
      ]),
    );
  }

  /// [late] is how much of it is overdue.
  Widget _figure(BuildContext context, TextTheme text, String currency, String label, int minor, Widget? page, {int late = 0}) => Expanded(
      child: Springy(
        depth: 0.97, onTap: page == null ? null : () => openPage<void>(context, page),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 2, children: [
          Text(label, style: text.bodyMedium?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Rolling(money(minor, currency), style: text.headlineSmall)),
          if (late > 0) Text('${money(late, currency)} overdue', style: text.bodyMedium?.copyWith(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w600)),
        ]),
      ),
    );
}

/// Why nothing can be added, or that the plan ends soon.
class _Plan extends ConsumerWidget {
  const _Plan();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider).value;
    final text = me == null ? null : planNotice(me.plan, ref.watch(entityProvider));
    if (text == null) return const SizedBox.shrink();
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      child: Container(
        padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(22)),
        child: Row(spacing: 12, children: [
          Icon(Icons.info_outline_rounded, color: scheme.onPrimaryContainer),
          Expanded(child: Text(text, style: TextStyle(color: scheme.onPrimaryContainer, fontWeight: FontWeight.w600))),
        ]),
      ),
    );
  }
}

/// Recurring entries that wait for an answer.
class _ForYou extends ConsumerWidget {
  const _ForYou();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final waiting = ref.watch(recurringProvider).value?.fold<int>(0, (n, r) => n + r.waiting.length) ?? 0;
    if (waiting == 0 || !ref.watch(entityProvider).canPost) return const SizedBox.shrink();
    return _Waits(Icons.event_repeat_rounded, waiting == 1 ? '1 recurring entry is waiting for you' : '$waiting recurring entries are waiting for you', const RecurringPage());
  }
}

/// Receipts shared from other apps that haven't been recorded yet.
class _Receipts extends ConsumerWidget {
  const _Receipts();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final waiting = ref.watch(waitingProvider).value?.length ?? 0;
    if (waiting == 0 || !ref.watch(entityProvider).canPost) return const SizedBox.shrink();
    return _Waits(Icons.receipt_long_rounded, waiting == 1 ? '1 receipt to check' : '$waiting receipts to check', const WaitingPage());
  }
}

/// Something that waits for the person, and the page to deal with it.
class _Waits extends StatelessWidget {
  const _Waits(this.icon, this.text, this.page);
  final IconData icon;
  final String text;
  final Widget page;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      child: Enter(
        child: Springy(
          depth: 0.97, onTap: () => openPage<void>(context, page),
          child: Container(
            padding: const EdgeInsets.fromLTRB(16, 14, 12, 14), decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(22)),
            child: Row(spacing: 12, children: [
              Icon(icon, color: scheme.onPrimaryContainer),
              Expanded(child: Text(text, style: TextStyle(color: scheme.onPrimaryContainer, fontWeight: FontWeight.w600))),
              Icon(Icons.chevron_right_rounded, color: scheme.onPrimaryContainer),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Where the money is right now, and a way to add another place.
class _Accounts extends ConsumerWidget {
  const _Accounts();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final all = (ref.watch(accountsProvider).value ?? const <Account>[]).where((a) => a.isWallet && a.subtype != 'tax_payable' && !a.archived).toList();
    if (all.isEmpty) return const SizedBox.shrink();
    final can = ref.watch(entityProvider).canPost;
    void open() => openPage<void>(context, const AccountsPage());
    return Section(
      title: 'Your accounts', order: 1, action: TextButton(onPressed: open, child: const Text('See all')),
      children: [
        for (final a in all.take(4))
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: CategoryIcon(a.icon, a.color, fallback: walletIcon(a)), title: Text(a.name, maxLines: 1, overflow: TextOverflow.ellipsis),
            trailing: AtEnd(child: Text(money(a.balanceMinor.value, a.currency.value), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()]))), onTap: open,
          ),
        if (can) ListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 16), leading: const CategoryIcon(null, null, fallback: Icons.add_rounded), title: const Text('Add a bank, card or wallet'), onTap: () => openSheet<void>(context, (_) => const AccountForm())),
      ],
    );
  }
}

/// The half year that ends with the month shown.
class _Months extends ConsumerWidget {
  const _Months(this.month);
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final report = ref.watch(incomeReportProvider((from: '${addMonths(month, -5)}-01', to: monthRange(month).to))).value;
    if (report == null) return const SizedBox.shrink();
    List<int> values(List<SignedMinor> list) => [for (final v in list) v.value];
    final (income, spending) = (values(report.income.months), values(report.spending.months));
    // One month alone has nothing to compare with.
    if ([for (final (i, v) in income.indexed) if (v != 0 || spending[i] != 0) i].length < 2) return const SizedBox.shrink();
    return Section(
      title: 'Last 6 months', order: 3, padded: true, action: TextButton(onPressed: () => openPage<void>(context, const ReportsPage()), child: const Text('Reports')),
      children: [IncomeChart(months: [for (final m in report.months) m.value], income: income, spending: spending, currency: entity.currency, business: entity.isBusiness)],
    );
  }
}

/// Each category fills its row as far as its share of the largest one.
class _Categories extends ConsumerWidget {
  const _Categories(this.summary);
  final Summary summary;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final accounts = ref.watch(accountByIdProvider);
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final light = Theme.of(context).brightness == Brightness.light;
    final spending = summary.categories.where((c) => c.type == SummaryCategoriesItemType.expense && c.amountMinor.value > 0).toList();
    final shown = spending.take(6);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const _Heading('Where it went'),
      if (spending.isEmpty) _Nothing(entity.isBusiness ? 'No expenses this month' : 'No spending this month'),
      for (final (i, c) in shown.indexed)
        Padding(
          key: ValueKey(c.accountId.value),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Springy(
            depth: 0.97, onTap: () {
              final range = monthRange(summary.from.substring(0, 7));
              openPage<void>(context, TransactionsPage(accounts[c.accountId.value]?.name ?? '', (q: null, kind: null, account: c.accountId.value, from: range.from, to: range.to)));
            },
            child: ClipRRect(borderRadius: BorderRadius.circular(20), child: Stack(children: [
              Positioned.fill(child: ColoredBox(color: scheme.surfaceContainerHighest)),
              Positioned.fill(
                child: TweenAnimationBuilder<double>(
                  tween: Tween(begin: 0, end: max(c.amountMinor.value / shown.first.amountMinor.value, 0.03)),
                  duration: still(context) ? Duration.zero : Duration(milliseconds: 800 + 110 * i), curve: settle,
                  builder: (_, value, child) => FractionallySizedBox(alignment: Alignment.centerLeft, widthFactor: value, child: child),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: (colorOf(accounts[c.accountId.value]?.color) ?? scheme.primary).withValues(alpha: light ? 0.28 : 0.42),
                      borderRadius: BorderRadius.circular(20),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 7, 18, 7),
                child: Row(spacing: 10, children: [
                  CategoryIcon(accounts[c.accountId.value]?.icon ?? '•', null, bare: true),
                  Expanded(child: Text(accounts[c.accountId.value]?.name ?? '', style: text.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis)),
                  AtEnd(child: Rolling(money(c.amountMinor.value, entity.currency), style: text.titleMedium)),
                ]),
              ),
            ])),
          ),
        ),
      if (spending.length > shown.length) _Nothing('and ${spending.length - shown.length} smaller'),
    ]);
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(20, 24, 20, 8),
    child: Semantics(header: true, child: Text(text, style: Theme.of(context).textTheme.titleLarge)),
  );
}

class _Nothing extends StatelessWidget {
  const _Nothing(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
    child: Text(text, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
  );
}
