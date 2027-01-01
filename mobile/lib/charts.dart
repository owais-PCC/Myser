// Charts that draw themselves in. Touching one shows the exact figures of that month (ADR-030, ADR-031).
import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'dates.dart';
import 'money.dart';
import 'motion.dart';
import 'theme.dart';

/// Four or five round steps that cover the values and zero. Same as web/src/lib/scale.ts.
class Scale {
  Scale(Iterable<int> values, int unit) {
    final low = values.fold(0, min);
    final high = values.fold(0, max);
    final target = max((high - low) / unit / 4, 1.0);
    final power = pow(10, (log(target) / ln10 + 1e-9).floor());
    step = ([1, 2, 2.5, 5, 10].map((n) => n * power).firstWhere((n) => n >= target - 1e-9 && n == n.roundToDouble()) * unit).round();
    first = (low / step).floor();
    last = max((high / step).ceil(), first + 1);
  }
  late final int step, first, last;
  List<int> get ticks => [for (var i = first; i <= last; i++) i * step];

  /// From 0 at the bottom to 1 at the top.
  double at(num value) => (value / step - first) / (last - first);
}

typedef Series = ({String label, Color color, List<int> values});

/// Bars or lines for a few months. The figures above it are those of the month that was touched, at first the last one.
class MonthChart extends StatefulWidget {
  const MonthChart({super.key, required this.months, required this.series, required this.currency, this.line = false});

  /// YYYY-MM, oldest first.
  final List<String> months;
  final List<Series> series;
  final String currency;
  final bool line;

  @override
  State<MonthChart> createState() => _MonthChartState();
}

class _MonthChartState extends State<MonthChart> {
  int? _chosen;

  void _touch(double x, double width) {
    final n = widget.months.length;
    final i = ((x - _Plot.left) / (width - _Plot.left) * n).floor().clamp(0, n - 1);
    if (i == _chosen) return;
    unawaited(HapticFeedback.selectionClick());
    setState(() => _chosen = i);
  }

  @override
  Widget build(BuildContext context) {
    final MonthChart(:months, :series, :currency) = widget;
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final at = min(_chosen ?? months.length - 1, months.length - 1);
    final scale = Scale(series.expand((s) => s.values), pow(10, decimalsOf(currency)).toInt());
    final figures = const [FontFeature.tabularFigures()];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Semantics(
        // Every month in words, for someone who can't see the bars.
        label: [for (final (i, m) in months.indexed) '${showMonth(m)}: ${[for (final s in series) '${s.label.toLowerCase()} ${money(s.values[i], currency)}'].join(', ')}'].join('. '),
        child: ExcludeSemantics(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(showMonth(months[at]), style: text.bodyMedium?.copyWith(color: scheme.onSurfaceVariant)),
            const SizedBox(height: 4),
            Wrap(spacing: 20, runSpacing: 6, children: [
              for (final s in series)
                Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Container(width: 10, height: 10, decoration: BoxDecoration(color: s.color, borderRadius: BorderRadius.circular(3))),
                  Text(s.label, style: text.bodyMedium),
                  Rolling(money(s.values[at], currency), style: text.titleMedium?.copyWith(fontWeight: FontWeight.w600)),
                ]),
            ]),
            const SizedBox(height: 16),
            LayoutBuilder(
              builder: (context, box) => GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTapDown: (d) => _touch(d.localPosition.dx, box.maxWidth),
                onHorizontalDragStart: (d) => _touch(d.localPosition.dx, box.maxWidth),
                onHorizontalDragUpdate: (d) => _touch(d.localPosition.dx, box.maxWidth),
                child: TweenAnimationBuilder<double>(
                  tween: Tween(begin: 0, end: 1), duration: still(context) ? Duration.zero : const Duration(milliseconds: 1100), curve: Curves.linear,
                  builder: (_, grown, _) => CustomPaint(
                    size: Size(box.maxWidth, 176),
                    painter: _Plot(
                      months: months, series: series, scale: scale, currency: currency, chosen: at, grown: grown, line: widget.line,
                      ink: scheme.onSurface, quiet: text.labelSmall!.copyWith(color: scheme.onSurfaceVariant, fontFeatures: figures), grid: scheme.outlineVariant, paper: scheme.surfaceContainerHighest,
                    ),
                  ),
                ),
              ),
            ),
          ]),
        ),
      ),
    ]);
  }
}

class _Plot extends CustomPainter {
  _Plot({required this.months, required this.series, required this.scale, required this.currency, required this.chosen, required this.grown, required this.line, required this.ink, required this.quiet, required this.grid, required this.paper});
  final List<String> months;
  final List<Series> series;
  final Scale scale;
  final String currency;
  final int chosen;
  final double grown;
  final bool line;
  final Color ink, grid, paper;
  final TextStyle quiet;
  static const left = 44.0;

  @override
  void paint(Canvas canvas, Size size) {
    final bottom = size.height - 22;
    const top = 6.0;
    double y(num value) => bottom - scale.at(value) * (bottom - top);
    final slot = (size.width - left) / months.length;
    TextPainter label(String s, TextStyle style) => TextPainter(text: TextSpan(text: s, style: style), textDirection: TextDirection.ltr)..layout();

    for (final tick in scale.ticks) {
      canvas.drawLine(Offset(left, y(tick)), Offset(size.width, y(tick)), Paint()..color = tick == 0 ? ink.withValues(alpha: 0.35) : grid..strokeWidth = 1);
      final t = label(shortMoney(tick, currency), quiet);
      t.paint(canvas, Offset(left - 8 - t.width, y(tick) - t.height / 2));
    }
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTRB(left + slot * chosen + 1, 0, left + slot * (chosen + 1) - 1, size.height), const Radius.circular(12)), Paint()..color = ink.withValues(alpha: 0.06));

    // Every month has room for its name up to half a year. With more, every second or third one.
    final every = (months.length / 7).ceil();
    for (var i = 0; i < months.length; i++) {
      if ((months.length - 1 - i) % every != 0) continue;
      final t = label(showShortMonth(months[i]), i == chosen ? quiet.copyWith(color: ink, fontWeight: FontWeight.w600) : quiet);
      t.paint(canvas, Offset(left + slot * (i + 0.5) - t.width / 2, bottom + 6));
    }
    line ? _lines(canvas, slot, y) : _bars(canvas, slot, y);
  }

  void _bars(Canvas canvas, double slot, double Function(num) y) {
    final width = min(slot * 0.32, 18.0);
    for (var i = 0; i < months.length; i++) {
      // One after the other, from the left.
      final part = Interval(0.5 * i / months.length, 0.5 + 0.5 * i / months.length, curve: settle).transform(grown);
      for (final (k, s) in series.indexed) {
        final x = left + slot * (i + 0.5) + (k - series.length / 2) * (width + 2) + 1;
        final value = s.values[i] * part;
        if (s.values[i] == 0) continue;
        final end = value >= 0 ? min(y(value), y(0) - 1.5) : max(y(value), y(0) + 1.5);
        const round = Radius.circular(4);
        final bar = Rect.fromLTRB(x, min(end, y(0)), x + width, max(end, y(0)));
        // More refunded than spent gives a bar below zero.
        canvas.drawRRect(value >= 0 ? RRect.fromRectAndCorners(bar, topLeft: round, topRight: round) : RRect.fromRectAndCorners(bar, bottomLeft: round, bottomRight: round), Paint()..color = s.color);
      }
    }
  }

  void _lines(Canvas canvas, double slot, double Function(num) y) {
    for (final s in series) {
      Offset point(int i) => Offset(left + slot * (i + 0.5), y(s.values[i]));
      final path = Path()..moveTo(point(0).dx, point(0).dy);
      for (var i = 1; i < months.length; i++) {
        path.lineTo(point(i).dx, point(i).dy);
      }
      if (months.length > 1) {
        final metric = path.computeMetrics().first;
        final drawn = metric.length * Curves.easeInOutCubic.transform(grown);
        final shown = metric.extractPath(0, drawn);
        final tip = metric.getTangentForOffset(drawn)?.position ?? point(0);
        final area = Path.from(shown)..lineTo(tip.dx, y(0))..lineTo(point(0).dx, y(0))..close();
        canvas
          ..drawPath(area, Paint()..color = s.color.withValues(alpha: 0.13))
          ..drawPath(shown, Paint()..color = s.color..style = PaintingStyle.stroke..strokeWidth = 2.5..strokeJoin = StrokeJoin.round..strokeCap = StrokeCap.round);
      }
      canvas
        ..drawCircle(point(chosen), 7, Paint()..color = paper)
        ..drawCircle(point(chosen), 5, Paint()..color = s.color);
    }
  }

  @override
  bool shouldRepaint(_Plot old) => old.grown != grown || old.chosen != chosen || old.series != series || old.ink != ink;
}

/// Income beside spending.
class IncomeChart extends StatelessWidget {
  const IncomeChart({super.key, required this.months, required this.income, required this.spending, required this.currency, required this.business});
  final List<String> months;
  final List<int> income, spending;
  final String currency;
  final bool business;

  @override
  Widget build(BuildContext context) {
    final colors = MoneyColors.of(context);
    return MonthChart(months: months, currency: currency, series: [(label: 'Income', color: colors.income, values: income), (label: business ? 'Expenses' : 'Spending', color: colors.spending, values: spending)]);
  }
}

/// How much of a limit is used. The words next to it say the same.
class Meter extends StatelessWidget {
  const Meter({super.key, required this.used, required this.limit, this.color, this.track, this.height = 10});
  final int used, limit;
  final Color? color, track;
  final double height;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final over = used > limit;
    final part = over ? 1.0 : limit <= 0 ? 0.0 : (used / limit).clamp(0.0, 1.0);
    return ExcludeSemantics(
      child: Container(
        height: height, clipBehavior: Clip.antiAlias, alignment: Alignment.centerLeft, decoration: BoxDecoration(color: track ?? scheme.onSurface.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(height / 2)),
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: part), duration: still(context) ? Duration.zero : const Duration(milliseconds: 900), curve: settle,
          builder: (_, value, _) => FractionallySizedBox(widthFactor: value, heightFactor: 1, child: DecoratedBox(decoration: BoxDecoration(color: over ? scheme.error : color ?? scheme.primary, borderRadius: BorderRadius.circular(height / 2)))),
        ),
      ),
    );
  }
}
