import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../amounts.dart';
import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../documents.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../widgets.dart';
import 'contacts.dart';
import 'document.dart';
import 'settings.dart';

class _Line {
  _Line({String description = '', String quantity = '1', String price = '', this.account, this.rate})
    : description = TextEditingController(text: description), quantity = TextEditingController(text: quantity), price = TextEditingController(text: price);
  final TextEditingController description, quantity, price;
  String? account, rate;

  void dispose() {
    for (final c in [description, quantity, price]) {
      c.dispose();
    }
  }
}

/// A new invoice, bill or credit, a copy of one ([from]), a credit for one ([about]), an invoice made from an [estimate], or a [draft] to change.
class DocumentEdit extends ConsumerStatefulWidget {
  const DocumentEdit({super.key, required this.type, this.draft, this.from, this.about, this.estimate});
  final DocumentType type;
  final Document? draft, from, about, estimate;

  @override
  ConsumerState<DocumentEdit> createState() => _DocumentEditState();
}

class _DocumentEditState extends ConsumerState<DocumentEdit> {
  @override
  Widget build(BuildContext context) {
    final title = '${widget.draft == null ? 'New' : 'Edit'} ${words(widget.type).lower}';
    void retry() {
      ref
        ..invalidate(accountsProvider)
        ..invalidate(contactsProvider)
        ..invalidate(taxRatesProvider);
    }

    return SubPage(
      title: title,
      child: Loaded(ref.watch(accountsProvider), retry: retry, builder: (accounts) => Loaded(ref.watch(contactsProvider), retry: retry, builder: (contacts) => Loaded(ref.watch(taxRatesProvider), retry: retry, builder: (rates) => _Form(widget, accounts, contacts, rates.data)))),
    );
  }
}

class _Form extends ConsumerStatefulWidget {
  const _Form(this.page, this.accounts, this.contacts, this.rates);
  final DocumentEdit page;
  final List<Account> accounts;
  final List<Contact> contacts;
  final List<TaxRate> rates;

  @override
  ConsumerState<_Form> createState() => _FormState();
}

class _FormState extends ConsumerState<_Form> with Working {
  static const _terms = 14;

  /// How many days an estimate is valid.
  static const _valid = 30;
  final _key = newKey();
  final _top = ScrollController();
  // Someone else may save this draft meanwhile. The server then refuses this version instead of losing theirs.
  late final _draft = widget.page.draft;
  late final _source = _draft ?? widget.page.from ?? widget.page.estimate;
  late final _type = widget.page.type;
  late final _w = words(_type);
  late final _offer = _type == DocumentType.estimate;
  late final bool _taxed = ref.read(entityProvider).taxRegistered;
  late final _number = TextEditingController(text: _draft?.number);
  late final _notes = TextEditingController(text: widget.page.about == null ? _source?.notes : null);
  late final List<_Line> _lines = [
    for (final l in _source?.lines ?? const <DocumentLinesItem>[]) _Line(description: l.description, quantity: l.quantity, price: l.unitPrice, account: l.accountId.value, rate: _taxed ? l.taxRateId : null), //
    if (_source == null) _blank(),
  ];
  late String? _contact = _source == null || (_draft == null && widget.contacts.any((c) => c.id.value == _source.contactId.value && c.archived)) ? null : _source.contactId.value;
  late String? _corrects = widget.page.about?.id.value ?? _draft?.correctsId;
  late String _issued = _draft?.issueDate ?? today();
  late String _due = _draft?.dueDate ?? addDays(_issued, _termsOf(_contact));
  late bool _ownDue = _draft != null;
  late bool _inclusive = _source?.taxInclusive ?? false;
  bool _checked = false;

  @override
  void dispose() {
    for (final l in _lines) {
      l.dispose();
    }
    for (final c in [_number, _notes, _top]) {
      c.dispose();
    }
    super.dispose();
  }

  int _termsOf(String? id) => _offer ? _valid : widget.contacts.where((c) => c.id.value == id).firstOrNull?.paymentTermsDays ?? _terms;

  _Line _blank([_Line? like]) => _Line(
    account: like?.account ?? (_w.sale ? widget.accounts.where((a) => a.type == AccountType.income && !a.archived).firstOrNull?.id.value : null),
    rate: like != null ? like.rate : _taxed ? widget.rates.where((r) => !r.archived).firstOrNull?.id.value : null,
  );

  void _suggestDue([int? terms]) {
    if (!_ownDue) _due = addDays(_issued, terms ?? _termsOf(_contact));
  }

  Future<void> _chooseContact() async {
    final chosen = await choose(context, _w.contact, [
      option('', 'Add someone new', leading: const Icon(Icons.person_add_alt_rounded)), for (final c in widget.contacts) if (!c.archived || c.id.value == _contact) option(c.id.value, c.name, detail: c.email), //
    ], selected: _contact);
    if (chosen == null || !mounted) return;
    var id = chosen.value;
    int? terms;
    if (id.isEmpty) {
      final added = await openSheet<Contact>(context, (_) => const ContactForm());
      if (added == null || !mounted) return;
      (id, terms) = (added.id.value, _offer ? _valid : added.paymentTermsDays ?? _terms);
    }
    setState(() {
      if (id != _contact) _corrects = null;
      _contact = id;
      _suggestDue(terms);
    });
  }

  /// The same calculation as the server's, so what is shown here is what will be saved.
  ({String? quantity, String? price, int net, int tax}) _read(_Line l, String currency) {
    final quantity = decimal(l.quantity.text.trim().isEmpty ? '1' : l.quantity.text, wholeDigits: 9);
    final price = decimal(l.price.text, wholeDigits: 12, negative: true);
    if (quantity == null || price == null) return (quantity: quantity, price: price, net: 0, tax: 0);
    final amounts = lineAmounts(quantity: quantity, unitPrice: price, currency: currency, ratePpm: widget.rates.where((r) => r.id.value == l.rate).firstOrNull?.ratePpm ?? 0, taxInclusive: _taxed && _inclusive);
    return (quantity: quantity, price: price, net: amounts.net, tax: amounts.tax);
  }

  Future<void> _save(String currency) async {
    setState(() => _checked = true);
    final read = [for (final l in _lines) _read(l, currency)];
    final complete = _contact != null && (_w.credits != null || _due.compareTo(_issued) >= 0) && //
        _lines.indexed.every((l) => l.$2.description.text.trim().isNotEmpty && l.$2.account != null && read[l.$1].quantity != null && read[l.$1].price != null);
    if (!complete) return setState(() => error = const Problem('Check the fields marked in red.'));
    String? text(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    final lines = [for (final (i, l) in _lines.indexed) DocumentLineInput(description: l.description.text.trim(), quantity: read[i].quantity!, unitPrice: read[i].price!, accountId: Id(l.account!), taxRateId: l.rate)];
    final api = ref.read(apiProvider).documents;
    final books = ref.read(entityProvider).id;
    final (due, corrects) = _w.credits == null ? (_due, null) : (null, _corrects);
    final inclusive = _taxed && _inclusive;
    Document? saved;
    final ok = await work(() async => saved = _draft == null
        ? await api.createDocument(entityId: books, idempotencyKey: _key, body: DocumentInput(type: _type, contactId: Id(_contact!), number: text(_number), issueDate: _issued, dueDate: due, correctsId: corrects, estimateId: widget.page.estimate?.id.value, taxInclusive: inclusive, notes: text(_notes), lines: lines))
        : await api.updateDocument(entityId: books, documentId: _draft.id, body: DocumentUpdate(revision: _draft.revision, type: _type, contactId: Id(_contact!), number: text(_number), issueDate: _issued, dueDate: due, correctsId: corrects, taxInclusive: inclusive, notes: text(_notes), lines: lines)));
    if (!ok || !mounted) return;
    if (_draft != null) return done(_offer ? 'Estimate saved' : 'Draft saved');
    final messenger = ScaffoldMessenger.of(context);
    unawaited(Navigator.pushReplacement(context, MaterialPageRoute<void>(builder: (_) => DocumentPage(saved!.id.value))));
    say(messenger, _offer ? 'Estimate saved' : 'Draft saved');
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final currency = entity.currency;
    final read = [for (final l in _lines) _read(l, currency)];
    final (net, tax) = (read.fold(0, (n, l) => n + l.net), read.fold(0, (n, l) => n + l.tax));
    final scheme = Theme.of(context).colorScheme;
    final categories = widget.accounts.where((a) => a.isCategory(_w.sale ? AccountType.income : AccountType.expense) || (!_w.sale && a.type == AccountType.asset && a.subtype == 'other' && a.currency.value == currency));
    void changed(String _) => setState(() => error = null);
    final early = _due.compareTo(_issued) < 0;
    return Column(children: [
      Expanded(
        child: ListView(controller: _top, keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, padding: const EdgeInsets.only(bottom: 24), children: [
          Narrow(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
                  if (widget.page.estimate case final e?) Text('Filled in from estimate ${e.number}. Change what turned out differently, then save.', style: TextStyle(color: scheme.onSurfaceVariant)),
                  if (_offer && (_draft?.state == DocumentState.accepted || _draft?.state == DocumentState.declined)) Text('${_draft!.contactName} already ${_draft.state.toJson()} this. If you change it, it waits for a new answer.', style: TextStyle(color: scheme.onSurfaceVariant)),
                  Opens(_w.contact, widget.contacts.where((c) => c.id.value == _contact).firstOrNull?.name, onTap: _chooseContact, error: _checked && _contact == null ? 'Choose a ${_w.contact.toLowerCase()}' : null),
                  Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
                    Expanded(child: DateBox('Date', _issued, onChanged: (d) => setState(() {
                      _issued = d;
                      _suggestDue();
                    }))),
                    if (_w.credits == null)
                      Expanded(child: DateBox(_offer ? 'Valid until' : 'Due', _due, error: _checked && early ? 'Before the date' : null, onChanged: (d) => setState(() {
                        _due = d;
                        _ownDue = true;
                      }))),
                  ]),
                  if (_w.credits != null) _About(_w.credits!, contact: _contact, value: _corrects, known: widget.page.about, onChanged: (id) => setState(() => _corrects = id)),
                  TextBox('${_w.one} number', _number, max: 50, hint: _w.sale ? 'Next number' : 'From the vendor', capital: TextCapitalization.characters, help: _w.sale ? 'Leave it empty to get the next number.' : null),
                ]),
              ),
              for (final (i, l) in _lines.indexed)
                Section(key: ObjectKey(l), order: i, title: _lines.length == 1 ? 'What for' : 'Line ${i + 1}', padded: true, action: _lines.length == 1 ? null : IconButton(tooltip: 'Remove line ${i + 1}', icon: const Icon(Icons.close_rounded, size: 20), onPressed: () {
                  setState(() => _lines.removeAt(i));
                  // Its fields are still on the screen until the next frame.
                  WidgetsBinding.instance.addPostFrameCallback((_) => l.dispose());
                }), children: [
                  TextBox('Description', l.description, max: 500, lines: 4, onChanged: changed, error: _checked && l.description.text.trim().isEmpty ? 'Describe it' : null),
                  const SizedBox(height: 10),
                  Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
                    Expanded(flex: 2, child: TextBox('Quantity', l.quantity, type: number, max: 20, onChanged: changed, error: _checked && read[i].quantity == null ? 'Not a number' : null)),
                    Expanded(flex: 3, child: TextBox('Unit price', l.price, type: const TextInputType.numberWithOptions(decimal: true, signed: true), hint: '0', max: 24, onChanged: changed, error: _checked && read[i].price == null ? 'Enter a price' : null)),
                  ]),
                  const SizedBox(height: 10),
                  Chooser('Category', options: accountOptions(categories, selected: l.account), value: l.account, onChanged: (a) => setState(() => l.account = a), error: _checked && l.account == null ? 'Choose a category' : null),
                  if (_taxed) ...[
                    const SizedBox(height: 10),
                    Chooser<String?>('Tax', options: [option(null, 'No tax'), for (final r in widget.rates) if (!r.archived || r.id.value == l.rate) option(r.id.value, rateName(r.name, r.ratePpm))], value: l.rate, onChanged: (r) => setState(() => l.rate = r)),
                  ],
                  const SizedBox(height: 10),
                  Line('Amount', money(read[i].net + (_taxed && _inclusive ? read[i].tax : 0), currency), padding: EdgeInsets.zero),
                ]),
              if (_lines.length < 50)
                Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 0), child: Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => setState(() => _lines.add(_blank(_lines.last))), icon: const Icon(Icons.add_rounded), label: const Text('Add a line')))),
              if (_taxed)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: widget.rates.any((r) => !r.archived)
                      ? SwitchListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 4), title: const Text('Prices include tax'), value: _inclusive, onChanged: (v) => setState(() => _inclusive = v))
                      : Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => openPage<void>(context, const SettingsPage()), child: const Text('Add your tax rates in the settings first'))),
                ),
              Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 0), child: TextBox(_w.sale ? 'Message on the ${_w.lower}' : 'Notes', _notes, max: 2000, lines: 5)),
            ]),
          ),
        ]),
      ),
      // The total stays in sight while lines are added.
      DecoratedBox(
        decoration: BoxDecoration(color: scheme.surface, border: Border(top: BorderSide(color: scheme.outlineVariant))),
        child: SafeArea(
          top: false,
          child: Narrow(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 16, 12),
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 8, children: [
                Failure(error),
                Row(spacing: 16, children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(_taxed ? 'Total with ${money(tax, currency)} tax' : 'Total', style: TextStyle(color: scheme.onSurfaceVariant)),
                      FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Rolling(money(net + tax, currency), style: Theme.of(context).textTheme.titleLarge)),
                    ]),
                  ),
                  SizedBox(width: 150, child: BusyButton(busy: busy, onPressed: () => _save(currency), child: Text(_offer ? 'Save' : 'Save draft'))),
                ]),
              ]),
            ),
          ),
        ),
      ),
    ]);
  }
}

/// Which invoice or bill a credit is about.
class _About extends ConsumerWidget {
  const _About(this.type, {required this.contact, required this.value, required this.known, required this.onChanged});
  final DocumentType type;
  final String? contact, value;
  final Document? known;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final label = 'For ${words(type).lower}';
    if (contact == null) return Opens(label, null, onTap: null);
    final recent = ref.watch(documentsProvider((type: type, state: null, contact: contact, q: null))).value?.items ?? const <DocumentSummary>[];
    final options = [
      option<String?>(null, 'None in particular'),
      for (final d in recent)
        if (d.state != DocumentSummaryState.draft && d.state != DocumentSummaryState.void2) option<String?>(d.id.value, '${d.number ?? showDate(d.issueDate)} · ${money(d.totalMinor.value, d.currency.value)}'),
    ];
    if (known case final k? when value == k.id.value && !options.any((o) => o.value == value)) options.add(option(k.id.value, k.number ?? showDate(k.issueDate)));
    return Chooser<String?>(label, options: options, value: value, onChanged: onChanged);
  }
}
