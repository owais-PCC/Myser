import 'dart:async';
import 'dart:convert';


import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../pdf.dart';
import '../receipts.dart';
import '../theme.dart';
import '../widgets.dart';

/// Chooses a bank's file, shows how it was understood, and brings in its lines. Returns the account. Same as web/src/components/StatementDialog.tsx.
class StatementPage extends ConsumerStatefulWidget {
  const StatementPage({super.key, this.account});
  final String? account;

  @override
  ConsumerState<StatementPage> createState() => _StatementPageState();
}

class _StatementPageState extends ConsumerState<StatementPage> with Working {
  late String? _account = widget.account;
  ({String name, String content})? _file;
  ({String name, Uint8List bytes, bool wrong})? _locked;
  final _password = TextEditingController();
  BankColumns? _columns;
  BankPreview? _preview;
  Object? _problem;
  bool _reading = false, _adjusting = false;
  bool? _all;
  String _key = newKey();

  /// Only the answer to the last question counts.
  int _asked = 0;
  String get _last => 'statement ${ref.read(entityProvider).id.value}';

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    if (_account == null) {
      unawaited(ref.read(storageProvider).read(key: _last).then((last) {
        if (mounted && _account == null && _file == null) setState(() => _account = last);
      }, onError: (_) {}));
    }
  }

  List<Account> get _wallets => [for (final a in ref.read(accountByIdProvider).values) if (a.isWallet && !a.archived) a];
  Account? get _wallet {
    final all = _wallets;
    final base = ref.read(entityProvider).currency;
    return all.where((a) => a.id.value == _account).firstOrNull ?? all.where((a) => a.subtype == 'bank' && a.currency.value == base).firstOrNull ?? all.where((a) => a.subtype == 'bank').firstOrNull ?? all.where((a) => a.subtype == 'credit_card').firstOrNull ?? all.firstOrNull;
  }

  Future<void> _choose() async {
    try {
      final chosen = await ref.read(phoneProvider).statement();
      if (chosen == null || !mounted) return;
      final bytes = await chosen.readAsBytes();
      if (!mounted) return;
      setState(() {
        _preview = null;
        _columns = null;
        _all = null;
        _adjusting = false;
        error = null;
        _problem = null;
        _file = null;
        _locked = null;
        _password.clear();
      });
      if (bytes.length > 20 * 1024 * 1024) throw const Problem('This file is over 20 MB. Download a shorter period from your bank.');
      await _open(chosen.name.length > 200 ? chosen.name.substring(0, 200) : chosen.name, bytes);
    } on Problem catch (e) {
      if (mounted) setState(() => _problem = e);
    } on PlatformException {
      if (mounted) setState(() => _problem = const Problem('The phone couldn’t open this file. Save it to the phone first, then choose it again.'));
    }
  }

  /// A PDF is read here, so that neither it nor its password leaves the phone.
  Future<void> _open(String name, Uint8List bytes, [String? password]) async {
    setState(() => _reading = true);
    try {
      final sent = isPdf(bytes) ? utf8.encode(await ref.read(phoneProvider).pdfWords(bytes, password)) : bytes;
      if (!mounted) return;
      if (sent.length > 1024 * 1024) throw const Problem('This file is over 1 MB. Download a shorter period from your bank.');
      _locked = null;
      _file = (name: name, content: base64Encode(sent));
      await _read();
    } on PasswordNeeded {
      if (mounted) setState(() => _locked = (name: name, bytes: bytes, wrong: password != null));
    } on Problem catch (e) {
      if (mounted) setState(() => _problem = e);
    } finally {
      if (mounted) setState(() => _reading = false);
    }
  }

  /// Asks the server how it understands the file. What is sent changed, so bringing it in is another attempt.
  Future<void> _read() async {
    final (file, account) = (_file, _wallet);
    if (file == null || account == null) return;
    final asked = ++_asked;
    setState(() {
      _reading = true;
      _problem = null;
      _key = newKey();
    });
    try {
      final found = await ref.read(apiProvider).bank.previewBankFile(entityId: ref.read(entityProvider).id, body: BankFile(accountId: account.id, fileName: file.name, content: file.content, columns: _columns));
      if (mounted && asked == _asked) setState(() => _preview = found);
    } catch (e) {
      if (mounted && asked == _asked) {
        setState(() {
          _problem = e;
          _preview = null;
        });
      }
    } finally {
      if (mounted && asked == _asked) setState(() => _reading = false);
    }
  }

  void _change(Map<String, Object?> patch) {
    _columns = BankColumns.fromJson({...(_preview?.columns ?? _columns)!.toJson(), ...patch});
    unawaited(_read());
  }

  Future<void> _save(Account account, BankPreview preview, bool takeAll) async {
    BankImport? saved;
    final ok = await work(() async => saved = await ref.read(apiProvider).bank.importBankFile(entityId: ref.read(entityProvider).id, idempotencyKey: _key, body: BankFileImport(
      accountId: account.id, fileName: _file!.name, content: _file!.content, columns: preview.columns, after: takeAll ? null : preview.balanceDate,
    )));
    if (!ok || !mounted) return;
    unawaited(ref.read(storageProvider).write(key: _last, value: account.id.value));
    done(saved!.lines == 1 ? '1 line is ready to review' : '${saved!.lines} lines are ready to review', account.id.value);
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    ref.watch(accountByIdProvider);
    final account = _wallet;
    final preview = _preview;
    final name = _file?.name ?? _locked?.name;
    // The balance someone stated already includes what came before it. If nothing came after, they want the history.
    final takeAll = _all ?? (preview == null || preview.beforeBalance == preview.newLines);
    final count = preview == null ? 0 : preview.newLines - (takeAll ? 0 : preview.beforeBalance);
    final understood = preview != null && preview.lines > 0;
    return SubPage(
      title: 'Import statement',
      child: Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (_) => account == null ? const Nothing('No account to use', text: 'Add one under More first.') : Column(children: [
        Expanded(
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
            Narrow(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
                Chooser<String>('Which account is it for?', options: accountOptions(_wallets), value: account.id.value, onChanged: busy ? null : (String id) {
                  setState(() {
                    _account = id;
                    _columns = null;
                    _preview = null;
                    _all = null;
                  });
                  unawaited(_read());
                }),
                Semantics(
                  button: true, label: name == null ? 'Choose the file from your bank' : 'Choose another file. Now: $name', excludeSemantics: true, onTap: busy ? null : _choose,
                  child: Springy(
                    onTap: busy ? null : _choose, depth: 0.97,
                    child: Container(
                      padding: EdgeInsets.symmetric(horizontal: 18, vertical: name == null ? 28 : 14),
                      decoration: BoxDecoration(color: scheme.primaryContainer.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(24), border: Border.all(color: scheme.primary.withValues(alpha: 0.35), width: 1.5)),
                      child: Row(spacing: 14, children: [
                        Container(width: 48, height: 48, decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(17)), child: Icon(Icons.upload_file_rounded, color: scheme.onPrimaryContainer)),
                        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(name ?? 'Choose the file from your bank', style: text.titleMedium, maxLines: 2, overflow: TextOverflow.ellipsis),
                          Text(name == null ? 'Excel, CSV, PDF or OFX. Download it from your bank’s website or app first.' : 'Choose another file', style: TextStyle(color: scheme.onSurfaceVariant)),
                        ])),
                      ]),
                    ),
                  ),
                ),
                if (_locked case final locked?) ...[
                  TextBox('Password of this PDF', _password, secret: true, focus: true, onChanged: (_) => setState(() {}),
                    error: locked.wrong && !_reading ? 'That isn’t the password. Try again.' : null, help: 'Your bank sets it, often from your date of birth or ID number. It stays on this phone.'),
                  BusyButton(busy: _reading, onPressed: _password.text.isEmpty ? null : () => _open(locked.name, locked.bytes, _password.text), child: const Text('Open')),
                ],
                Failure(_problem),
                if (_problem != null && _file != null && !_reading) Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: _read, child: const Text('Try again'))),
                if (_reading && preview == null && _locked == null) const Loading(),
                if (preview != null) ..._found(preview, account.currency.value, takeAll),
                Failure(error),
              ]),
            ),
          ]),
        ),
        if (preview != null)
          SafeArea(
            top: false,
            child: Narrow(child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: SizedBox(width: double.infinity, child: BusyButton(
                busy: busy, onPressed: count == 0 || _reading ? null : () => _save(account, preview, takeAll),
                child: Text(!understood ? 'Choose the columns first' : count == 0 ? 'Nothing new in this file' : count == 1 ? 'Bring in 1 line' : 'Bring in $count lines'),
              )),
            )),
          ),
      ])),
    );
  }

  List<Widget> _found(BankPreview p, String currency, bool takeAll) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final quiet = TextStyle(color: scheme.onSurfaceVariant);
    final understood = p.lines > 0;
    final columns = p.columns;
    return [
      if (understood) ...[
        Enter(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${p.newLines == 1 ? '1 new line' : '${p.newLines} new lines'}, ${p.from == p.to ? showDate(p.from!) : '${showDate(p.from!)} to ${showDate(p.to!)}'}', style: text.titleMedium),
          Text([
            '${money(p.inMinor.value, currency)} in', '${money(p.outMinor.value, currency)} out', if (p.lines > p.newLines) '${p.lines - p.newLines} already here', //
          ].join(' · '), style: quiet),
        ])),
        Enter(order: 1, child: Card(margin: EdgeInsets.zero, child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Column(children: [
            for (final l in p.sample)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 7),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 12, children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(l.description.isEmpty ? 'No description' : l.description, maxLines: 1, overflow: TextOverflow.ellipsis), Text(showDate(l.date), style: quiet),
                  ])),
                  AtEnd(child: Text('${l.amountMinor.value > 0 ? '+' : '−'}${money(l.amountMinor.value.abs(), currency)}', style: text.titleSmall?.copyWith(fontFeatures: const [FontFeature.tabularFigures()], color: l.amountMinor.value > 0 ? MoneyColors.of(context).moneyIn : null))),
                ]),
              ),
          ]),
        ))),
        if (p.misfits case final misfits?)
          Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: 8, children: [
            Icon(misfits == 0 ? Icons.check_circle_outline_rounded : Icons.warning_amber_rounded, size: 20, color: misfits == 0 ? MoneyColors.of(context).moneyIn : scheme.error),
            Expanded(child: Text(misfits == 0
                ? 'Every line fits the running balance${p.closing == null ? '' : ', which ends at ${money(p.closing!.balanceMinor.value, currency)}'}.'
                : '${misfits == 1 ? 'In one place' : 'In $misfits places'} the lines don’t add up to the balance in the file. Compare them with your statement before you go on.')),
          ]),
      ] else const Text('We couldn’t tell which columns hold the date and the amount. Choose them below.'),
      if (columns != null && understood && !_adjusting)
        Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => setState(() => _adjusting = true), icon: const Icon(Icons.tune_rounded, size: 18), label: const Text('Something looks wrong'))),
      if (columns != null && (_adjusting || !understood)) ..._fix(p, columns),
      if (understood && p.beforeBalance > 0 && p.balanceDate != null)
        Section(padded: true, inset: 0, children: [
          Text('${p.beforeBalance == p.newLines ? 'All of these are' : p.beforeBalance == 1 ? '1 of these is' : '${p.beforeBalance} of these are'} from up to ${showDate(p.balanceDate!)}, the day you set this account’s balance. That balance already includes them.'),
          const SizedBox(height: 12),
          Toggle(options: const {false: 'Leave out', true: 'Bring in too'}, value: takeAll, onChanged: (v) => setState(() {
            _all = v;
            _key = newKey();
          })),
          if (takeAll) Padding(padding: const EdgeInsets.only(top: 12), child: Text('Adding them changes the balance, so set it again when you’re done.', style: quiet)),
        ]),
    ];
  }

  List<Widget> _fix(BankPreview p, BankColumns now) {
    Widget column(String label, String field, int? value, {bool optional = false}) => Chooser<int>(
      label, value: value ?? (optional ? -1 : null), onChanged: busy ? null : (at) => _change({field: at < 0 ? null : at}),
      options: [if (optional) option(-1, 'None'), for (final (i, name) in p.names.indexed) option(i, name, detail: p.examples.elementAtOrNull(i))],
    );
    return [
      column('Date', 'date', now.date),
      Chooser<String>('Dates such as 03/04 mean', value: now.dayOrder.toJson(), onChanged: busy ? null : (v) => _change({'day_order': v}), options: [option('dmy', '3 April (day first)'), option('mdy', 'March 4 (month first)')]),
      column('Description', 'description', now.description, optional: true),
      Chooser<String>(
        'Money in and out', value: now.amount == null ? 'two' : now.byBalance ? 'balance' : now.reversed ? 'reversed' : 'one',
        options: [option('one', 'One column, minus is out'), option('reversed', 'One column, minus is in'), option('balance', 'One column, the balance tells'), option('two', 'Two columns')],
        onChanged: busy ? null : (v) => _change(v == 'two' ? {'amount': null, 'direction': null, 'reversed': false, 'by_balance': false}
            : {'amount': now.amount ?? now.moneyOut ?? now.moneyIn ?? 0, 'money_in': null, 'money_out': null, 'reversed': v == 'reversed', 'by_balance': v == 'balance', if (v == 'balance') ...{'direction': null, 'balance': now.balance ?? p.names.length - 1}}),
      ),
      column('Balance after each line', 'balance', now.balance, optional: true),
      if (now.amount == null) ...[column('Money out', 'money_out', now.moneyOut), column('Money in', 'money_in', now.moneyIn)]
      else ...[column('Amount', 'amount', now.amount), column('Says debit or credit', 'direction', now.direction, optional: true)],
    ];
  }
}
