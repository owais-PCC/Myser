import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../charts.dart';
import '../data.dart';
import '../dates.dart';
import '../documents.dart';
import '../forms.dart';
import '../money.dart';
import '../theme.dart';
import '../widgets.dart';
import 'documents.dart';
import 'transactions.dart';

const _personal = {'income': 'Income and spending', 'worth': 'Net worth', 'deductible': 'Tax-deductible'};
const _business = {'income': 'Profit and loss', 'sheet': 'Balance sheet', 'invoice': 'Owed by customers', 'bill': 'Owed to vendors', 'tax': 'Tax', 'deductible': 'Tax-deductible', 'trial': 'Trial balance'};

/// These show one day instead of a period.
const _onDay = {'sheet', 'invoice', 'bill', 'trial'};

/// The figures come from the server as they are (ADR-023, ADR-027).
class ReportsPage extends ConsumerStatefulWidget {
  const ReportsPage({super.key, this.view = 'income'});
  final String view;

  @override
  ConsumerState<ReportsPage> createState() => _ReportsPageState();
}

class _ReportsPageState extends ConsumerState<ReportsPage> {
  late String _view = widget.view;
  String? _period;
  Range? _own;
  String _date = today();

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final scheme = Theme.of(context).colorScheme;
    final views = entity.isBusiness ? _business : _personal;
    final choices = periods(today(), entity.fiscalYearStartMonth);
    final period = choices.firstWhere((p) => p.key == (_period ?? (switch (_view) { 'tax' => '3-months', 'deductible' => 'year', _ => '6-months' })));
    final range = _own ?? (from: period.from, to: period.to);
    return SubPage(
      title: 'Reports',
      child: ListView(padding: const EdgeInsets.only(bottom: 40), children: [
        SizedBox(
          height: 52,
          child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
            for (final MapEntry(key: view, value: label) in views.entries)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: Builder(builder: (chip) => ChoiceChip(
                  label: Text(label), selected: view == _view, showCheckmark: false, onSelected: (_) {
                    setState(() => _view = view);
                    // Shows that there is more on either side.
                    Scrollable.ensureVisible(chip, alignment: 0.5, duration: const Duration(milliseconds: 300), curve: Curves.easeOutCubic);
                  },
                  labelStyle: TextStyle(color: view == _view ? scheme.surface : scheme.onSurface), color: WidgetStatePropertyAll(scheme.onSurface.withValues(alpha: view == _view ? 1 : 0.07)),
                )),
              ),
          ]),
        ),
        Narrow(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: _onDay.contains(_view)
                ? DateBox('At the end of', _date, onChanged: (d) => setState(() => _date = d))
                : Opens('Period', _own == null ? period.label : '${showDate(range.from)} – ${showDate(range.to)}', onTap: () async {
                    final chosen = await choose(context, 'Period', [for (final p in choices) option(p.key, p.label, detail: '${showDate(p.from)} – ${showDate(p.to)}'), option('own', 'Other dates')], selected: _own == null ? period.key : 'own');
                    if (chosen == null || !context.mounted) return;
                    if (chosen.value != 'own') {
                      return setState(() {
                        _period = chosen.value;
                        _own = null;
                      });
                    }
                    final now = DateTime.now();
                    final dates = await showDateRangePicker(context: context, firstDate: DateTime(now.year - 10), lastDate: DateTime(now.year + 1, 12, 31), initialDateRange: DateTimeRange(start: parseDate(range.from), end: parseDate(range.to)));
                    if (dates != null) setState(() => _own = (from: isoDate(dates.start), to: isoDate(dates.end)));
                  }),
          ),
        ),
        Narrow(
          child: KeyedSubtree(
            key: ValueKey((_view, range, _date)),
            child: switch (_view) {
              'worth' => _Worth(range), 'sheet' => _Sheet(_date), 'trial' => _Trial(_date), 'tax' => _Tax(range), //
              'invoice' || 'bill' => _Aged(sales: _view == 'invoice', date: _date), 'deductible' => _Income(range, only: true), _ => _Income(range),
            },
          ),
        ),
      ]),
    );
  }
}

class _Note extends StatelessWidget {
  const _Note(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(20, 14, 20, 0), child: Text(text, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)));
}

class _Income extends ConsumerWidget {
  const _Income(this.range, {this.only = false});
  final Range range;

  /// Just the part that can be deducted from taxable income.
  final bool only;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final accounts = ref.watch(accountByIdProvider);
    final business = entity.isBusiness;
    String show(SignedMinor m) => money(m.value, entity.currency);
    return Loaded(ref.watch(incomeReportProvider(range)), retry: () => ref.invalidate(incomeReportProvider(range)), builder: (r) {
      List<int> values(List<SignedMinor> list) => [for (final v in list) v.value];
      final wide = r.months.length > 1 && r.months.length <= 24;
      Widget part(String title, ReportSection s, int order) => Section(title: title, order: order, children: [
        if (s.categories.isEmpty) const Line('Nothing in this period', '', quiet: true),
        for (final c in s.categories)
          Line(
            accounts[c.accountId.value]?.name ?? '', show(c.totalMinor), second: 'before ${show(c.previousMinor)}',
            // A business also has invoices and bills, which the list of transactions doesn't show.
            onTap: business ? null : () => openPage<void>(context, TransactionsPage(accounts[c.accountId.value]?.name ?? '', (q: null, kind: null, account: c.accountId.value, from: range.from, to: range.to))),
          ),
        const Divider(indent: 20, endIndent: 20),
        Line('Total ${title.toLowerCase()}', show(s.totalMinor), second: 'before ${show(s.previousMinor)}', strong: true),
      ]);
      if (only) {
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          part(business ? 'Expenses' : 'Spending', r.deductible, 0),
          _Note(r.deductible.categories.isEmpty
              ? 'Mark the categories you can deduct, such as donations or work expenses, under More, Categories. What you already spent counts too.'
              : 'Whether and how much you can deduct depends on your country’s rules. Check with your accountant.'),
        ]);
      }
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (wide) Section(padded: true, children: [IncomeChart(months: [for (final m in r.months) m.value], income: values(r.income.months), spending: values(r.spending.months), currency: entity.currency, business: business)]),
        Section(title: wide ? null : business ? 'Profit' : 'Saved', children: [Line(business ? 'Profit' : 'Saved', show(r.saved.totalMinor), second: 'before ${show(r.saved.previousMinor)}', strong: true)]).padTop(wide ? 12 : 0),
        part('Income', r.income, 2),
        part(business ? 'Expenses' : 'Spending', r.spending, 4),
        _Note('“Before” is ${showDate(r.previous.from)} to ${showDate(r.previous.to)}.'),
      ]);
    });
  }
}

extension on Widget {
  Widget padTop(double top) => Padding(padding: EdgeInsets.only(top: top), child: this);
}

class _Worth extends ConsumerWidget {
  const _Worth(this.range);
  final Range range;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final accounts = ref.watch(accountByIdProvider);
    final currency = entity.currency;
    return Loaded(ref.watch(netWorthProvider(range)), retry: () => ref.invalidate(netWorthProvider(range)), builder: (r) {
      final last = r.points.lastOrNull;
      if (last == null) return const Nothing('This period hasn’t started yet');
      Widget part(String title, String total, NetWorthAccountsItemType type, int sum, int order) {
        final list = r.accounts.where((a) => a.type == type).toList();
        return list.isEmpty ? const SizedBox.shrink() : Section(title: title, order: order, children: [
          for (final a in list) Line(accounts[a.accountId.value]?.name ?? '', money(a.balances.last.value, currency), second: r.points.length > 1 ? 'was ${money(a.balances.first.value, currency)}' : null),
          const Divider(indent: 20, endIndent: 20),
          Line(total, money(sum, currency), strong: true),
        ]);
      }

      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Section(padded: true, children: [
          MonthChart(months: [for (final p in r.points) p.date.substring(0, 7)], currency: currency, line: true, series: [(label: 'Net worth', color: MoneyColors.of(context).income, values: [for (final p in r.points) p.netWorthMinor.value])]),
        ]),
        part('What you have', 'Total you have', NetWorthAccountsItemType.asset, last.ownedMinor.value, 2),
        part('What you owe', 'Total you owe', NetWorthAccountsItemType.liability, last.owedMinor.value, 4),
        _Note('At the end of ${showDate(last.date)}.${r.points.length > 1 ? ' “Was” is ${showDate(r.points.first.date)}.' : ''}${accounts.values.any((a) => a.currency.value != currency) ? ' Accounts in other currencies count at the $currency value you recorded, not today’s exchange rate.' : ''}'),
      ]);
    });
  }
}

class _Sheet extends ConsumerWidget {
  const _Sheet(this.date);
  final String date;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currency = ref.watch(entityProvider).currency;
    final accounts = ref.watch(accountByIdProvider);
    return Loaded(ref.watch(balanceSheetProvider(date)), retry: () => ref.invalidate(balanceSheetProvider(date)), builder: (r) {
      Widget part(String title, Iterable<(String, int)> rows, int total, int order) => Section(title: title, order: order, children: [
        for (final (name, value) in rows) Line(name, money(value, currency)),
        if (rows.isNotEmpty) const Divider(indent: 20, endIndent: 20),
        Line('Total ${title.toLowerCase()}', money(total, currency), strong: true),
      ]);
      String name(Id id) => accounts[id.value]?.name ?? '';
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        part('Assets', [for (final a in r.assets.accounts) (name(a.accountId), a.balanceMinor.value)], r.assets.totalMinor.value, 0),
        part('Liabilities', [for (final a in r.liabilities.accounts) (name(a.accountId), a.balanceMinor.value)], r.liabilities.totalMinor.value, 2),
        part('Equity', [
          for (final a in r.equity.accounts) (name(a.accountId), a.balanceMinor.value), ('Profit from earlier years', r.equity.earlierProfitMinor.value), ('Profit since ${showDate(r.yearFrom)}', r.equity.yearProfitMinor.value), //
        ], r.equity.totalMinor.value, 4),
        const _Note('Assets always equal liabilities plus equity.'),
      ]);
    });
  }
}

class _Trial extends ConsumerWidget {
  const _Trial(this.date);
  final String date;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currency = ref.watch(entityProvider).currency;
    final accounts = ref.watch(accountByIdProvider);
    final quiet = TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant);
    const figures = TextStyle(fontFeatures: [FontFeature.tabularFigures()]);
    return Loaded(ref.watch(trialBalanceProvider(date)), retry: () => ref.invalidate(trialBalanceProvider(date)), builder: (r) {
      final e = r.earlierProfit;
      final rows = [
        for (final a in r.accounts) (accounts[a.accountId.value]?.name ?? '', a.debitMinor.value, a.creditMinor.value), //
        if (e.debitMinor.value != 0 || e.creditMinor.value != 0) ('Profit from earlier years', e.debitMinor.value, e.creditMinor.value),
      ];
      if (rows.isEmpty) return const Nothing('Nothing recorded by this date');
      TableRow row(String name, String debit, String credit, {TextStyle? style}) => TableRow(children: [
        for (final (i, v) in [name, debit, credit].indexed) Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(v, textAlign: i == 0 ? null : TextAlign.end, style: figures.merge(style))),
      ]);
      String show(int v) => v == 0 ? '' : money(v, currency);
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Section(padded: true, children: [
          Table(
            columnWidths: const {0: FlexColumnWidth(1.3), 1: FlexColumnWidth(), 2: FlexColumnWidth()},
            children: [
              row('Account', 'Debit', 'Credit', style: quiet), for (final (name, debit, credit) in rows) row(name, show(debit), show(credit)), //
              row('Total', money(r.debitMinor.value, currency), money(r.creditMinor.value, currency), style: const TextStyle(fontWeight: FontWeight.w600)),
            ],
          ),
        ]),
        _Note('Income and expenses count from ${showDate(r.yearFrom)}, when the financial year started.'),
      ]);
    });
  }
}

class _Tax extends ConsumerWidget {
  const _Tax(this.range);
  final Range range;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currency = ref.watch(entityProvider).currency;
    return Loaded(ref.watch(taxReportProvider(range)), retry: () => ref.invalidate(taxReportProvider(range)), builder: (r) {
      String name(String name, int ppm) => ppm > 0 && !name.contains('%') ? '$name (${percent(ppm)})' : name;
      Widget part(String title, String total, List<(String, int, int)> rates, int net, int tax, int order) => Section(title: title, order: order, children: [
        for (final (label, net, tax) in rates) Line(label, money(tax, currency), second: 'on ${money(net, currency)}'),
        if (rates.isNotEmpty) const Divider(indent: 20, endIndent: 20),
        Line(total, money(tax, currency), second: 'on ${money(net, currency)}', strong: true),
      ]);
      final pay = r.toPayMinor.value;
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Section(children: [Line(pay < 0 ? 'Refund due to you' : 'To pay', money(pay.abs(), currency), strong: true)]),
        part('Sales', 'Tax you charged', [for (final x in r.sales.rates) (name(x.name, x.ratePpm), x.netMinor.value, x.taxMinor.value)], r.sales.netMinor.value, r.sales.taxMinor.value, 2),
        part('Purchases', 'Tax you paid', [for (final x in r.purchases.rates) (name(x.name, x.ratePpm), x.netMinor.value, x.taxMinor.value)], r.purchases.netMinor.value, r.purchases.taxMinor.value, 4),
        const _Note('Counts invoices, bills and credits by their date, paid or not. Lines without a tax rate, and expenses added as plain transactions, aren’t included. Check with your accountant before you file.'),
      ]);
    });
  }
}

const _buckets = ['Not due yet', '1–30 days late', '31–60 days late', '61–90 days late', 'Over 90 days late'];

class _Aged extends ConsumerWidget {
  const _Aged({required this.sales, required this.date});
  final bool sales;
  final String date;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currency = ref.watch(entityProvider).currency;
    final provider = agedProvider((sales: sales, date: date));
    return Loaded(ref.watch(provider), retry: () => ref.invalidate(provider), builder: (r) {
      if (r.contacts.isEmpty) return const Nothing('Nothing was unpaid', icon: Icons.task_alt_rounded);
      List<Widget> lines(List<SignedMinor> buckets, int credit) => [
        for (final (i, b) in buckets.indexed) if (b.value != 0) Line(_buckets[i], money(b.value, currency), quiet: true, padding: const EdgeInsets.fromLTRB(20, 2, 20, 2)), //
        if (credit > 0) Line('Unused credit', money(-credit, currency), quiet: true, padding: const EdgeInsets.fromLTRB(20, 2, 20, 2)),
      ];
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Section(children: [Line('Total', money(r.totalMinor.value, currency), strong: true), ...lines(r.buckets, r.creditMinor.value), const SizedBox(height: 6)]),
        for (final (i, c) in r.contacts.indexed)
          Section(order: i + 1, children: [
            Line(c.name, money(c.totalMinor.value, currency), strong: true, onTap: () => openPage<void>(context, DocumentsPage(title: c.name, type: sales ? DocumentType.invoice : DocumentType.bill, contact: c.contactId.value))),
            ...lines(c.buckets, c.creditMinor.value), const SizedBox(height: 6),
          ]).padTop(10),
      ]);
    });
  }
}
