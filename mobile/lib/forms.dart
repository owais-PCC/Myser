// What the forms share: fields, lists to choose from, and the one way to save something.
import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'api/myser_api.dart' hide Problem;
import 'data.dart';
import 'dates.dart';
import 'money.dart';
import 'motion.dart';
import 'theme.dart';
import 'widgets.dart';

/// Something that is saved: one attempt at a time, with what went wrong shown so it can be tried again.
mixin Working<W extends ConsumerStatefulWidget> on ConsumerState<W> {
  bool busy = false;
  Object? error;

  /// Whether it worked. Afterwards everything on the screens is loaded again.
  Future<bool> work(Future<void> Function() action) async {
    if (busy) return false;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
      if (!mounted) return false;
      refreshBooks(ref.invalidate);
      setState(() => busy = false);
      return true;
    } catch (e) {
      if (mounted) {
        setState(() {
          busy = false;
          error = e;
        });
      }
      return false;
    }
  }

  /// Closes this form and says that it worked.
  void done(String message, [Object? result]) {
    unawaited(HapticFeedback.mediumImpact());
    final messenger = ScaffoldMessenger.of(context);
    Navigator.pop(context, result);
    say(messenger, message);
  }
}

void say(ScaffoldMessengerState messenger, String message) => messenger
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(message)));

Future<T?> openSheet<T>(BuildContext context, WidgetBuilder builder) =>
    showModalBottomSheet<T>(context: context, isScrollControlled: true, showDragHandle: true, useSafeArea: true, builder: builder);

Future<T?> openPage<T>(BuildContext context, Widget page) => Navigator.push(context, MaterialPageRoute<T>(builder: (_) => page));

/// The inside of a sheet: a title, the fields, and room for the keyboard.
class Sheet extends StatelessWidget {
  const Sheet({super.key, this.title, required this.children});
  final String? title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
    child: Narrow(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, spacing: 14, children: [
          if (title case final title?) Semantics(header: true, child: Text(title, style: Theme.of(context).textTheme.titleLarge)),
          ...children,
        ]),
      ),
    ),
  );
}

/// A page of its own, opened from a tab.
class SubPage extends StatelessWidget {
  const SubPage({super.key, required this.title, this.actions, required this.child, this.button});
  final String title;
  final List<Widget>? actions;
  final Widget child;
  final Widget? button;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(title), titleTextStyle: Theme.of(context).textTheme.titleLarge, actions: actions, actionsPadding: const EdgeInsets.only(right: 8)),
    floatingActionButton: button,
    body: SafeArea(top: false, bottom: false, child: child),
  );
}

/// Asks first, then does it. Returns whether it was done.
/// With `word`, the button only works once that is typed. For what can never be brought back.
Future<bool> confirm(BuildContext context, {required String title, required String text, required String action, required Future<void> Function() run, bool danger = true, String? word}) async =>
    await showDialog<bool>(context: context, builder: (_) => _Confirm(title, text, action, run, danger, word)) ?? false;

class _Confirm extends ConsumerStatefulWidget {
  const _Confirm(this.title, this.text, this.action, this.run, this.danger, this.word);
  final String title, text, action;
  final Future<void> Function() run;
  final bool danger;
  final String? word;

  @override
  ConsumerState<_Confirm> createState() => _ConfirmState();
}

class _ConfirmState extends ConsumerState<_Confirm> with Working {
  final _typed = TextEditingController();
  bool get _sure => widget.word == null || _typed.text.trim().toLowerCase() == widget.word!.trim().toLowerCase();

  @override
  void dispose() {
    _typed.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    scrollable: true, title: Text(widget.title),
    content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
      Text(widget.text),
      if (widget.word case final word?) ...[
        Text('Type “$word” to confirm.'),
        TextField(controller: _typed, enabled: !busy, autocorrect: false, enableSuggestions: false, decoration: InputDecoration(border: noLabel, hintText: word), onChanged: (_) => setState(() {})),
      ],
      Failure(error),
    ]),
    actions: [
      TextButton(onPressed: busy ? null : () => Navigator.pop(context, false), child: const Text('Cancel')),
      TextButton(
        onPressed: busy || !_sure ? null : () async {
          if (await work(widget.run) && context.mounted) Navigator.pop(context, true);
        },
        style: TextButton.styleFrom(foregroundColor: widget.danger ? Theme.of(context).colorScheme.error : null),
        child: Text(widget.action),
      ),
    ],
  );
}

class TextBox extends StatelessWidget {
  const TextBox(this.label, this.controller, {super.key, this.error, this.help, this.hint, this.type, this.max = 200, this.lines = 1, this.onChanged, this.capital = TextCapitalization.sentences, this.enabled = true, this.focus = false, this.secret = false});
  final String label;
  final TextEditingController controller;
  final String? error, help, hint;
  final TextInputType? type;
  final int max, lines;
  final ValueChanged<String>? onChanged;
  final TextCapitalization capital;
  final bool enabled, focus, secret;

  @override
  Widget build(BuildContext context) => TextField(
    controller: controller, maxLength: max, minLines: 1, maxLines: lines, onChanged: onChanged, enabled: enabled, autofocus: focus,
    keyboardType: type ?? (lines > 1 ? TextInputType.multiline : null), textCapitalization: type == null ? capital : TextCapitalization.none,
    autocorrect: type == null && !secret, obscureText: secret, enableSuggestions: !secret,
    decoration: InputDecoration(labelText: label, hintText: hint, errorText: error, helperText: help, helperMaxLines: 4, errorMaxLines: 3, counterText: ''),
  );
}

const number = TextInputType.numberWithOptions(decimal: true);

/// Looks like a text field, but opens something to choose from.
class Opens extends StatelessWidget {
  const Opens(this.label, this.value, {super.key, required this.onTap, this.error, this.help, this.icon = Icons.expand_more_rounded});
  final String label;
  final String? value;
  final String? error, help;
  final IconData icon;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true, enabled: onTap != null,
    child: InkWell(
      onTap: onTap, borderRadius: BorderRadius.circular(18),
      child: InputDecorator(
        isEmpty: value == null,
        decoration: InputDecoration(labelText: label, errorText: error, helperText: help, helperMaxLines: 4, errorMaxLines: 3, enabled: onTap != null, suffixIcon: onTap == null ? null : Icon(icon)),
        child: value == null ? null : Text(value!, maxLines: 1, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.bodyLarge),
      ),
    ),
  );
}

class DateBox extends StatelessWidget {
  const DateBox(this.label, this.date, {super.key, required this.onChanged, this.error, this.help, this.clear});
  final String label;
  final String? date;
  final ValueChanged<String>? onChanged;
  final String? error, help;

  /// Takes the date away again, where there doesn't have to be one.
  final VoidCallback? clear;

  @override
  Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
    Expanded(
      child: Opens(label, date == null ? null : showDate(date!), error: error, help: help, icon: Icons.calendar_today_outlined, onTap: onChanged == null ? null : () async {
        final day = await pickDate(context, date ?? today());
        if (day != null) onChanged!(day);
      }),
    ),
    if (clear != null && date != null) Padding(padding: const EdgeInsets.only(top: 4), child: IconButton(onPressed: clear, tooltip: 'Clear ${label.toLowerCase()}', icon: const Icon(Icons.close_rounded))),
  ]);
}

Future<String?> pickDate(BuildContext context, String date) async {
  final now = DateTime.now();
  final at = parseDate(date);
  final day = await showDatePicker(context: context, initialDate: at, firstDate: DateTime(min(now.year - 10, at.year)), lastDate: DateTime(max(now.year + 10, at.year), 12, 31));
  return day == null ? null : isoDate(day);
}

typedef Option<T> = ({T value, String label, String? detail, Widget? leading});
Option<T> option<T>(T value, String label, {String? detail, Widget? leading}) => (value: value, label: label, detail: detail, leading: leading);

/// A sheet with things to choose from. Long lists can be searched. Returns null when closed without choosing.
Future<Option<T>?> choose<T>(BuildContext context, String title, List<Option<T>> options, {T? selected}) => openSheet(context, (_) => _Choices(title, options, selected));

class _Choices<T> extends StatefulWidget {
  const _Choices(this.title, this.options, this.selected);
  final String title;
  final List<Option<T>> options;
  final T? selected;

  @override
  State<_Choices<T>> createState() => _ChoicesState<T>();
}

class _ChoicesState<T> extends State<_Choices<T>> {
  String _typed = '';

  @override
  Widget build(BuildContext context) {
    final shown = widget.options.where((o) => o.label.toLowerCase().contains(_typed.toLowerCase())).toList();
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: Narrow(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Semantics(header: true, child: Text(widget.title, style: Theme.of(context).textTheme.titleLarge))),
          if (widget.options.length > 12)
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
              child: TextField(onChanged: (t) => setState(() => _typed = t.trim()), decoration: const InputDecoration(border: noLabel, hintText: 'Search', prefixIcon: Icon(Icons.search_rounded))),
            ),
          Flexible(
            child: ListView.builder(
              shrinkWrap: true, padding: const EdgeInsets.only(bottom: 24), itemCount: shown.length,
              itemBuilder: (context, i) {
                final o = shown[i];
                return ListTile(
                  leading: o.leading, title: Text(o.label), subtitle: o.detail == null ? null : Text(o.detail!), selected: o.value == widget.selected,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 2),
                  trailing: o.value == widget.selected ? const Icon(Icons.check_rounded, semanticLabel: 'Chosen') : null,
                  onTap: () {
                    unawaited(HapticFeedback.selectionClick());
                    Navigator.pop(context, o);
                  },
                );
              },
            ),
          ),
        ]),
      ),
    );
  }
}

/// A field whose value is chosen from a list.
class Chooser<T> extends StatelessWidget {
  const Chooser(this.label, {super.key, required this.options, required this.value, required this.onChanged, this.error, this.help});
  final String label;
  final List<Option<T>> options;
  final T? value;
  final ValueChanged<T>? onChanged;
  final String? error, help;

  @override
  Widget build(BuildContext context) => Opens(
    label, options.where((o) => o.value == value).firstOrNull?.label, error: error, help: help,
    onTap: onChanged == null ? null : () async {
      final chosen = await choose(context, label, options, selected: value);
      if (chosen != null) onChanged!(chosen.value);
    },
  );
}

/// Accounts or categories to choose from. Archived ones only when already chosen.
List<Option<String>> accountOptions(Iterable<Account> accounts, {String? selected, bool balances = false}) => [
  for (final a in accounts)
    if (!a.archived || a.id.value == selected)
      option(a.id.value, a.name, detail: balances ? money(a.balanceMinor.value, a.currency.value) : null, leading: CategoryIcon(a.icon, a.color, fallback: walletIcon(a))),
];

IconData walletIcon(Account a) => switch (a.subtype) {
  'cash' => Icons.payments_outlined, 'bank' => Icons.account_balance_outlined, 'credit_card' => Icons.credit_card_rounded, 'loan_given' || 'loan_taken' => Icons.handshake_outlined,
  'receivable' || 'payable' => Icons.receipt_long_outlined, 'tax_payable' => Icons.percent_rounded, _ => Icons.account_balance_wallet_outlined,
};

/// Says that there is nothing, and what to do about it.
class Nothing extends StatelessWidget {
  const Nothing(this.title, {super.key, this.text, this.icon, this.child});
  final String title;
  final String? text;
  final IconData? icon;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Enter(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 40),
        child: Column(spacing: 12, children: [
          if (icon != null) Container(width: 72, height: 72, decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(24)), child: Icon(icon, size: 32, color: scheme.onPrimaryContainer)),
          Text(title, style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center),
          if (text != null) Text(text!, style: TextStyle(color: scheme.onSurfaceVariant), textAlign: TextAlign.center),
          ?child,
        ]),
      ),
    );
  }
}

/// The button to add something on a page.
class AddButton extends StatelessWidget {
  const AddButton(this.label, {super.key, required this.onPressed});
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => FloatingActionButton.extended(
    onPressed: onPressed, icon: const Icon(Icons.add_rounded), label: Text(label), elevation: 0, highlightElevation: 0,
    backgroundColor: Theme.of(context).colorScheme.primary, foregroundColor: Colors.white, shape: const StadiumBorder(),
  );
}

/// A part of a page: a heading and a card.
class Section extends StatelessWidget {
  const Section({super.key, this.title, this.action, this.order = 0, required this.children, this.padded = false, this.inset = 16});
  final String? title;
  final Widget? action;
  final int order;
  final List<Widget> children;
  final bool padded;

  /// Room at the sides. None on a page that has its own.
  final double inset;

  @override
  Widget build(BuildContext context) => Enter(
    order: order,
    child: Padding(
      padding: EdgeInsets.symmetric(horizontal: inset),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (title != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 20, 4, 8),
            child: Row(children: [Expanded(child: Semantics(header: true, child: Text(title!, style: Theme.of(context).textTheme.titleSmall))), ?action]),
          ),
        Card(child: Padding(padding: padded ? const EdgeInsets.all(20) : const EdgeInsets.symmetric(vertical: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children))),
      ]),
    ),
  );
}

/// A label on the left and its value on the right, as in totals and reports.
class Line extends StatelessWidget {
  const Line(this.label, this.value, {super.key, this.strong = false, this.quiet = false, this.second, this.onTap, this.padding = const EdgeInsets.symmetric(horizontal: 20, vertical: 9)});
  final String label, value;
  final String? second;
  final bool strong, quiet;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    final style = (strong ? text.titleMedium?.copyWith(fontWeight: FontWeight.w600) : text.bodyLarge)?.copyWith(color: quiet ? muted : null);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: padding,
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
          Expanded(child: Text(label, style: style)),
          ConstrainedBox(
            constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.5),
            child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(value, style: style?.copyWith(fontFeatures: const [FontFeature.tabularFigures()]), textAlign: TextAlign.end),
              if (second != null) Text(second!, style: text.bodySmall?.copyWith(color: muted, fontFeatures: const [FontFeature.tabularFigures()]), textAlign: TextAlign.end),
            ]),
          ),
        ]),
      ),
    );
  }
}
