// Pieces used on several screens.
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Page;
import 'package:url_launcher/url_launcher.dart';

import 'api/myser_api.dart' hide Problem;
import 'connection.dart';
import 'data.dart';
import 'dates.dart';
import 'money.dart';
import 'forms.dart';
import 'motion.dart';
import 'screens/details.dart';
import 'theme.dart';

class LoadError extends StatelessWidget {
  const LoadError(this.error, {super.key, required this.retry});
  final Object error;
  final VoidCallback retry;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(24),
    child: Column(mainAxisSize: MainAxisSize.min, spacing: 12, children: [
      Text(Problem.of(error).message, textAlign: TextAlign.center),
      OutlinedButton(onPressed: retry, child: const Text('Try again')),
    ]),
  );
}

/// Shows what is loaded, also while it loads again. Until then breathing blocks, or what went wrong.
class Loaded<T> extends StatelessWidget {
  const Loaded(this.value, {super.key, required this.retry, required this.builder});
  final AsyncValue<T> value;
  final VoidCallback retry;
  final Widget Function(T value) builder;

  @override
  Widget build(BuildContext context) => switch (value) {
    AsyncValue(hasValue: true, :final value) => builder(value as T),
    AsyncValue(:final error?) => LoadError(error, retry: retry),
    _ => const Loading(),
  };
}

/// Keeps text and rows readable on a tablet.
class Narrow extends StatelessWidget {
  const Narrow({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Align(alignment: Alignment.topCenter, heightFactor: 1, child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 600), child: child));
}

/// Room for the dock that floats over the end of each tab.
double dockSpace(BuildContext context) => MediaQuery.paddingOf(context).bottom + 24;

class TabTitle extends StatelessWidget {
  const TabTitle(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Narrow(
    child: Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 4),
      child: Align(alignment: Alignment.centerLeft, child: Semantics(header: true, child: Text(text, style: Theme.of(context).textTheme.headlineLarge))),
    ),
  );
}

class Failure extends StatelessWidget {
  const Failure(this.error, {super.key});
  final Object? error;

  @override
  Widget build(BuildContext context) => error == null
      ? const SizedBox.shrink()
      : Semantics(liveRegion: true, child: Text(Problem.of(error).message, style: TextStyle(color: Theme.of(context).colorScheme.error)));
}

/// Pages of the website that the stores want to be reachable from inside the app.
class LegalLinks extends StatelessWidget {
  const LegalLinks({super.key});

  @override
  Widget build(BuildContext context) => Wrap(alignment: WrapAlignment.center, children: [
    for (final (label, path) in const [('Privacy policy', 'privacy'), ('Terms', 'terms')])
      TextButton(
        style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant),
        onPressed: () => unawaited(launchUrl(Uri.parse('$server/$path'), mode: LaunchMode.externalApplication)),
        child: Text(label),
      ),
  ]);
}

/// A button that shows it is working and can't be pressed twice.
class BusyButton extends StatelessWidget {
  const BusyButton({super.key, required this.busy, required this.onPressed, required this.child});
  final bool busy;
  final VoidCallback? onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) => FilledButton(
    onPressed: busy ? null : onPressed,
    child: busy ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2.5)) : child,
  );
}

/// A category's own colour ("#ff8800"), if it has one.
Color? colorOf(String? hex) {
  final value = hex == null ? null : int.tryParse(hex.replaceFirst('#', ''), radix: 16);
  return value == null ? null : Color(0xff000000 | value);
}

class CategoryIcon extends StatelessWidget {
  const CategoryIcon(this.icon, this.color, {super.key, this.fallback, this.bare = false});
  final bool bare;
  final String? icon;
  final String? color;
  final IconData? fallback;

  @override
  Widget build(BuildContext context) {
    final own = colorOf(color);
    return ExcludeSemantics(
      child: Container(
        width: 44, height: 44, alignment: Alignment.center,
        decoration: BoxDecoration(
          color: bare ? null : own == null ? Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.08) : own.withValues(alpha: 0.18),
          borderRadius: BorderRadius.circular(16),
        ),
        // Always this size: the name next to it grows with the phone's text size.
        child: icon == null && fallback != null ? Icon(fallback, size: 20) : Text(icon ?? '•', style: const TextStyle(fontSize: 20), textScaler: TextScaler.noScaling),
      ),
    );
  }
}

const _payments = {'invoice': 'Invoice payment', 'bill': 'Bill payment', 'credit_note': 'Refund paid', 'vendor_credit': 'Refund received'};

/// How a transaction is described: what it was for and which accounts it touched.
({String what, String where, String? icon, String? color}) describe(Transaction t, Map<String, Account> accounts) {
  String name(String? id) => accounts[id]?.name ?? '';
  final category = accounts[t.splits.firstOrNull?.categoryId.value];
  final (what, icon) = switch (t.kind) {
    TransactionKind.transfer => ('Transfer', '⇄'),
    TransactionKind.payment => (_payments[t.documents.firstOrNull?.type.toJson()] ?? 'Payment', '🧾'),
    _ => ('${category?.name ?? ''}${t.splits.length > 1 ? ' +${t.splits.length - 1}' : ''}', category?.icon),
  };
  final from = name(t.accountId.value);
  return (what: what, where: t.toAccountId == null ? from : '$from → ${name(t.toAccountId)}', icon: icon, color: category?.color);
}

String signed(Transaction t) => '${switch (t.direction) { TransactionDirection.in2 => '+', TransactionDirection.out => '−', _ => '' }}${money(t.totalMinor.value, t.currency.value)}';

/// One transaction in a list. Tapping it shows everything about it.
class TransactionRow extends ConsumerWidget {
  const TransactionRow(this.transaction, {super.key, this.showDate = false});
  final Transaction transaction;
  final bool showDate;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = transaction;
    final d = describe(t, ref.watch(accountByIdProvider));
    final title = t.hidden ? 'Private expense' : t.payee ?? t.description ?? d.what;
    final by = ref.watch(addedByProvider(t.createdBy));
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 2),
      leading: CategoryIcon(d.icon, d.color),
      title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text([if (showDate) showDay(t.date), if (title != d.what && !t.hidden) d.what, d.where, ?by].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis),
      trailing: AtEnd(child: Text(signed(t), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()], color: t.direction == TransactionDirection.in2 ? MoneyColors.of(context).moneyIn : null))),
      onTap: () => openSheet<void>(context, (_) => Details(t)),
    );
  }
}

/// A list that loads further pages while scrolling.
class PagedList<T> extends StatefulWidget {
  const PagedList(this.value, {super.key, required this.about, this.header, required this.empty, this.below, required this.more, required this.retry, required this.refresh, required this.row, required this.keyOf});
  final AsyncValue<Page<T>> value;

  /// What the list is narrowed to. Another one is another list.
  final Object about;
  final Widget? header;
  final Widget empty;

  /// Room after the end. By default enough for the dock, and above it for the status bar.
  final double? below;
  final Future<void> Function() more, refresh;
  final VoidCallback retry;
  final Widget Function(List<T> items, int i) row;
  final String Function(T item) keyOf;

  @override
  State<PagedList<T>> createState() => _PagedListState<T>();
}

class _PagedListState<T> extends State<PagedList<T>> {
  // Only what is on the screen at first rises into place, not what scrolls into view later.
  DateTime? _shown;

  @override
  void didUpdateWidget(PagedList<T> old) {
    super.didUpdateWidget(old);
    if (old.about != widget.about) _shown = null;
  }

  @override
  Widget build(BuildContext context) {
    final page = widget.value.value;
    final items = page?.items ?? <T>[];
    if (page != null) _shown ??= DateTime.now();
    Widget end() => page == null
        ? widget.value.hasError ? LoadError(widget.value.error!, retry: widget.retry) : const Narrow(child: Loading())
        : items.isEmpty ? Narrow(child: widget.empty)
        : page.next == null ? const SizedBox.shrink()
        : TextButton(onPressed: widget.more, child: const Text('Show more'));
    return RefreshIndicator(
      onRefresh: () => widget.refresh().then((_) {}, onError: (_) {}),
      child: NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.axis == Axis.vertical && n.metrics.extentAfter < 600) unawaited(widget.more());
          return false;
        },
        child: ListView.builder(
          padding: EdgeInsets.only(top: widget.below == null ? MediaQuery.paddingOf(context).top : 0, bottom: widget.below ?? dockSpace(context)),
          physics: const AlwaysScrollableScrollPhysics(), keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          itemCount: items.length + 2,
          itemBuilder: (context, index) {
            if (index == 0) return widget.header ?? const SizedBox.shrink();
            final i = index - 1;
            if (i == items.length) return end();
            final row = Narrow(child: widget.row(items, i));
            return i < 12 && DateTime.now().difference(_shown!).inMilliseconds < 500 ? Enter(key: ValueKey(widget.keyOf(items[i])), order: i, child: row) : row;
          },
        ),
      ),
    );
  }
}

/// What stands at the end of a row in a list. With very large text it gets smaller, so that the name keeps its place.
class AtEnd extends StatelessWidget {
  const AtEnd({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.36),
    child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: child),
  );
}
