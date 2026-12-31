# Myserly for Android and iPhone

One Flutter app for both ([ADR-029](../docs/ADR.md#adr-029)). It uses the API in `../api` and never calculates balances itself.

| Path | What it is |
|---|---|
| `lib/connection.dart` | The server's address, sign-in, and errors in plain words |
| `lib/data.dart` | What the screens load and refresh |
| `lib/motion.dart`, `shaders/` | Everything that moves ([ADR-030](../docs/ADR.md#adr-030)) |
| `lib/screens/` | One file per screen |
| `lib/api/` | Generated from `../docs/openapi.yaml`. Never edit it. |

Run these here, with Flutter 3.50 or newer:

| Command | What it does |
|---|---|
| `flutter run` | Runs the app on a connected phone, using the test site |
| `flutter test` | Runs the tests |
| `flutter build apk` | Makes a file to install on Android, signed for testing only |
| `dart run swagger_parser` | Makes `lib/api` again after the contract changed |

To use the API on your own computer, start it with `npm run dev` in `../api`, connect an Android phone by USB, and run:

```bash
adb reverse tcp:8787 tcp:8787
```

```bash
flutter run --dart-define=MYSERLY_SERVER=http://localhost:8787
```
