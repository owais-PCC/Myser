# Myserly for Android and iPhone

One Flutter app for both ([ADR-029](../docs/ADR.md#adr-029)). It uses the API in `../api` and never calculates balances itself.

| Path | What it is |
|---|---|
| `lib/connection.dart` | The server's address, sign-in, and errors in plain words |
| `lib/data.dart` | What the screens load and refresh |
| `lib/motion.dart`, `shaders/` | Everything that moves ([ADR-030](../docs/ADR.md#adr-030)) |
| `lib/forms.dart`, `lib/widgets.dart`, `lib/charts.dart` | The pieces screens are built from |
| `lib/receipts.dart`, `lib/scan.dart` | Getting a receipt and reading it on the phone ([ADR-032](../docs/ADR.md#adr-032)) |
| `lib/documents.dart`, `lib/amounts.dart`, `lib/paper.dart` | Invoices: words, line amounts ([ADR-027](../docs/ADR.md#adr-027)) and the PDF |
| `lib/screens/` | One file per screen |
| `test/recorded.json` | Answers of the real server for made-up books, used by the tests |
| `lib/api/` | Generated from `../docs/openapi.yaml`. Never edit it. |

Run these here, with Flutter 3.50 or newer:

| Command | What it does |
|---|---|
| `flutter run` | Runs the app on a connected phone, using the test site |
| `flutter test` | Runs the tests |
| `flutter build apk` | Makes a file to install on Android, signed for testing only |
| `tool/store.sh` | Makes the file for Google Play, for the real version ([PLAY_STORE.md](../docs/PLAY_STORE.md)) |
| `dart run swagger_parser` | Makes `lib/api` again after the contract changed |

To use the API on your own computer, start it with `npm run dev` in `../api`, connect an Android phone by USB, and run:

```bash
adb reverse tcp:8787 tcp:8787
```

```bash
flutter run --dart-define=MYSERLY_SERVER=http://localhost:8787
```

## In the browser

`web/` holds the page around the app when it runs in a browser, at `/app/` ([ADR-051](../docs/ADR.md#adr-051)). `tool/web.sh` builds it into the website. What only a browser needs is in `lib/browser.dart`. Keep `kIsWeb` to the few places where a browser can't do what a phone can, so that both stay the same app.
