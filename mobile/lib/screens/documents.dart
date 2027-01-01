import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../data.dart';
import '../dates.dart';
import '../documents.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../theme.dart';
import '../widgets.dart';
import 'document.dart';

String _help(DocumentType type) => switch (type) {
  DocumentType.bill => 'Enter what vendors bill you to see what you owe and when.',
  DocumentType.creditNote => 'Give a customer a credit when they return something or were charged too much. Start from the invoice it is about.',
  DocumentType.vendorCredit => 'Enter a credit a vendor gives you, and use it on their bills. Start from the bill it is about.',
  DocumentType.estimate => 'Offer a customer a price before you start. When they accept it, you turn it into an invoice with one tap.',
  _ => 'Invoice a customer, send it as a PDF, and see who still owes you.',
};

Widget _chip(BuildContext context, String label, {required bool on, required VoidCallback onTap}) {
  final scheme = Theme.of(context).colorScheme;
  return Padding(
    padding: const EdgeInsets.only(right: 8),
    child: ChoiceChip(
      label: Text(label), selected: on, showCheckmark: false, labelStyle: TextStyle(color: on ? scheme.surface : scheme.onSurface), color: WidgetStatePropertyAll(scheme.onSurface.withValues(alpha: on ? 1 : 0.07)),
      onSelected: (_) {
        unawaited(HapticFeedback.selectionClick());
        onTap();
      },
    ),
  );
}

/// Invoices, estimates, bills and credits. One kind at a time, newest first.
class DocumentsTab extends ConsumerStatefulWidget {
  const DocumentsTab({super.key});

  @override
  ConsumerState<DocumentsTab> createState() => _DocumentsTabState();
}

class _DocumentsTabState extends ConsumerState<DocumentsTab> {
  final _search = TextEditingController();
  Timer? _typing;
  ListDocumentsState? _state;
  String? _q;

  @override
  void dispose() {
    _typing?.cancel();
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final type = ref.watch(documentTypeProvider);
    final credit = words(type).credits != null;
    final states = type == DocumentType.estimate ? <ListDocumentsState?, String>{
      null: 'All', ListDocumentsState.open: 'Waiting', ListDocumentsState.accepted: 'Accepted', ListDocumentsState.declined: 'Declined', ListDocumentsState.expired: 'Expired', ListDocumentsState.invoiced: 'Invoiced',
    } : <ListDocumentsState?, String>{
      null: 'All', ListDocumentsState.draft: 'Drafts', ListDocumentsState.unpaid: credit ? 'Available' : 'Unpaid', if (!credit) ListDocumentsState.overdue: 'Overdue', ListDocumentsState.paid: credit ? 'Used up' : 'Paid', //
    };
    final state = states.containsKey(_state) ? _state : null;
    final filtered = state != null || _q != null;
    return DocumentList(
      (type: type, state: state, contact: null, q: _q),
      empty: filtered
          ? Nothing('Nothing matches', icon: Icons.search_off_rounded, child: OutlinedButton(onPressed: () {
              _search.clear();
              setState(() => _state = _q = null);
            }, child: const Text('Clear filters')))
          : Nothing('No ${words(type).many.toLowerCase()} yet', text: _help(type), icon: Icons.receipt_long_rounded),
      header: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        TabTitle(words(type).many),
        Narrow(
          child: SizedBox(
            height: 52,
            child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
              for (final t in const [DocumentType.invoice, DocumentType.estimate, DocumentType.bill, DocumentType.creditNote, DocumentType.vendorCredit])
                _chip(context, words(t).many, on: t == type, onTap: () => ref.read(documentTypeProvider.notifier).show(t)),
            ]),
          ),
        ),
        Narrow(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
            child: Row(spacing: 10, children: [
              Expanded(
                child: TextField(
                  controller: _search, maxLength: 100, textInputAction: TextInputAction.search,
                  decoration: InputDecoration(
                    border: noLabel, hintText: 'Number or ${words(type).contact.toLowerCase()}', counterText: '', isDense: true, prefixIcon: const Icon(Icons.search_rounded),
                    suffixIcon: _q == null ? null : IconButton(tooltip: 'Clear search', icon: const Icon(Icons.close_rounded), onPressed: () {
                      _search.clear();
                      setState(() => _q = null);
                    }),
                  ),
                  onChanged: (text) {
                    _typing?.cancel();
                    _typing = Timer(const Duration(milliseconds: 350), () => setState(() => _q = text.trim().isEmpty ? null : text.trim()));
                  },
                ),
              ),
              ActionChip(
                label: Text(states[state]!), avatar: const Icon(Icons.filter_list_rounded, size: 18), tooltip: 'Status',
                onPressed: () async {
                  final chosen = await choose(context, 'Status', [for (final MapEntry(key: s, value: label) in states.entries) option(s, label)], selected: state);
                  if (chosen != null) setState(() => _state = chosen.value);
                },
              ),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// What is open with one contact.
class DocumentsPage extends StatefulWidget {
  const DocumentsPage({super.key, required this.title, required this.type, required this.contact});
  final String title, contact;
  final DocumentType type;

  @override
  State<DocumentsPage> createState() => _DocumentsPageState();
}

class _DocumentsPageState extends State<DocumentsPage> {
  late DocumentType _type = widget.type;

  @override
  Widget build(BuildContext context) {
    final types = words(_type).sale ? const [DocumentType.invoice, DocumentType.estimate, DocumentType.creditNote] : const [DocumentType.bill, DocumentType.vendorCredit];
    return SubPage(
      title: widget.title,
      child: DocumentList(
        (type: _type, state: null, contact: widget.contact, q: null), below: 32, empty: Nothing('No ${words(_type).many.toLowerCase()}', icon: Icons.receipt_long_rounded),
        header: Narrow(child: Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 4), child: Toggle(options: {for (final t in types) t: words(t).many}, value: _type, onChanged: (t) => setState(() => _type = t)))),
      ),
    );
  }
}

class UnpaidPage extends StatelessWidget {
  const UnpaidPage(this.type, {super.key});
  final DocumentType type;

  @override
  Widget build(BuildContext context) => SubPage(
    title: 'Unpaid ${words(type).many.toLowerCase()}',
    child: DocumentList(
      (type: type, state: ListDocumentsState.unpaid, contact: null, q: null), below: 40,
      empty: Nothing('Nothing unpaid', text: 'Open ${words(type).lower == 'invoice' ? 'an invoice' : 'a bill'} here to record its payment.', icon: Icons.task_alt_rounded),
    ),
  );
}

class DocumentList extends ConsumerWidget {
  const DocumentList(this.filter, {super.key, this.header, required this.empty, this.below});
  final DocumentFilter filter;
  final Widget? header;
  final Widget empty;
  final double? below;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = documentsProvider(filter);
    return PagedList(
      ref.watch(provider), about: filter, header: header, empty: empty, below: below, more: () => ref.read(provider.notifier).more(), retry: () => ref.invalidate(provider),
      refresh: () async {
        refreshBooks(ref.invalidate);
        await ref.read(provider.future);
      },
      row: (items, i) => _Row(items[i]), keyOf: (d) => d.id.value,
    );
  }
}

class _Row extends StatelessWidget {
  const _Row(this.doc);
  final DocumentSummary doc;

  @override
  Widget build(BuildContext context) {
    final d = doc;
    final text = Theme.of(context).textTheme;
    final credit = words(d.type).credits != null;
    final unpaid = d.state == DocumentSummaryState.open || d.state == DocumentSummaryState.overdue;
    return InkWell(
      onTap: () => openPage<void>(context, DocumentPage(d.id.value)),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 3, children: [
              Text(d.contactName, style: text.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
              Text([?d.number, unpaid && !credit ? '${d.type == DocumentType.estimate ? 'valid until' : 'due'} ${showDate(d.dueDate)}' : showDate(d.issueDate)].join(' · '), style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
            ]),
          ),
          Column(crossAxisAlignment: CrossAxisAlignment.end, spacing: 4, children: [
            Text(money(d.totalMinor.value, d.currency.value), style: text.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
            DocumentBadge(d.type, d.state.toJson()),
            if (d.dueMinor.value > 0 && d.paidMinor.value > 0) Text('${money(d.dueMinor.value, d.currency.value)} ${credit ? 'left' : 'due'}', style: text.bodySmall),
          ]),
        ]),
      ),
    );
  }
}

class DocumentBadge extends StatelessWidget {
  const DocumentBadge(this.type, this.state, {super.key});
  final DocumentType type;
  final String state;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final color = switch (state) { 'open' => scheme.onPrimaryContainer, 'overdue' || 'expired' => scheme.error, 'paid' || 'accepted' => MoneyColors.of(context).moneyIn, _ => scheme.onSurfaceVariant };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2), decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(8)),
      child: Text(stateLabel(type, state), style: Theme.of(context).textTheme.bodySmall?.copyWith(color: color, fontWeight: FontWeight.w600, decoration: state == 'void' ? TextDecoration.lineThrough : null)),
    );
  }
}
