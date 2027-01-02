// Everything between the app and the server: the address, the saved sign-in, and errors people can read.
import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_web_auth_2/flutter_web_auth_2.dart';
import 'package:http/http.dart' as http;

import 'api/myser_api.dart';
import 'browser.dart';

/// In a browser, the app comes from the server it talks to.
final server = kIsWeb ? Uri.base.origin : const String.fromEnvironment('MYSERLY_SERVER', defaultValue: 'https://myser-test.tezztechnologies-pvtltd.workers.dev');

/// Development with the API on this computer. Email sign-in exists only there.
final isLocal = kIsWeb ? Uri.base.host == 'localhost' : kDebugMode && server.startsWith('http://');

/// Stands for the sign-in in a browser. The browser keeps the real one in a cookie that no script can read (ADR-051).
const _cookie = 'cookie';

const _scheme = 'com.tezztechnologies.myserly';

/// Something went wrong, in words for the person using the app.
class Problem implements Exception {
  const Problem(this.message, {this.code = 'internal'});
  final String message;
  final String code;

  static const offline = Problem('Can’t reach Myserly. Check your connection and try again.', code: 'offline');

  static Problem of(Object? error) => error is Problem ? error : const Problem('Something went wrong. Try again.');

  factory Problem.fromBody(String body) {
    try {
      final json = jsonDecode(body) as Map<String, Object?>;
      final fields = (json['errors'] as List<Object?>? ?? []).map((e) => (e as Map<String, Object?>)['message'] as String);
      return Problem(fields.isEmpty ? json['title'] as String : fields.join('\n'), code: json['code'] as String);
    } catch (_) {
      return Problem.of(null);
    }
  }

  @override
  String toString() => message;
}

final httpProvider = Provider<http.Client>((ref) => http.Client());

/// Adds the sign-in to every request and turns every failure into a [Problem].
class ApiConnection extends http.BaseClient {
  ApiConnection(this._http, this._token, {required this.onSignedOut});
  final http.Client _http;
  final String _token;
  final void Function() onSignedOut;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    if (_token != _cookie) request.headers['Authorization'] = 'Bearer $_token';
    return reach(() async {
      final response = await _http.send(request).timeout(const Duration(seconds: 25));
      if (response.statusCode < 300) return response;
      final body = await response.stream.bytesToString();
      if (response.statusCode == 401) onSignedOut();
      throw Problem.fromBody(body);
    });
  }
}

/// Runs a request, reporting any trouble on the way as being offline.
Future<T> reach<T>(Future<T> Function() request) async {
  try {
    return await request();
  } on Problem {
    rethrow;
  } on Exception {
    throw Problem.offline;
  }
}

final _random = Random.secure();
const _letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
String _randomText(int length) => String.fromCharCodes(List.generate(length, (_) => _letters.codeUnitAt(_random.nextInt(_letters.length))));

/// A UUID sent with everything that is saved, so that trying again never saves it twice.
String newKey() {
  final bytes = List.generate(16, (_) => _random.nextInt(256));
  bytes[6] = bytes[6] & 0x0f | 0x40;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return [(0, 8), (8, 12), (12, 16), (16, 20), (20, 32)].map((part) => hex.substring(part.$1, part.$2)).join('-');
}

/// Small things kept on the phone: the sign-in, and what was open last.
final storageProvider = Provider((ref) => const FlutterSecureStorage());

/// The token of the signed-in user, or null.
final sessionProvider = AsyncNotifierProvider<Session, String?>(Session.new);

class Session extends AsyncNotifier<String?> {
  static const _key = 'session';

  @override
  Future<String?> build() async {
    try {
      final saved = await ref.read(storageProvider).read(key: _key);
      if (!kIsWeb) return saved;
      // Google sends the browser back to a fresh start of the app, so the server says whether someone is signed in.
      final reply = await reach(() => ref.read(httpProvider).get(Uri.parse('$server/auth/get-session')).timeout(const Duration(seconds: 25)));
      if (reply.statusCode != 200) return saved;
      if (jsonDecode(reply.body) == null) return null;
      await ref.read(storageProvider).write(key: _key, value: _cookie);
      return _cookie;
    } on Problem {
      // No connection. The pages say so and offer to try again.
      return ref.read(storageProvider).read(key: _key);
    } on PlatformException {
      return null; // Not readable any more, for example after restoring a backup. Signing in again fixes it.
    }
  }

  Future<void> _start(String token) async {
    await ref.read(storageProvider).write(key: _key, value: token);
    state = AsyncData(token);
  }

  /// Opens the sign-in in the phone's browser. Returns false if the person closed it. See ADR-029.
  Future<bool> signInWith(String provider) async {
    if (kIsWeb) {
      final here = '$server/app/';
      final reply = await _post('/auth/sign-in/social', {'provider': provider, 'callbackURL': here, 'errorCallbackURL': here});
      leaveFor((jsonDecode(reply.body) as Map<String, Object?>)['url'] as String);
      // The page is about to go. Until then the button stays busy.
      await Future<void>.delayed(const Duration(seconds: 20));
      return false;
    }
    final verifier = _randomText(64);
    final challenge = base64Url.encode(sha256.convert(ascii.encode(verifier)).bytes).replaceAll('=', '');
    final String result;
    try {
      result = await FlutterWebAuth2.authenticate(
        url: '$server/auth/app/sign-in?provider=$provider&challenge=$challenge',
        callbackUrlScheme: _scheme,
      );
    } on PlatformException catch (e) {
      if (e.code == 'CANCELED') return false;
      throw const Problem('Couldn’t open the browser to sign in.');
    }
    final answer = Uri.parse(result).queryParameters;
    if (answer['error'] == 'cancelled') return false;
    final code = answer['code'];
    if (code == null) throw const Problem('Sign-in failed. Try again.');
    final reply = await _post('/auth/app/token', {'code': code, 'verifier': verifier});
    await _start((jsonDecode(reply.body) as Map<String, Object?>)['token'] as String);
    return true;
  }

  /// Local development only. The server refuses it anywhere else.
  Future<void> signInLocally(String email, String password, {required bool create}) async {
    final reply = await _post('/auth/${create ? 'sign-up' : 'sign-in'}/email', {'email': email, 'password': password, if (create) 'name': email.split('@').first});
    await _start(kIsWeb ? _cookie : reply.headers['set-auth-token']!);
  }

  Future<http.Response> _post(String path, Map<String, String> body) => reach(() async {
    final reply = await ref.read(httpProvider).post(Uri.parse('$server$path'), headers: {'Content-Type': 'application/json'}, body: jsonEncode(body)).timeout(const Duration(seconds: 25));
    if (reply.statusCode >= 300) throw const Problem('Sign-in failed. Try again.');
    return reply;
  });

  /// Forgets the sign-in here. Also ends it on the server, if that can be reached.
  Future<void> signOut() async {
    final token = state.value;
    await _forget();
    if (token == null) return;
    try {
      await ref.read(httpProvider).post(Uri.parse('$server/auth/sign-out'), headers: {if (token == _cookie) 'Content-Type': 'application/json' else 'Authorization': 'Bearer $token'}, body: token == _cookie ? '{}' : null).timeout(const Duration(seconds: 10));
    } on Exception {
      // Signed out on this phone either way.
    }
  }

  Future<void> _forget() async {
    state = const AsyncData(null);
    await ref.read(storageProvider).deleteAll();
  }

  /// The server no longer accepts [token].
  void expired(String token) {
    if (state.value == token) unawaited(_forget());
  }
}

final apiProvider = Provider<MyserApi>((ref) {
  final token = ref.watch(sessionProvider).value;
  if (token == null) throw StateError('Not signed in');
  final connection = ApiConnection(ref.watch(httpProvider), token, onSignedOut: () => ref.read(sessionProvider.notifier).expired(token));
  return MyserApi(connection, baseUrl: Uri.parse('$server/v1'));
});
