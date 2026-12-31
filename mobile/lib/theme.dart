// The colours of the web app (ADR-009, web/src/index.css) as a Material 3 theme.
import 'package:material_ui/material_ui.dart';

class MoneyColors extends ThemeExtension<MoneyColors> {
  const MoneyColors({required this.moneyIn, required this.bar});
  final Color moneyIn;
  final Color bar;

  static MoneyColors of(BuildContext context) => Theme.of(context).extension<MoneyColors>()!;

  @override
  MoneyColors copyWith({Color? moneyIn, Color? bar}) => MoneyColors(moneyIn: moneyIn ?? this.moneyIn, bar: bar ?? this.bar);
  @override
  MoneyColors lerp(MoneyColors? other, double t) => other == null ? this : MoneyColors(moneyIn: Color.lerp(moneyIn, other.moneyIn, t)!, bar: Color.lerp(bar, other.bar, t)!);
}

ThemeData theme(Brightness brightness) {
  final light = brightness == Brightness.light;
  Color pick(int l, int d) => Color(0xff000000 | (light ? l : d));
  final (background, card, muted) = (pick(0xfafafa, 0x0f0f12), pick(0xffffff, 0x18181b), pick(0xf4f4f5, 0x27272a));
  final (text, quiet, border) = (pick(0x18181b, 0xf4f4f5), pick(0x62626b, 0xa8a8b3), pick(0xe4e4e7, 0x2e2e33));
  final (primary, accent, onAccent) = (pick(0x4338ca, 0x4f46e5), pick(0xeef2ff, 0x272554), pick(0x3730a3, 0xc7d2fe));
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xff4338ca), brightness: brightness).copyWith(
    primary: primary, onPrimary: Colors.white, primaryContainer: accent, onPrimaryContainer: onAccent,
    secondary: onAccent, secondaryContainer: accent, onSecondaryContainer: onAccent,
    surface: background, onSurface: text, onSurfaceVariant: quiet, outline: pick(0x8e8e97, 0x71717a), outlineVariant: border,
    surfaceContainerLowest: card, surfaceContainerLow: card, surfaceContainer: card, surfaceContainerHigh: card, surfaceContainerHighest: muted,
    surfaceTint: Colors.transparent, error: pick(0xb91c1c, 0xf87171),
  );
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: background,
    extensions: [MoneyColors(moneyIn: pick(0x047857, 0x34d399), bar: pick(0x4338ca, 0x818cf8))],
    appBarTheme: AppBarTheme(backgroundColor: background, scrolledUnderElevation: 0, centerTitle: false),
    cardTheme: CardThemeData(
      margin: EdgeInsets.zero, elevation: 0, color: card, clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: border)),
    ),
    dividerTheme: DividerThemeData(color: border, space: 1),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(64, 48), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(64, 48), foregroundColor: text, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)))),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: onAccent)),
    inputDecorationTheme: InputDecorationTheme(filled: true, fillColor: card, border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
    listTileTheme: ListTileThemeData(selectedColor: onAccent),
    chipTheme: ChipThemeData(iconTheme: IconThemeData(color: onAccent)),
    floatingActionButtonTheme: FloatingActionButtonThemeData(backgroundColor: primary, foregroundColor: Colors.white),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
  );
}
