import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import '../plan.dart';
import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../documents.dart';
import '../forms.dart';
import '../receipts.dart';
import '../widgets.dart';
import 'plans.dart';

/// Names that fit a household as well as a business. `can` follows "You can" or "They can". Same as web/src/lib/roles.ts.
({String label, String can}) _roleWords(String role) => switch (role) {
  'owner' => (label: 'Owner', can: 'do everything, including deleting these books.'),
  'admin' => (label: 'Admin', can: 'add and change everything, invite people and change settings.'),
  'own' => (label: 'Only their own', can: 'add expenses and income, and see those and what is left of the budgets. No balances, and nothing of the others.'),
  'bookkeeper' => (label: 'Editor', can: 'add and change transactions, budgets and recurring entries.'),
  'viewer' => (label: 'Viewer', can: 'see and download everything, but not change it.'),
  _ => (label: role, can: 'open these books.'),
};
String _of(Object? json) => json! as String;
final _email = RegExp(r'^\S+@\S+\.\S+$');

/// The open books, who can open them, and the person's own login.
class SettingsPage extends ConsumerWidget {
  const SettingsPage({super.key});

  /// The books are gone for this person. Whatever is open about them closes first.
  void _left(BuildContext context, WidgetRef ref, String message) {
    final messenger = ScaffoldMessenger.of(context);
    Navigator.popUntil(context, (route) => route.isFirst);
    ref.invalidate(meProvider);
    say(messenger, message);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final me = ref.watch(meProvider).value;
    return SubPage(
      title: 'Settings',
      child: ListView(padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 32), children: [
        Narrow(
          child: Column(key: ValueKey(entity.id.value), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _Books(entity),
            if (entity.isBusiness) _Business(entity),
            if (entity.isBusiness && entity.taxRegistered) _Rates(entity),
            _Members(entity, me?.id, onLeft: () => _left(context, ref, 'You left ${entity.name}')),
            if (me != null)
              Section(title: 'Your plan', order: 4, padded: true, children: [
                Text(planLine(me.plan)),
                if (me.plan.status == PlanStatus.trial)
                  Align(alignment: Alignment.centerLeft, child: TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => openPage<void>(context, const PlansScreen(first: false)), child: const Text('Change plan'))),
              ]),
            const Padding(padding: EdgeInsets.only(top: 24), child: LegalLinks()),
            // Out of the way: nobody should end up here by accident.
            Padding(
              padding: const EdgeInsets.only(top: 48),
              child: Center(
                child: TextButton(
                  style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant),
                  onPressed: () => openPage<void>(context, _DeletePage(onLeft: (message) => _left(context, ref, message))), child: const Text('Delete books or login'),
                ),
              ),
            ),
          ]),
        ),
      ]),
    );
  }
}

/// Both need something typed, because neither can be undone.
class _DeletePage extends ConsumerWidget {
  const _DeletePage({required this.onLeft});
  final ValueChanged<String> onLeft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    Widget item(String title, String text, String button, VoidCallback onPressed, int order) => Section(title: title, order: order, padded: true, children: [
      Text(text),
      const SizedBox(height: 14),
      OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error), onPressed: onPressed, child: Text(button)),
    ]);
    final books = 'This deletes all accounts, transactions and receipts in ${entity.name}, for everyone who can open it.';
    const login = 'This also deletes every set of books that only you can open, with all transactions and receipts.';
    return SubPage(
      title: 'Delete',
      child: ListView(padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 32), children: [
        Narrow(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Padding(padding: EdgeInsets.fromLTRB(20, 8, 20, 8), child: Text('Deleting is permanent and can’t be undone.')),
            if (entity.role == Role.owner)
              item(entity.name, books, 'Delete these books', () async {
                final gone = await confirm(context, title: 'Delete ${entity.name}?', text: books, action: 'Delete permanently', word: entity.name, run: () => ref.read(apiProvider).entities.deleteEntity(entityId: entity.id));
                if (gone) onLeft('${entity.name} was deleted');
              }, 0),
            item('Your login', login, 'Delete my login', () async {
              final (session, phone) = (ref.read(sessionProvider.notifier), ref.read(phoneProvider));
              if (await confirm(context, title: 'Delete your login?', text: login, action: 'Delete permanently', word: 'delete', run: ref.read(apiProvider).me.deleteMe)) {
                for (final r in await phone.shared()) {
                  await phone.forget(r);
                }
                await session.signOut();
              }
            }, 1),
          ]),
        ),
      ]),
    );
  }
}

class _Books extends ConsumerStatefulWidget {
  const _Books(this.entity);
  final Entity entity;

  @override
  ConsumerState<_Books> createState() => _BooksState();
}

mixin _Saves<W extends ConsumerStatefulWidget> on Working<W> {
  Future<void> save(Id books, Map<String, Object?> values) async {
    FocusScope.of(context).unfocus();
    final messenger = ScaffoldMessenger.of(context);
    final ok = await work(() => ref.read(apiProvider).entities.updateEntity(entityId: books, body: EntityPatch(values)));
    if (!ok) return;
    ref.invalidate(meProvider);
    say(messenger, 'Settings saved');
  }
}

class _BooksState extends ConsumerState<_Books> with Working, _Saves {
  late final _name = TextEditingController(text: widget.entity.name);
  late String _zone = widget.entity.timezone;
  late String? _locked = widget.entity.lockedThrough;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _chooseZone() async {
    var zones = <String>[];
    try {
      zones = [for (final z in await FlutterTimezone.getAvailableTimezones()) z.identifier]..sort();
    } on PlatformException {
      // Then only the one in use is offered.
    }
    if (!mounted) return;
    final chosen = await choose(context, 'Time zone', [for (final z in {_zone, ...zones}) option(z, z.replaceAll('_', ' '))], selected: _zone);
    if (chosen != null) setState(() => _zone = chosen.value);
  }

  @override
  Widget build(BuildContext context) {
    final can = widget.entity.canManage;
    return Section(padded: true, children: [
      TextBox('Name', _name, max: 100, enabled: can, onChanged: (_) => setState(() {}), error: _name.text.trim().isEmpty ? 'Enter a name' : null),
      const SizedBox(height: 12),
      Opens('Currency', widget.entity.currency, onTap: null, help: 'All totals are in this currency.'),
      const SizedBox(height: 12),
      Opens('Time zone', _zone.replaceAll('_', ' '), onTap: can ? _chooseZone : null, help: 'Decides when a new day starts.'),
      const SizedBox(height: 12),
      DateBox('Lock the books through', _locked, onChanged: can ? (d) => setState(() => _locked = d) : null, clear: can ? () => setState(() => _locked = null) : null, help: 'Nothing on or before this date can be added or changed. Clear it to unlock.'),
      Failure(error),
      if (can) ...[
        const SizedBox(height: 14),
        BusyButton(busy: busy, onPressed: _name.text.trim().isEmpty ? null : () => save(widget.entity.id, {'name': _name.text.trim(), 'timezone': _zone, 'locked_through': _locked}), child: const Text('Save')),
      ],
    ]);
  }
}

/// What is printed on invoices, and tax.
class _Business extends ConsumerStatefulWidget {
  const _Business(this.entity);
  final Entity entity;

  @override
  ConsumerState<_Business> createState() => _BusinessState();
}

class _BusinessState extends ConsumerState<_Business> with Working, _Saves {
  late final _details = TextEditingController(text: widget.entity.invoiceDetails);
  late final _number = TextEditingController(text: widget.entity.taxNumber);
  late bool _registered = widget.entity.taxRegistered;

  @override
  void dispose() {
    _details.dispose();
    _number.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final can = widget.entity.canManage;
    final australia = widget.entity.country == 'AU';
    String? text(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    return Section(title: 'Invoices and tax', order: 1, padded: true, children: [
      TextBox('Your details on invoices', _details, max: 1000, lines: 6, enabled: can, help: 'Printed under your business name. For example your address, phone, and the bank account to pay into.'),
      const SizedBox(height: 12),
      TextBox(australia ? 'ABN' : 'Tax number', _number, max: 50, enabled: can),
      SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('Registered for ${australia ? 'GST' : 'sales tax'}'), value: _registered, onChanged: can ? (v) => setState(() => _registered = v) : null),
      Failure(error),
      if (can) BusyButton(busy: busy, child: const Text('Save'), onPressed: () => save(widget.entity.id, {'invoice_details': text(_details), 'tax_number': text(_number), 'tax_registered': _registered})),
    ]);
  }
}

String _treatment(String t) => switch (t) { 'zero_rated' => 'Taxed at 0%', 'exempt' => 'Exempt', _ => 'Taxed' };

class _Rates extends ConsumerStatefulWidget {
  const _Rates(this.entity);
  final Entity entity;

  @override
  ConsumerState<_Rates> createState() => _RatesState();
}

class _RatesState extends ConsumerState<_Rates> with Working {
  @override
  Widget build(BuildContext context) {
    final can = widget.entity.canManage;
    final api = ref.read(apiProvider).tax;
    final quiet = TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant);
    return Section(title: 'Tax rates', order: 2, action: can ? TextButton(onPressed: () => openSheet<void>(context, (_) => const _RateForm()), child: const Text('Add rate')) : null, children: [
      Padding(padding: const EdgeInsets.fromLTRB(20, 10, 20, 6), child: Text('Ask your accountant which ones apply to you. A percentage can’t be edited, so that past invoices stay right: archive the rate and add a new one.', style: quiet)),
      Loaded(ref.watch(taxRatesProvider), retry: () => ref.invalidate(taxRatesProvider), builder: (rates) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (final r in rates.data)
          ListTile(
            contentPadding: const EdgeInsets.only(left: 20, right: 8), title: Text(r.name, style: r.archived ? quiet : null), subtitle: Text([r.treatment == TaxRateTreatment.taxable ? percent(r.ratePpm) : _treatment(_of(r.treatment.toJson())), if (r.archived) 'Archived'].join(' · ')),
            trailing: can ? AtEnd(child: TextButton(onPressed: busy ? null : () => work(() => api.updateTaxRate(entityId: widget.entity.id, taxRateId: r.id, body: TaxRateUpdate(archived: !r.archived))), child: Text(r.archived ? 'Restore' : 'Archive'))) : null,
          ),
        if (can && rates.suggestions.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 10),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Common in your country', style: quiet),
              Wrap(spacing: 8, children: [for (final s in rates.suggestions) ActionChip(label: Text('Add ${s.name}'), onPressed: busy ? null : () => work(() => api.createTaxRate(entityId: widget.entity.id, idempotencyKey: newKey(), body: s)))]),
            ]),
          ),
      ])),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Failure(error)),
    ]);
  }
}

class _RateForm extends ConsumerStatefulWidget {
  const _RateForm();

  @override
  ConsumerState<_RateForm> createState() => _RateFormState();
}

class _RateFormState extends ConsumerState<_RateForm> with Working {
  final _key = newKey();
  final _name = TextEditingController();
  final _percent = TextEditingController();
  TaxRateInputTreatment _kind = TaxRateInputTreatment.taxable;
  bool _checked = false;

  @override
  void dispose() {
    _name.dispose();
    _percent.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final taxable = _kind == TaxRateInputTreatment.taxable;
    final ppm = taxable ? toPpm(_percent.text) ?? 0 : 0;
    final bad = taxable && ppm == 0;
    return Sheet(title: 'Add tax rate', children: [
      TextBox('Name', _name, max: 50, focus: true, onChanged: (_) => setState(() {}), error: _checked && _name.text.trim().isEmpty ? 'Enter a name' : null),
      Chooser('Kind', options: [for (final t in const [TaxRateInputTreatment.taxable, TaxRateInputTreatment.zeroRated, TaxRateInputTreatment.exempt]) option(t, _treatment(_of(t.toJson())))], value: _kind, onChanged: (k) => setState(() => _kind = k)),
      if (taxable) TextBox('Percent', _percent, type: number, max: 10, onChanged: (_) => setState(() {}), error: _checked && bad ? 'Enter above 0, up to 100' : null),
      Failure(error),
      BusyButton(busy: busy, child: const Text('Add'), onPressed: () async {
        setState(() => _checked = true);
        if (_name.text.trim().isEmpty || bad) return;
        final ok = await work(() => ref.read(apiProvider).tax.createTaxRate(entityId: ref.read(entityProvider).id, idempotencyKey: _key, body: TaxRateInput(name: _name.text.trim(), ratePpm: ppm, treatment: _kind)));
        if (ok && mounted) done('Tax rate added');
      }),
    ]);
  }
}

/// Who can open these books. Everyone sees the list; owners and admins manage it.
class _Members extends ConsumerWidget {
  const _Members(this.entity, this.me, {required this.onLeft});
  final Entity entity;
  final String? me;
  final VoidCallback onLeft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final can = entity.canManage;
    final invites = can ? ref.watch(invitesProvider).value ?? const <Invite>[] : const <Invite>[];
    return Section(
      title: 'Members', order: 3, action: can ? TextButton(onPressed: () => openSheet<void>(context, (_) => const InviteForm()), child: const Text('Invite')) : null,
      children: [
        Loaded(ref.watch(membersProvider), retry: () => ref.invalidate(membersProvider), builder: (members) => Column(children: [
          for (final m in members)
            () {
              final self = m.userId == me;
              // Only an owner may change an owner.
              final manageable = can && (m.role != Role.owner || entity.role == Role.owner);
              final removable = self ? members.length > 1 : manageable;
              return ListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 20), title: Text('${m.name}${self ? ' (you)' : ''}'), subtitle: Text(m.email, maxLines: 1, overflow: TextOverflow.ellipsis), trailing: AtEnd(child: Text(_roleWords(_choice(m.role.toJson(), m.sees)).label)),
                onTap: !manageable && !removable ? null : () async {
                  final what = await choose(context, m.name, [if (manageable) option('role', 'Change what they can do'), if (removable) option('remove', self ? 'Leave these books' : 'Remove')]);
                  if (!context.mounted || what == null) return;
                  if (what.value == 'role') return openSheet<void>(context, (_) => _RoleForm(m, self: self));
                  final messenger = ScaffoldMessenger.of(context);
                  final gone = await confirm(
                    context, title: self ? 'Leave ${entity.name}?' : 'Remove ${m.name}?', action: self ? 'Leave' : 'Remove', run: () => ref.read(apiProvider).members.removeMember(entityId: entity.id, userId: m.userId),
                    text: self ? 'You will no longer be able to open these books. To come back, someone has to invite you again. Everything you added stays.' : 'They will no longer be able to open these books. Everything they added stays.',
                  );
                  if (gone) self ? onLeft() : say(messenger, '${m.name} was removed');
                },
              );
            }(),
        ])),
        if (invites.isNotEmpty) ...[
          Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 0), child: Text('Invited, not joined yet', style: Theme.of(context).textTheme.titleSmall)),
          for (final i in invites)
            ListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 20), title: Text(i.email, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text('${_roleWords(_choice(i.role.toJson(), i.sees)).label} · Link works until ${showDate(isoDate(i.expiresAt.toLocal()))}'),
              onTap: () async {
                final what = await choose(context, i.email, [option('link', 'New link'), option('cancel', 'Cancel the invite')]);
                if (!context.mounted || what == null) return;
                if (what.value == 'link') return openSheet<void>(context, (_) => InviteForm(again: i));
                final messenger = ScaffoldMessenger.of(context);
                if (await confirm(context, title: 'Cancel this invite?', text: 'The link for ${i.email} will stop working.', action: 'Cancel invite', run: () => ref.read(apiProvider).members.revokeInvite(entityId: entity.id, inviteId: i.id))) say(messenger, 'Invite cancelled');
              },
            ),
        ],
      ],
    );
  }
}

/// Roles as they are chosen: seeing only one's own entries is a choice like the others (ADR-049).
String _choice(Object? role, Sees sees) => role == 'bookkeeper' && sees == Sees.own ? 'own' : _of(role);
Sees? _seesOf(String choice) => switch (choice) { 'own' => Sees.own, 'bookkeeper' => Sees.all, _ => null };
String _roleOf(String choice) => choice == 'own' ? 'bookkeeper' : choice;

Widget _roles(List<String> roles, String value, {required bool self, required ValueChanged<String> onChanged}) {
  final who = self ? 'You' : 'They';
  return Chooser<String>('What ${who.toLowerCase()} can do', options: [for (final r in roles) option(r, _roleWords(r).label, detail: '$who can ${_roleWords(r).can}')], value: value, onChanged: onChanged, help: '$who can ${_roleWords(value).can}');
}

class _RoleForm extends ConsumerStatefulWidget {
  const _RoleForm(this.member, {required this.self});
  final Member member;
  final bool self;

  @override
  ConsumerState<_RoleForm> createState() => _RoleFormState();
}

class _RoleFormState extends ConsumerState<_RoleForm> with Working {
  late final _before = _choice(widget.member.role.toJson(), widget.member.sees);
  late String _role = _before;

  @override
  Widget build(BuildContext context) {
    final _RoleForm(:member, :self) = widget;
    final entity = ref.watch(entityProvider);
    return Sheet(title: self ? 'What you can do' : 'What ${member.name} can do', children: [
      _roles([if (entity.role == Role.owner) 'owner', 'admin', 'bookkeeper', 'own', 'viewer'], _role, self: self, onChanged: (r) => setState(() => _role = r)),
      if (self && _role != _before) const Text('You can’t undo this yourself. Someone else would have to change it back.'),
      if (!self && _role == 'owner' && _before != 'owner') const Text('They will also be able to remove you.'),
      Failure(error),
      BusyButton(busy: busy, child: const Text('Save'), onPressed: () async {
        if (_role == _before) return Navigator.pop(context);
        final ok = await work(() => ref.read(apiProvider).members.updateMember(entityId: entity.id, userId: member.userId, body: UpdateMemberRequest(role: Role.fromJson(_roleOf(_role)), sees: _seesOf(_role))));
        if (!ok || !mounted) return;
        // My own role decides what I'm shown.
        if (self) ref.invalidate(meProvider);
        done('Saved');
      }),
    ]);
  }
}

/// Adds another person. They get an email, or the link is sent by hand.
class InviteForm extends ConsumerStatefulWidget {
  const InviteForm({super.key, this.again, this.choice = 'bookkeeper'});

  /// What is chosen at first: a role, or 'own'.
  final String choice;

  /// Someone who needs a new link.
  final Invite? again;

  @override
  ConsumerState<InviteForm> createState() => _InviteFormState();
}

class _InviteFormState extends ConsumerState<InviteForm> with Working {
  late final _address = TextEditingController(text: widget.again?.email);
  late String _role = widget.again == null ? widget.choice : _choice(widget.again!.role.toJson(), widget.again!.sees);
  bool _checked = false;
  CreateInviteResponse201? _made;

  @override
  void dispose() {
    _address.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    if (_made case final made?) {
      return Sheet(title: made.emailed ? 'Invitation sent' : 'Send this link', children: [
        Text(made.emailed ? 'We emailed ${made.invite.email}. If nothing arrives, look in their spam folder, or send them this link yourself.' : 'Send it to ${made.invite.email} yourself, for example on WhatsApp.'),
        SelectableText(made.url, style: TextStyle(color: Theme.of(context).colorScheme.onPrimaryContainer)),
        Text('Works once, until ${showDate(isoDate(made.invite.expiresAt.toLocal()))}, and only when they sign in with that address. You won’t see it again, but you can make a new one.', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
        Row(spacing: 10, children: [
          Expanded(child: OutlinedButton(child: const Text('Copy'), onPressed: () async {
            await Clipboard.setData(ClipboardData(text: made.url));
            if (context.mounted) done('Link copied');
          })),
          Expanded(child: FilledButton(child: const Text('Share'), onPressed: () => SharePlus.instance.share(ShareParams(text: 'Join “${entity.name}” on Myserly, and we keep track of our money together: ${made.url}', subject: 'Join ${entity.name} on Myserly')))),
        ]),
      ]);
    }
    final bad = !_email.hasMatch(_address.text.trim());
    return Sheet(title: widget.again == null ? 'Invite someone' : 'New invite link', children: [
      TextBox('Email', _address, max: 254, type: TextInputType.emailAddress, enabled: widget.again == null, focus: widget.again == null, onChanged: (_) => setState(() {}), error: _checked && bad ? 'Enter an email address' : null,
          help: widget.again == null ? 'Use the address of the Google account they sign in with. Next, you get a link to send them.' : 'The earlier link will stop working.'),
      _roles(const ['admin', 'bookkeeper', 'own', 'viewer'], _role, self: false, onChanged: (r) => setState(() => _role = r)),
      Failure(error),
      BusyButton(busy: busy, child: Text(widget.again == null ? 'Invite' : 'Make a new link'), onPressed: () {
        setState(() => _checked = true);
        if (!bad) unawaited(work(() async => _made = await ref.read(apiProvider).members.createInvite(entityId: entity.id, body: CreateInviteRequest(email: _address.text.trim(), role: InviteRole.fromJson(_roleOf(_role)), sees: _seesOf(_role)))));
      }),
    ]);
  }
}
