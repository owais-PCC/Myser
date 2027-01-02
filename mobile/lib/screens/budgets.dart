import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' as api show Month;
import '../api/myser_api.dart' hide Problem, Month;
import '../charts.dart';
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../widgets.dart';
import 'transactions.dart';

/// A limit on everything, and on single categories, for one month. The server decides what counts (ADR-022).
class BudgetsView extends ConsumerStatefulWidget {
  const BudgetsView({super.key, this.tab = true});

  /// As a tab it has its own title and makes room for the dock.
  final bool tab;

  @override
  ConsumerState<BudgetsView> createState() => _BudgetsViewState();
}

class _BudgetsViewState extends ConsumerState<BudgetsView> {
  String _month = today().substring(0, 7);

  void _move(int by) {
    unawaited(HapticFeedback.selectionClick());
    setState(() => _month = addMonths(_month, by));
  }

  Future<void> _edit({required String title, String? category, int? amount, List<Account>? from}) =>
      openSheet(context, (_) => _BudgetSheet(title: title, month: _month, category: category, amount: amount, from: from));

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final currency = entity.currency;
    final accounts = ref.watch(accountByIdProvider);
    final text = Theme.of(context).textTheme;
    final quiet = Theme.of(context).colorScheme.onSurfaceVariant;
    final last = addMonths(today().substring(0, 7), 12);
    final can = entity.canPost;
    String left(int remaining) => '${money(remaining.abs(), currency)} ${remaining < 0 ? 'over' : 'left'}';

    return RefreshIndicator(
      onRefresh: () async {
        refreshBooks(ref.invalidate);
        await ref.read(budgetsProvider(_month).future).then((_) {}, onError: (_) {});
      },
      child: ListView(
        padding: EdgeInsets.only(top: widget.tab ? MediaQuery.paddingOf(context).top : 0, bottom: dockSpace(context)), physics: const AlwaysScrollableScrollPhysics(),
        children: [
          if (widget.tab) const TabTitle('Budgets'),
          Narrow(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 4, 12, 4),
              child: Row(children: [
                Expanded(child: Text(showMonth(_month), style: text.titleMedium)),
                IconButton(onPressed: () => _move(-1), icon: const Icon(Icons.chevron_left_rounded), tooltip: 'Previous month'),
                IconButton(onPressed: _month.compareTo(last) < 0 ? () => _move(1) : null, icon: const Icon(Icons.chevron_right_rounded), tooltip: 'Next month'),
              ]),
            ),
          ),
          Narrow(
            child: Loaded(ref.watch(budgetsProvider(_month)), retry: () => ref.invalidate(budgetsProvider(_month)), builder: (b) {
              final taken = {for (final c in b.categories) c.accountId.value};
              final free = accounts.values.where((a) => a.isCategory(AccountType.expense) && !a.archived && !taken.contains(a.id.value)).toList();
              return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Section(padded: true, children: [
                  if (b.overall case final o?) ...[
                    Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 6, children: [
                          Text('Monthly limit', style: text.titleSmall),
                          FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Rolling(left(o.remainingMinor.value), style: text.headlineMedium?.copyWith(color: o.remainingMinor.value < 0 ? Theme.of(context).colorScheme.error : null))),
                          Text('${money(o.spentMinor.value, currency)} spent of ${money(o.budgetMinor, currency)}', style: TextStyle(color: quiet)),
                          if (can) TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => _edit(title: 'Monthly limit', amount: o.budgetMinor), child: const Text('Change limit')),
                        ]),
                      ),
                      _Ring(used: o.spentMinor.value, limit: o.budgetMinor),
                    ]),
                  ] else ...[
                    Text('Monthly limit', style: text.titleSmall),
                    const SizedBox(height: 6),
                    Text('No limit on all your spending together. You have spent ${money(b.spendingMinor.value, currency)} in ${showMonth(_month)}.', style: TextStyle(color: quiet)),
                    if (can) ...[const SizedBox(height: 14), FilledButton(onPressed: () => _edit(title: 'Monthly limit'), child: const Text('Set a limit'))],
                  ],
                ]),
                Section(
                  title: 'By category', order: 2,
                  action: can && free.isNotEmpty ? TextButton.icon(onPressed: () => _edit(title: 'Add budget', from: free), icon: const Icon(Icons.add_rounded, size: 18), label: const Text('Add budget')) : null,
                  children: [
                    if (b.categories.isEmpty) const Nothing('No category budgets', text: 'Set one for anything you want to keep an eye on. You don’t need one for every category.', icon: Icons.savings_outlined),
                    for (final c in b.categories)
                      InkWell(
                        onTap: () async {
                          final range = monthRange(_month);
                          final a = accounts[c.accountId.value];
                          void list() => openPage<void>(context, TransactionsPage(a?.name ?? '', (q: null, kind: null, account: c.accountId.value, from: range.from, to: range.to)));
                          if (!can) return list();
                          final what = await choose(context, a?.name ?? '', [option('list', 'See what was spent', leading: const Icon(Icons.list_rounded)), option('edit', 'Change budget', leading: const Icon(Icons.edit_outlined))]);
                          if (what?.value == 'list') list();
                          if (what?.value == 'edit' && mounted) unawaited(_edit(title: 'Budget: ${a?.name ?? ''}', category: c.accountId.value, amount: c.budgetMinor));
                        },
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(16, 10, 20, 10),
                          child: Row(spacing: 12, children: [
                            CategoryIcon(accounts[c.accountId.value]?.icon, accounts[c.accountId.value]?.color),
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 6, children: [
                                Wrap(alignment: WrapAlignment.spaceBetween, spacing: 8, children: [
                                  Text(accounts[c.accountId.value]?.name ?? '', style: text.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                                  Text(left(c.remainingMinor.value), style: text.titleSmall?.copyWith(color: c.remainingMinor.value < 0 ? Theme.of(context).colorScheme.error : null, fontFeatures: const [FontFeature.tabularFigures()])),
                                ]),
                                Meter(used: c.spentMinor.value, limit: c.budgetMinor, color: colorOf(accounts[c.accountId.value]?.color)),
                                Text('${money(c.spentMinor.value, currency)} of ${money(c.budgetMinor, currency)}', style: text.bodySmall?.copyWith(color: quiet)),
                              ]),
                            ),
                          ]),
                        ),
                      ),
                    if (b.categories.isNotEmpty) ...[
                      const Divider(indent: 20, endIndent: 20),
                      Line('All category budgets', money(b.categoriesBudgetMinor, currency), quiet: true),
                      Line('Spent in other categories', money(b.unbudgetedSpendingMinor.value, currency), quiet: true),
                    ],
                  ],
                ),
              ]);
            }),
          ),
        ],
      ),
    );
  }
}

/// The limit as a ring that fills up.
class _Ring extends StatelessWidget {
  const _Ring({required this.used, required this.limit});
  final int used, limit;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final share = limit <= 0 ? (used > 0 ? 1.0 : 0.0) : max(used / limit, 0.0);
    return ExcludeSemantics(
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: share), duration: still(context) ? Duration.zero : const Duration(milliseconds: 1200), curve: settle,
        builder: (_, value, _) => CustomPaint(
          size: const Size.square(92), painter: _RingPainter(min(value, 1), share > 1 ? scheme.error : scheme.primary, scheme.onSurface.withValues(alpha: 0.1)),
          child: SizedBox.square(dimension: 92, child: Center(child: Text('${min(value * 100, 999).round()}%', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600), textScaler: TextScaler.noScaling))),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter(this.part, this.color, this.track);
  final double part;
  final Color color, track;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..style = PaintingStyle.stroke..strokeWidth = 10..strokeCap = StrokeCap.round;
    final box = (Offset.zero & size).deflate(5);
    canvas.drawArc(box, 0, 2 * pi, false, paint..color = track);
    if (part > 0) canvas.drawArc(box, -pi / 2, 2 * pi * part, false, paint..color = color);
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.part != part || old.color != color;
}

class _BudgetSheet extends ConsumerStatefulWidget {
  const _BudgetSheet({required this.title, required this.month, this.category, this.amount, this.from});
  final String title, month;
  final String? category;
  final int? amount;

  /// The categories to choose from, when it isn't decided yet.
  final List<Account>? from;

  @override
  ConsumerState<_BudgetSheet> createState() => _BudgetSheetState();
}

class _BudgetSheetState extends ConsumerState<_BudgetSheet> with Working {
  late final _amount = TextEditingController(text: widget.amount == null ? '' : toText(widget.amount!, ref.read(entityProvider).currency));
  late String? _category = widget.category;
  bool _checked = false;

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  Future<void> _save(int? minor) async {
    final ok = await work(() => ref.read(apiProvider).budgets.setBudget(entityId: ref.read(entityProvider).id, body: BudgetInput(month: api.Month(widget.month), accountId: _category, amountMinor: minor)));
    if (ok && mounted) done(minor == null ? 'Budget removed' : 'Budget saved');
  }

  @override
  Widget build(BuildContext context) {
    final currency = ref.watch(entityProvider).currency;
    final minor = parseMinor(_amount.text, currency);
    final noCategory = widget.from != null && _category == null;
    return Sheet(title: widget.title, children: [
      if (widget.from case final from?)
        Chooser('Category', options: accountOptions(from), value: _category, onChanged: (c) => setState(() => _category = c), error: _checked && noCategory ? 'Choose a category' : null),
      TextBox('Amount per month ($currency)', _amount, type: number, max: 20, focus: widget.from == null, onChanged: (_) => setState(() {}), error: _checked && minor == null ? 'Enter an amount' : null, help: 'Applies from ${showMonth(widget.month)} until you change it. Earlier months stay as they are.'),
      Failure(error),
      BusyButton(busy: busy, child: const Text('Save'), onPressed: () {
        setState(() => _checked = true);
        if (minor != null && !noCategory) unawaited(_save(minor));
      }),
      if (widget.amount != null) TextButton(onPressed: busy ? null : () => _save(null), child: Text('Remove from ${showMonth(widget.month)}')),
    ]);
  }
}
