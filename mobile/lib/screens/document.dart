import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../documents.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../paper.dart';
import '../widgets.dart';
import 'accounts.dart';
import 'document_edit.dart';
import 'documents.dart';

String _next(DocumentType type) => switch (type) {
  DocumentType.bill => 'Check this draft, then record it. It counts as an expense from its date.',
  DocumentType.creditNote => 'Check this draft, then issue it. It lowers your income from its date. After that you can use it on invoices or pay it back.',
  DocumentType.vendorCredit => 'Check this draft, then record it. It lowers your expenses from its date. After that you can use it on bills or record a refund.',
  _ => 'Check this draft, then issue it. It gets its number then, and counts as income from its date.',
};

/// One invoice, bill or credit, with everything that can be done with it.
class DocumentPage extends ConsumerStatefulWidget {
  const DocumentPage(this.id, {super.key});
  final String id;

  @override
  ConsumerState<DocumentPage> createState() => _DocumentPageState();
}

class _DocumentPageState extends ConsumerState<DocumentPage> {
  final _issueKey = newKey();

  @override
  Widget build(BuildContext context) {
    final loaded = ref.watch(documentProvider(widget.id));
    final doc = loaded.value;
    final entity = ref.watch(entityProvider);
    final w = doc == null ? null : words(doc.type);
    return SubPage(
      title: w == null ? '' : '${w.one}${doc!.number == null ? '' : ' ${doc.number}'}',
      actions: doc == null ? null : [
        if (w!.sale) IconButton(tooltip: 'Send as PDF', icon: const Icon(Icons.ios_share_rounded), onPressed: () => unawaited(_send(doc))),
        if (_menu(doc) case final menu when menu.isNotEmpty && entity.canPost)
          PopupMenuButton<VoidCallback>(tooltip: 'More', onSelected: (act) => act(), itemBuilder: (_) => [for (final (label, act) in menu) PopupMenuItem(value: act, child: Text(label))]),
      ],
      child: ListView(padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 32), children: [
        Narrow(child: Loaded(loaded, retry: () => ref.invalidate(documentProvider(widget.id)), builder: _body)),
      ]),
    );
  }

  List<(String, VoidCallback)> _menu(Document doc) {
    final w = words(doc.type);
    final estimate = doc.type == DocumentType.estimate;
    final offered = estimate && doc.state != DocumentState.invoiced;
    final unpaid = !estimate && (doc.state == DocumentState.open || doc.state == DocumentState.overdue);
    final live = doc.state != DocumentState.draft && doc.state != DocumentState.void2;
    void edit(DocumentEdit page) => unawaited(openPage<void>(context, page));
    return [
      if (doc.state != DocumentState.draft) ('Duplicate', () => edit(DocumentEdit(type: doc.type, from: doc))),
      if (live && w.credit != null) ('Add a ${words(w.credit!).lower}', () => edit(DocumentEdit(type: w.credit!, from: doc, about: doc))),
      if (unpaid && doc.paidMinor.value == 0) ('Void', () => unawaited(_void(doc))),
      if (doc.state == DocumentState.accepted || doc.state == DocumentState.declined) ('Take the answer back', () => unawaited(_answer(doc, null))),
      if (doc.state == DocumentState.draft || offered) ('Delete ${estimate ? 'estimate' : 'draft'}', () => unawaited(_delete(doc))),
    ];
  }

  MyserApi get _api => ref.read(apiProvider);
  Id get _books => ref.read(entityProvider).id;

  Future<void> _send(Document doc) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final entity = ref.read(entityProvider);
      final contacts = await ref.read(contactsProvider.future);
      final rates = (await ref.read(taxRatesProvider.future)).data;
      final bytes = await paper(doc, entity: entity, contact: contacts.where((c) => c.id.value == doc.contactId.value).firstOrNull, rates: rates);
      final name = '${entity.name} ${words(doc.type).one} ${doc.number ?? 'draft'}.pdf'.replaceAll(RegExp(r'[\\/:*?"<>|]'), '-');
      // A browser opens the phone's own share window, or downloads the file where there is none.
      kIsWeb ? await SharePlus.instance.share(ShareParams(files: [XFile.fromData(bytes, mimeType: 'application/pdf')], fileNameOverrides: [name])) : await Printing.sharePdf(bytes: bytes, filename: name);
    } on Problem catch (e) {
      say(messenger, e.message);
    }
  }

  Future<void> _ask(String done, {required String title, required String text, required String action, required Future<void> Function() run, bool danger = true}) async {
    final messenger = ScaffoldMessenger.of(context);
    if (await confirm(context, title: title, text: text, action: action, run: run, danger: danger)) say(messenger, done);
  }

  Future<void> _issue(Document doc) {
    final w = words(doc.type);
    return _ask('${w.one} ${w.sale ? 'issued' : 'recorded'}', title: '${w.sale ? 'Issue' : 'Record'} this ${w.lower}?', action: w.issue, danger: false,
        text: 'It can’t be changed afterwards. To correct it, you void it and make a new one from a copy.',
        run: () => _api.documents.issueDocument(entityId: _books, documentId: doc.id, idempotencyKey: _issueKey, body: IssueDocumentRequest(revision: doc.revision)));
  }

  Future<void> _void(Document doc) {
    final w = words(doc.type);
    return _ask('Voided', title: 'Void ${w.one}${doc.number == null ? '' : ' ${doc.number}'}?', action: 'Void', text: 'It stays in the list, marked void, and an opposite entry cancels it in your books.${w.sale ? ' Its number isn’t used again.' : ''}', run: () => _api.documents.voidDocument(entityId: _books, documentId: doc.id));
  }

  bool _answering = false;

  /// What the customer said about an estimate.
  Future<void> _answer(Document doc, AnswerEstimateRequestAnswer? said) async {
    if (_answering) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _answering = true);
    try {
      await _api.documents.answerEstimate(entityId: _books, documentId: doc.id, body: AnswerEstimateRequest(answer: said));
      if (mounted) unawaited(HapticFeedback.mediumImpact());
    } on Problem catch (e) {
      say(messenger, e.message);
    }
    if (!mounted) return;
    setState(() => _answering = false);
    refreshBooks(ref.invalidate);
  }

  Future<void> _delete(Document doc) async {
    final messenger = ScaffoldMessenger.of(context);
    final what = doc.type == DocumentType.estimate ? 'estimate' : 'draft';
    final gone = await confirm(context, title: 'Delete this $what?', text: what == 'draft' ? 'It hasn’t been counted anywhere yet.' : 'Estimates never count in your books, so nothing else changes.', action: 'Delete', run: () => _api.documents.deleteDraft(entityId: _books, documentId: doc.id));
    if (!gone || !mounted) return;
    Navigator.pop(context);
    say(messenger, '${what == 'draft' ? 'Draft' : 'Estimate'} deleted');
  }

  Widget _body(Document doc) {
    final accounts = ref.watch(accountByIdProvider);
    final can = ref.watch(entityProvider).canPost;
    final w = words(doc.type);
    final scheme = Theme.of(context).colorScheme;
    final credit = w.credits != null;
    final estimate = doc.type == DocumentType.estimate;
    final offered = estimate && doc.state != DocumentState.invoiced;
    final unpaid = !estimate && (doc.state == DocumentState.open || doc.state == DocumentState.overdue);
    Widget settled(String title, String date, int minor, {VoidCallback? onTap, required String remove, required VoidCallback onRemove}) => ListTile(
      contentPadding: const EdgeInsets.only(left: 20, right: 8), title: Text(title), subtitle: Text(showDate(date)), onTap: onTap,
      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
        AtEnd(child: Text(money(minor, doc.currency.value), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()]))),
        if (can) IconButton(tooltip: remove, icon: const Icon(Icons.close_rounded, size: 20), onPressed: onRemove) else const SizedBox(width: 12),
      ]),
    );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (can && doc.state == DocumentState.draft) _Hint(Text(_next(doc.type), style: TextStyle(color: scheme.onPrimaryContainer))),
      if (can && offered) _Hint(Text(switch (doc.state) {
        DocumentState.accepted => '${doc.contactName} accepted this. You can make the invoice.',
        DocumentState.declined => '${doc.contactName} declined this.',
        _ => 'Send it to ${doc.contactName} as a PDF with the button above. What did they say?',
      }, style: TextStyle(color: scheme.onPrimaryContainer))),
      if (can && unpaid && !credit) _Unused(doc),
      Enter(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: _Paper(doc))),
      if (can && w.credit != null && doc.paidMinor.value > 0)
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
          child: Text(
            'Something was already paid or credited here, so this ${w.lower} can’t be voided. To correct it, add a ${words(w.credit!).lower}${w.sale ? '' : ' (also called a debit note)'} from the menu above.',
            style: TextStyle(color: scheme.onSurfaceVariant),
          ),
        ),
      if (can && (doc.state == DocumentState.draft || unpaid))
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
          child: Row(spacing: 10, children: [
            if (doc.state == DocumentState.draft) ...[
              Expanded(child: OutlinedButton(onPressed: () => openPage<void>(context, DocumentEdit(type: doc.type, draft: doc)), child: const Text('Edit'))),
              Expanded(child: FilledButton(onPressed: () => unawaited(_issue(doc)), child: Text(w.issue))),
            ] else if (credit) ...[
              Expanded(child: OutlinedButton(onPressed: () => openSheet<void>(context, (_) => PaymentSheet(doc)), child: const Text('Record refund'))),
              Expanded(child: FilledButton(onPressed: () => openSheet<void>(context, (_) => _UseSheet(doc)), child: const Text('Use credit'))),
            ] else
              Expanded(child: FilledButton(onPressed: () => openSheet<void>(context, (_) => PaymentSheet(doc)), child: const Text('Record payment'))),
          ]),
        ),
      if (can && offered)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
            if (doc.state == DocumentState.open || doc.state == DocumentState.expired)
              Row(spacing: 10, children: [
                Expanded(child: OutlinedButton(onPressed: _answering ? null : () => unawaited(_answer(doc, AnswerEstimateRequestAnswer.declined)), child: const Text('Declined'))),
                Expanded(child: OutlinedButton(onPressed: _answering ? null : () => unawaited(_answer(doc, AnswerEstimateRequestAnswer.accepted)), child: const Text('Accepted'))),
              ]),
            FilledButton(onPressed: () => openPage<void>(context, DocumentEdit(type: DocumentType.invoice, estimate: doc)), child: const Text('Make invoice')),
            TextButton(onPressed: () => openPage<void>(context, DocumentEdit(type: doc.type, draft: doc)), child: const Text('Edit')),
          ]),
        ),
      if (doc.payments.isNotEmpty)
        Section(title: credit ? 'Refunds' : 'Payments', children: [
          for (final p in doc.payments)
            settled(accounts[p.accountId.value]?.name ?? '', p.date, p.amountMinor.value, remove: 'Delete this payment', onRemove: () => unawaited(_ask('Payment deleted', title: 'Delete this payment?', text: 'What it settled is open again. The history keeps a record that it was deleted.', action: 'Delete', run: () => _api.transactions.voidTransaction(entityId: _books, transactionId: p.id)))),
        ]),
      if (doc.credits.isNotEmpty)
        Section(title: credit ? 'Used on' : 'Credits', children: [
          for (final c in doc.credits)
            settled(c.number ?? words(c.type).one, c.date, c.amountMinor.value, onTap: () => openPage<void>(context, DocumentPage(c.documentId.value)), remove: 'Remove ${c.number ?? 'this credit'}', onRemove: () {
              final (from, to) = credit ? (doc.id, c.documentId) : (c.documentId, doc.id);
              unawaited(_ask('Credit removed', title: 'Remove this credit?', text: 'The amount is due again, and the credit can be used on something else.', action: 'Remove', run: () => _api.documents.removeCredit(entityId: _books, documentId: from, settledId: to)));
            }),
        ]),
    ]);
  }
}

class _Hint extends StatelessWidget {
  const _Hint(this.child);
  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
    child: Container(padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: Theme.of(context).colorScheme.primaryContainer, borderRadius: BorderRadius.circular(20)), child: child),
  );
}

/// Tells someone looking at an unpaid invoice or bill that the contact has credit to use.
class _Unused extends ConsumerWidget {
  const _Unused(this.doc);
  final Document doc;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final type = words(doc.type).credit!;
    final all = ref.watch(documentsProvider((type: type, state: ListDocumentsState.unpaid, contact: doc.contactId.value, q: null))).value?.items ?? const <DocumentSummary>[];
    final credits = all.where((c) => !doc.credits.any((d) => d.documentId.value == c.id.value)).take(5).toList();
    if (credits.isEmpty) return const SizedBox.shrink();
    final ink = Theme.of(context).colorScheme.onPrimaryContainer;
    return _Hint(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('${doc.contactName} has credit you can use on this ${words(doc.type).lower}.', style: TextStyle(color: ink)),
      Wrap(spacing: 8, children: [for (final c in credits) TextButton(style: TextButton.styleFrom(foregroundColor: ink, padding: EdgeInsets.zero), onPressed: () => openPage<void>(context, DocumentPage(c.id.value)), child: Text('${c.number ?? words(type).one} (${money(c.dueMinor.value, c.currency.value)})'))]),
    ]));
  }
}

/// The document itself on the screen. paper.dart makes the one to send.
class _Paper extends ConsumerWidget {
  const _Paper(this.doc);
  final Document doc;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final accounts = ref.watch(accountByIdProvider);
    final rates = ref.watch(taxRatesProvider).value?.data ?? const <TaxRate>[];
    final w = words(doc.type);
    final currency = doc.currency.value;
    final text = Theme.of(context).textTheme;
    final quiet = TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant);
    final taxed = doc.lines.any((l) => l.taxRateId != null);
    Line total(String label, int minor, {bool strong = false}) => Line(label, exactMoney(minor, currency), strong: strong, quiet: !strong, padding: const EdgeInsets.symmetric(vertical: 4));
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(w.sale ? 'To' : 'From', style: quiet), Text(doc.contactName, style: text.titleLarge), //
              ]),
            ),
            DocumentBadge(doc.type, doc.state.toJson()),
          ]),
          const SizedBox(height: 12),
          FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Rolling(money(doc.totalMinor.value, currency), style: text.displaySmall)),
          const SizedBox(height: 12),
          Line('Number', doc.number ?? (w.sale ? 'On issuing' : 'None'), quiet: true, padding: const EdgeInsets.symmetric(vertical: 3)),
          Line('Date', showDate(doc.issueDate), quiet: true, padding: const EdgeInsets.symmetric(vertical: 3)),
          if (w.credits == null) Line(doc.type == DocumentType.estimate ? 'Valid until' : 'Due', showDate(doc.dueDate), quiet: true, padding: const EdgeInsets.symmetric(vertical: 3)),
          if (w.credits != null && doc.correctsId != null) Line('For ${words(w.credits!).lower}', doc.correctsNumber ?? 'Open', quiet: true, padding: const EdgeInsets.symmetric(vertical: 3), onTap: () => openPage<void>(context, DocumentPage(doc.correctsId!))),
          if (doc.estimateId case final id?) Line('Estimate', doc.estimateNumber ?? 'Open', quiet: true, padding: const EdgeInsets.symmetric(vertical: 3), onTap: () => openPage<void>(context, DocumentPage(id))),
          if (doc.invoiceId case final id?) Line('Invoice', doc.invoiceNumber ?? 'Draft', quiet: true, padding: const EdgeInsets.symmetric(vertical: 3), onTap: () => openPage<void>(context, DocumentPage(id))),
          const Divider(height: 28),
          for (final l in doc.lines)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 16, children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(l.description, style: text.bodyLarge),
                    Text([
                      '${showDecimal(l.quantity)} × ${showDecimal(l.unitPrice, currency)}', ?rates.where((r) => r.id.value == l.taxRateId).firstOrNull?.name, ?accounts[l.accountId.value]?.name, //
                    ].join(' · '), style: quiet),
                  ]),
                ),
                Text(exactMoney(l.netMinor.value + (doc.taxInclusive ? l.taxMinor.value : 0), currency), style: text.bodyLarge?.copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
              ]),
            ),
          const Divider(height: 16),
          if (taxed) total('Subtotal without tax', doc.subtotalMinor.value),
          for (final t in taxesOf(doc, rates)) total(t.name, t.minor),
          total('Total', doc.totalMinor.value, strong: true),
          for (final (label, minor) in settledOf(doc)) total(label, -minor),
          if (doc.type != DocumentType.estimate && doc.state != DocumentState.draft && doc.state != DocumentState.void2) total(w.credits == null ? 'Amount due' : 'Credit left', doc.dueMinor.value, strong: true),
          if (doc.notes != null) Padding(padding: const EdgeInsets.only(top: 14), child: Text(doc.notes!, style: quiet)),
          if (entity.isBusiness && w.sale && entity.invoiceDetails == null && doc.state == DocumentState.draft)
            Padding(padding: const EdgeInsets.only(top: 14), child: Text('Add your address and bank account under More, Settings. They are printed on the PDF.', style: quiet)),
        ]),
      ),
    );
  }
}

/// Records money received for an invoice, paid for a bill, or a credit paid back, and for others of the same contact at once.
class PaymentSheet extends ConsumerStatefulWidget {
  const PaymentSheet(this.doc, {super.key});
  final Document doc;

  @override
  ConsumerState<PaymentSheet> createState() => _PaymentSheetState();
}

typedef _Due = ({String id, String label, int due, String date});

/// One amount for each document, used for payments and for credits.
mixin _Amounts<W extends ConsumerStatefulWidget> on Working<W> {
  final amounts = <String, TextEditingController>{};
  final problems = <String, String>{};
  TextEditingController of(String id, [String text = '']) => amounts.putIfAbsent(id, () => TextEditingController(text: text));

  @override
  void dispose() {
    for (final c in amounts.values) {
      c.dispose();
    }
    super.dispose();
  }

  /// What was entered, or null when something is wrong, which the fields then say.
  List<(_Due, int)>? read(List<_Due> docs, String currency, String left) {
    problems.clear();
    final found = <(_Due, int)>[];
    for (final d in docs) {
      if (of(d.id).text.trim().isEmpty) continue;
      final minor = parseMinor(of(d.id).text, currency) ?? 0;
      if (minor <= 0) problems[d.id] = 'Enter an amount above zero';
      if (minor > d.due) problems[d.id] = 'Only ${money(d.due, currency)} is $left';
      found.add((d, minor));
    }
    if (found.isEmpty) problems[docs.first.id] = 'Enter an amount above zero';
    return problems.isEmpty ? found : null;
  }

  Widget box(_Due d, String currency, String left, {bool focus = false}) => TextBox(
    '${d.label} (${money(d.due, currency)} $left)', of(d.id), type: number, max: 20, focus: focus, hint: '0', error: problems[d.id], onChanged: (_) => setState(problems.clear), //
  );
}

_Due _due(DocumentSummary d) => (id: d.id.value, label: d.number ?? '${words(d.type).one} of ${showDate(d.issueDate)}', due: d.dueMinor.value, date: d.issueDate);

class _PaymentSheetState extends ConsumerState<PaymentSheet> with Working, _Amounts {
  final _key = newKey();
  final _notes = TextEditingController();
  late final _doc = widget.doc;
  late String _date = today().compareTo(_doc.issueDate) < 0 ? _doc.issueDate : today();
  String? _account;
  bool _checked = false;

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final currency = _doc.currency.value;
    final credit = words(_doc.type).credits != null;
    final left = credit ? 'left' : 'due';
    final incoming = paysIn(_doc.type);
    final wallets = ref.watch(accountByIdProvider).values.where((a) => a.isWallet && !a.archived && a.currency.value == currency).toList();
    final account = _account ?? wallets.firstOrNull?.id.value;
    final others = ref.watch(documentsProvider((type: _doc.type, state: ListDocumentsState.unpaid, contact: _doc.contactId.value, q: null))).value?.items ?? const <DocumentSummary>[];
    final first = (id: _doc.id.value, label: _doc.number ?? words(_doc.type).one, due: _doc.dueMinor.value, date: _doc.issueDate);
    of(first.id, toText(first.due, currency));
    final docs = [first, for (final d in others.take(50)) if (d.id.value != first.id) _due(d)];
    final total = docs.fold<int>(0, (n, d) => n + (parseMinor(of(d.id).text, currency) ?? 0));
    final early = docs.any((d) => of(d.id).text.trim().isNotEmpty && d.date.compareTo(_date) > 0);
    return Sheet(title: credit ? 'Record a refund' : incoming ? 'Record money received' : 'Record money paid', children: [
      box(first, currency, left),
      if (docs.length > 1) ...[
        Text('Also for ${_doc.contactName}, if this payment covers more', style: Theme.of(context).textTheme.titleSmall),
        for (final d in docs.skip(1)) box(d, currency, left),
      ],
      DateBox('Date', _date, onChanged: (d) => setState(() => _date = d), error: _checked && early ? 'Must not be before the date of the ${words(_doc.type).lower}' : null),
      Chooser(incoming ? 'Paid into' : 'Paid from', options: accountOptions(wallets, balances: true), value: account, onChanged: (a) => setState(() => _account = a), error: _checked && account == null ? 'Add an account in $currency first.' : null),
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(icon: const Icon(Icons.add_rounded, size: 18), label: const Text('Add account'), onPressed: busy ? null : () async {
          final id = await addWallet(context, ref, currency: currency);
          if (id != null && mounted) setState(() => _account = id);
        }),
      ),
      TextBox('Notes (optional)', _notes, max: 2000, lines: 4),
      Failure(error),
      BusyButton(busy: busy, child: Text('Save ${money(total, currency)}'), onPressed: () async {
        final paid = read(docs, currency, left);
        setState(() => _checked = true);
        if (paid == null || early || account == null) return;
        final ok = await work(() => ref.read(apiProvider).documents.createPayment(entityId: ref.read(entityProvider).id, idempotencyKey: _key, body: PaymentInput(
          date: _date, accountId: Id(account), notes: _notes.text.trim().isEmpty ? null : _notes.text.trim(), documents: [for (final (d, minor) in paid) PaymentInputDocumentsItem(documentId: Id(d.id), amountMinor: PositiveMinor(minor))],
        )));
        if (ok && mounted) done(credit ? 'Refund recorded' : 'Payment recorded');
      }),
    ]);
  }
}

/// Uses a credit on unpaid invoices or bills of the same contact.
class _UseSheet extends ConsumerStatefulWidget {
  const _UseSheet(this.credit);
  final Document credit;

  @override
  ConsumerState<_UseSheet> createState() => _UseSheetState();
}

class _UseSheetState extends ConsumerState<_UseSheet> with Working, _Amounts {
  final _key = newKey();

  /// Kept as it was when opened, so that loading again doesn't change what is being typed.
  List<_Due>? _docs;

  @override
  Widget build(BuildContext context) {
    final credit = widget.credit;
    final currency = credit.currency.value;
    final type = words(credit.type).credits!;
    final w = words(type);
    final provider = documentsProvider((type: type, state: ListDocumentsState.unpaid, contact: credit.contactId.value, q: null));
    return Sheet(title: 'Use ${credit.number ?? 'credit'} on ${w.many.toLowerCase()}', children: [
      Loaded(ref.watch(provider), retry: () => ref.invalidate(provider), builder: (page) {
        final docs = _docs ??= () {
          // One credit goes on an invoice once. The invoice it is about comes first, then the oldest.
          final open = page.items.where((d) => !credit.credits.any((c) => c.documentId.value == d.id.value)).toList().reversed.toList();
          open.sort((a, b) => a.id.value == credit.correctsId ? -1 : b.id.value == credit.correctsId ? 1 : a.issueDate.compareTo(b.issueDate));
          var left = credit.dueMinor.value;
          for (final d in open) {
            final part = min(left, d.dueMinor.value);
            left -= part;
            of(d.id.value, part == 0 ? '' : toText(part, currency));
          }
          return [for (final d in open) _due(d)];
        }();
        if (docs.isEmpty) return Nothing('${credit.contactName} has no other unpaid ${w.many.toLowerCase()}', text: 'The credit stays available for later, or you can record a refund.');
        final left = credit.dueMinor.value - docs.fold<int>(0, (n, d) => n + (parseMinor(of(d.id).text, currency) ?? 0));
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
          for (final d in docs) box(d, currency, 'due'),
          Semantics(liveRegion: true, child: Text(left < 0 ? '${money(-left, currency)} more than is left' : '${money(left, currency)} of the credit stays', style: TextStyle(color: left < 0 ? Theme.of(context).colorScheme.error : Theme.of(context).colorScheme.onSurfaceVariant))),
          Failure(error),
          BusyButton(busy: busy, onPressed: left < 0 ? null : () async {
            final uses = read(docs, currency, 'due');
            setState(() {});
            if (uses == null) return;
            final ok = await work(() => ref.read(apiProvider).documents.applyCredit(entityId: ref.read(entityProvider).id, documentId: credit.id, idempotencyKey: _key, body: ApplyCreditRequest(
              documents: [for (final (d, minor) in uses) ApplyCreditRequestDocumentsItem(documentId: Id(d.id), amountMinor: PositiveMinor(minor))],
            )));
            if (ok && mounted) done('Credit used');
          }, child: const Text('Use credit')),
        ]);
      }),
    ]);
  }
}
