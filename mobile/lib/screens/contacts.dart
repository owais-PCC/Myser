import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../forms.dart';
import '../money.dart';
import '../theme.dart';
import '../widgets.dart';
import 'documents.dart';

/// Customers and vendors, and who owes whom.
class ContactsPage extends ConsumerStatefulWidget {
  const ContactsPage({super.key});

  @override
  ConsumerState<ContactsPage> createState() => _ContactsPageState();
}

class _ContactsPageState extends ConsumerState<ContactsPage> {
  String _typed = '';

  @override
  Widget build(BuildContext context) {
    final can = ref.watch(entityProvider).canPost;
    return SubPage(
      title: 'Customers and vendors',
      button: can ? AddButton('Add contact', onPressed: () => openSheet<void>(context, (_) => const ContactForm())) : null,
      child: ListView(padding: const EdgeInsets.only(bottom: 104), children: [
        Narrow(
          child: Loaded(ref.watch(contactsProvider), retry: () => ref.invalidate(contactsProvider), builder: (all) {
            if (all.isEmpty) return const Nothing('No contacts yet', icon: Icons.people_outline_rounded, text: 'Add the customers you invoice and the vendors who bill you.');
            final shown = all.where((c) => [c.name, c.email, c.phone].any((v) => v?.toLowerCase().contains(_typed.toLowerCase()) ?? false)).toList();
            Widget group(String? title, Iterable<Contact> list, int order) => Section(title: title, order: order, children: [for (final c in list) _Row(c)]);
            final archived = shown.where((c) => c.archived);
            final active = shown.where((c) => !c.archived);
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (all.length > 8)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                  child: TextField(onChanged: (t) => setState(() => _typed = t.trim()), decoration: const InputDecoration(border: noLabel, hintText: 'Name, email or phone', prefixIcon: Icon(Icons.search_rounded), isDense: true)),
                ),
              if (shown.isEmpty) const Nothing('Nobody matches', icon: Icons.search_off_rounded),
              if (active.isNotEmpty) group(null, active, 0),
              if (archived.isNotEmpty) group('Archived', archived, 2),
            ]);
          }),
        ),
      ]),
    );
  }
}

/// What is open between us, each with the list that shows it.
List<({String label, int minor, DocumentType type})> _open(Contact c) => [
  if (c.receivableMinor.value > 0) (label: 'Owes you', minor: c.receivableMinor.value, type: DocumentType.invoice),
  if (c.receivableMinor.value < 0) (label: 'In credit', minor: -c.receivableMinor.value, type: DocumentType.creditNote),
  if (c.payableMinor.value > 0) (label: 'You owe', minor: c.payableMinor.value, type: DocumentType.bill),
  if (c.payableMinor.value < 0) (label: 'Owes you a credit of', minor: -c.payableMinor.value, type: DocumentType.vendorCredit),
];

class _Row extends ConsumerWidget {
  const _Row(this.contact);
  final Contact contact;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = contact;
    final currency = ref.watch(entityProvider).currency;
    final scheme = Theme.of(context).colorScheme;
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
      leading: ExcludeSemantics(
        child: Container(
          width: 44, height: 44, alignment: Alignment.center, decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(16)),
          child: Text(c.name.characters.first.toUpperCase(), style: TextStyle(color: scheme.onPrimaryContainer, fontWeight: FontWeight.w600, fontSize: 18), textScaler: TextScaler.noScaling),
        ),
      ),
      title: Text(c.name, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text([if (c.isCustomer) 'Customer', if (c.isVendor) 'Vendor', ?(c.email ?? c.phone)].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis),
      trailing: AtEnd(child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
        for (final o in _open(c).take(1)) ...[
          Text(money(o.minor, currency), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
          Text(o.label, style: TextStyle(color: scheme.onSurfaceVariant)),
        ],
      ])),
      onTap: () => openSheet<void>(context, (_) => _ContactSheet(c.id.value)),
    );
  }
}

class _ContactSheet extends ConsumerWidget {
  const _ContactSheet(this.id);
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = ref.watch(contactsProvider).value?.where((c) => c.id.value == id).firstOrNull;
    final entity = ref.watch(entityProvider);
    if (c == null) return const SizedBox.shrink();
    Widget about(String label, String? value) => value == null ? const SizedBox.shrink() : Line(label, value, padding: EdgeInsets.zero);
    void list(DocumentType type) => openPage<void>(context, DocumentsPage(title: c.name, type: type, contact: c.id.value));
    return Sheet(title: c.name, children: [
      for (final o in _open(c)) OutlinedButton(onPressed: () => list(o.type), child: Text('${o.label} ${money(o.minor, entity.currency)}')),
      about('Email', c.email), about('Phone', c.phone), about('Address', c.address), about(entity.country == 'AU' ? 'ABN' : 'Tax number', c.taxNumber), //
      if (c.paymentTermsDays != null) about('Days to pay', '${c.paymentTermsDays}'), about('Notes', c.notes),
      Row(spacing: 10, children: [
        if (c.isCustomer) Expanded(child: OutlinedButton(onPressed: () => list(DocumentType.invoice), child: const Text('Invoices'))),
        if (c.isVendor) Expanded(child: OutlinedButton(onPressed: () => list(DocumentType.bill), child: const Text('Bills'))),
      ]),
      if (entity.canPost) FilledButton(onPressed: () => openSheet<void>(context, (_) => ContactForm(contact: c)), child: const Text('Edit')),
    ]);
  }
}

/// Adds or edits a customer or vendor. Closes with the saved contact.
class ContactForm extends ConsumerStatefulWidget {
  const ContactForm({super.key, this.contact});
  final Contact? contact;

  @override
  ConsumerState<ContactForm> createState() => _ContactFormState();
}

class _ContactFormState extends ConsumerState<ContactForm> with Working {
  final _key = newKey();
  late final _old = widget.contact;
  late final _name = TextEditingController(text: _old?.name), _email = TextEditingController(text: _old?.email), _phone = TextEditingController(text: _old?.phone);
  late final _address = TextEditingController(text: _old?.address), _tax = TextEditingController(text: _old?.taxNumber), _notes = TextEditingController(text: _old?.notes);
  late final _terms = TextEditingController(text: _old?.paymentTermsDays?.toString());
  bool _checked = false;

  @override
  void dispose() {
    for (final c in [_name, _email, _phone, _address, _tax, _notes, _terms]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _send(String message, Future<Contact> Function(ContactsClient api, Id books) send) async {
    Contact? saved;
    final ok = await work(() async => saved = await send(ref.read(apiProvider).contacts, ref.read(entityProvider).id));
    if (ok && mounted) done(message, saved);
  }

  @override
  Widget build(BuildContext context) {
    String? text(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    final email = text(_email);
    final terms = text(_terms) == null ? null : int.tryParse(text(_terms)!);
    final badEmail = email != null && !RegExp(r'^\S+@\S+\.\S+$').hasMatch(email);
    final badTerms = text(_terms) != null && (terms == null || terms < 0 || terms > 365);
    void changed(String _) => setState(() {});
    return Sheet(title: _old == null ? 'Add contact' : 'Edit contact', children: [
      TextBox('Name', _name, max: 100, capital: TextCapitalization.words, focus: _old == null, onChanged: changed, error: _checked && text(_name) == null ? 'Enter a name' : null),
      TextBox('Email', _email, max: 254, type: TextInputType.emailAddress, onChanged: changed, error: _checked && badEmail ? 'Not an email address' : null),
      TextBox('Phone', _phone, max: 50, type: TextInputType.phone),
      TextBox('Address', _address, max: 500, lines: 4, capital: TextCapitalization.words),
      Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 10, children: [
        Expanded(child: TextBox(ref.watch(entityProvider).country == 'AU' ? 'ABN' : 'Tax number', _tax, max: 50)),
        Expanded(child: TextBox('Days to pay', _terms, max: 3, hint: '14', type: TextInputType.number, onChanged: changed, error: _checked && badTerms ? '0 to 365' : null)),
      ]),
      TextBox('Notes', _notes, max: 2000, lines: 4, help: 'Only for you. Never printed.'),
      Failure(error),
      BusyButton(busy: busy, child: const Text('Save'), onPressed: () {
        setState(() => _checked = true);
        final name = text(_name);
        if (name == null || badEmail || badTerms) return;
        unawaited(_send('Saved', (api, books) => _old == null
            ? api.createContact(entityId: books, idempotencyKey: _key, body: ContactInput(name: name, email: email, phone: text(_phone), address: text(_address), taxNumber: text(_tax), paymentTermsDays: terms, notes: text(_notes)))
            : api.updateContact(entityId: books, contactId: _old.id, body: ContactPatch({'name': name, 'email': email, 'phone': text(_phone), 'address': text(_address), 'tax_number': text(_tax), 'payment_terms_days': terms, 'notes': text(_notes)}))));
      }),
      if (_old case final old?)
        OutlinedButton(
          onPressed: busy ? null : () => _send(old.archived ? 'Restored' : 'Archived', (api, books) => api.updateContact(entityId: books, contactId: old.id, body: ContactUpdate(archived: !old.archived))),
          child: Text(old.archived ? 'Restore' : 'Archive'),
        ),
    ]);
  }
}
