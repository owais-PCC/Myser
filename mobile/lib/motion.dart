// How the app moves (ADR-030). Everything here stands still when the phone is set to reduce motion.
import 'dart:async';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

bool still(BuildContext context) => MediaQuery.disableAnimationsOf(context);

const settle = Cubic(0.2, 0.9, 0.2, 1);

/// The four colours of the light, from behind the text to the brightest.
@immutable
class Mood {
  const Mood(this.deep, this.body, this.glow, this.light);
  final Color deep, body, glow, light;

  static const start = Mood(Color(0xff17115c), Color(0xff4338ca), Color(0xffff6b57), Color(0xffffc38a));
  static const calm = Mood(Color(0xff0a2552), Color(0xff1f55c9), Color(0xff1fb5c4), Color(0xffc9f4e4));
  static const warm = Mood(Color(0xff43103c), Color(0xffb3245f), Color(0xffff6a3d), Color(0xffffcf70));

  /// Cool while little of the income is spent, warm once all of it is.
  factory Mood.of({required int income, required int spent}) {
    if (income <= 0) return spent <= 0 ? start : lerp(start, warm, 0.5);
    final share = spent / income;
    return share < 0.6 ? lerp(calm, start, (share / 0.6).clamp(0, 1)) : lerp(start, warm, ((share - 0.6) / 0.4).clamp(0, 1));
  }

  /// A quiet version in one hue, for a whole screen with normal text on it.
  factory Mood.soft(Color color, Brightness brightness) {
    final hsl = HSLColor.fromColor(color);
    final light = brightness == Brightness.light;
    Color at(double l) => hsl.withSaturation(min(hsl.saturation, light ? 0.85 : 0.5)).withLightness(l).toColor();
    return light ? Mood(at(0.965), at(0.93), at(0.87), at(0.98)) : Mood(at(0.075), at(0.12), at(0.22), at(0.27));
  }

  static Mood lerp(Mood a, Mood b, double t) =>
      Mood(Color.lerp(a.deep, b.deep, t)!, Color.lerp(a.body, b.body, t)!, Color.lerp(a.glow, b.glow, t)!, Color.lerp(a.light, b.light, t)!);

  @override
  bool operator ==(Object other) => other is Mood && other.deep == deep && other.body == body && other.glow == glow && other.light == light;
  @override
  int get hashCode => Object.hash(deep, body, glow, light);
}

class _MoodTween extends Tween<Mood> {
  _MoodTween({super.end});
  @override
  Mood lerp(double t) => Mood.lerp(begin!, end!, t);
}

/// Drifting light. It comes to rest after a while to spare the battery, and moves again when touched or changed.
class LivingLight extends StatefulWidget {
  const LivingLight(this.mood, {super.key, this.child});
  final Mood mood;
  final Widget? child;

  @override
  State<LivingLight> createState() => _LivingLightState();
}

class _LivingLightState extends State<LivingLight> with SingleTickerProviderStateMixin {
  static Future<ui.FragmentProgram>? _program;
  static const _awake = 14.0, _calming = 5.0;
  final _time = ValueNotifier<double>(3);
  late final Ticker _ticker = createTicker(_tick);
  ui.FragmentShader? _shader;
  Duration _last = Duration.zero;
  double _left = 0;

  @override
  void initState() {
    super.initState();
    // Without the shader, a plain gradient in the same colours stays.
    unawaited((_program ??= ui.FragmentProgram.fromAsset('shaders/light.frag')).then((p) {
      if (mounted) setState(() => _shader = p.fragmentShader());
    }, onError: (_) {}));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _wake();
  }

  @override
  void didUpdateWidget(LivingLight old) {
    super.didUpdateWidget(old);
    if (old.mood != widget.mood) _wake();
  }

  void _wake() {
    if (still(context)) return _ticker.stop();
    _left = _awake + _calming;
    if (!_ticker.isActive) {
      _last = Duration.zero;
      unawaited(_ticker.start());
    }
  }

  void _tick(Duration now) {
    final step = min((now - _last).inMicroseconds / 1e6, 0.05);
    _last = now;
    _left -= step;
    if (_left <= 0) return _ticker.stop();
    _time.value += step * Curves.easeOut.transform((_left / _calming).clamp(0, 1));
  }

  @override
  void dispose() {
    _ticker.dispose();
    _time.dispose();
    _shader?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: (_) => _wake(),
    child: TweenAnimationBuilder<Mood>(
      tween: _MoodTween(end: widget.mood),
      duration: still(context) ? Duration.zero : const Duration(milliseconds: 900),
      curve: Curves.easeInOut,
      builder: (context, mood, child) => RepaintBoundary(child: CustomPaint(painter: _Light(_shader, mood, _time), child: child)),
      child: widget.child,
    ),
  );
}

class _Light extends CustomPainter {
  _Light(this.shader, this.mood, this.time) : super(repaint: time);
  final ui.FragmentShader? shader;
  final Mood mood;
  final ValueNotifier<double> time;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint();
    final shader = this.shader;
    if (shader == null) {
      paint.shader = LinearGradient(begin: Alignment.bottomLeft, end: Alignment.topRight, colors: [mood.deep, mood.body, mood.glow]).createShader(Offset.zero & size);
    } else {
      var i = 0;
      for (final value in [size.width, size.height, time.value, for (final c in [mood.deep, mood.body, mood.glow, mood.light]) ...[c.r, c.g, c.b]]) {
        shader.setFloat(i++, value);
      }
      paint.shader = shader;
    }
    canvas.drawRect(Offset.zero & size, paint);
  }

  @override
  bool shouldRepaint(_Light old) => old.shader != shader || old.mood != mood;
}

/// A figure whose digits roll to their new value.
class Rolling extends StatelessWidget {
  const Rolling(this.text, {super.key, this.style});
  final String text;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final style = DefaultTextStyle.of(context).style.merge(this.style).copyWith(fontFeatures: const [FontFeature.tabularFigures()]);
    if (still(context)) return Text(text, style: style, maxLines: 1);
    final n = text.length;
    return Semantics(
      label: text,
      child: ExcludeSemantics(
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          for (var i = 0; i < n; i++)
            // Counted from the right, so that units stay units when the figure grows.
            if (int.tryParse(text[i]) case final digit?)
              _Digit(digit, style: style, delay: min(n - i, 10), key: ValueKey(n - i))
            else
              Text(text[i], style: style, key: ValueKey('${n - i}${text[i]}')),
        ]),
      ),
    );
  }
}

class _Digit extends StatelessWidget {
  const _Digit(this.digit, {super.key, required this.style, required this.delay});
  final int digit, delay;
  final TextStyle style;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: digit.toDouble()),
    duration: Duration(milliseconds: 500 + 55 * delay),
    curve: settle,
    builder: (context, value, _) {
      final low = value.floor();
      final part = value - low;
      Widget at(int d, double y) => FractionalTranslation(translation: Offset(0, y), child: Text('${d % 10}', style: style, maxLines: 1));
      return ClipRect(child: Stack(children: [at(low, -part), if (part > 0) at(low + 1, 1 - part)]));
    },
  );
}

/// Rises into place when it first appears, a moment after the one before it.
class Enter extends StatefulWidget {
  const Enter({super.key, this.order = 0, required this.child});
  final int order;
  final Widget child;

  @override
  State<Enter> createState() => _EnterState();
}

class _EnterState extends State<Enter> with SingleTickerProviderStateMixin {
  late final int _wait = 45 * min(widget.order, 12);
  late final _controller = AnimationController(vsync: this, duration: Duration(milliseconds: 520 + _wait));
  late final _in = CurvedAnimation(parent: _controller, curve: Interval(_wait / (520 + _wait), 1, curve: settle));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (still(context)) {
      _controller.value = 1;
    } else if (_controller.value == 0) {
      unawaited(_controller.forward());
    }
  }

  @override
  void dispose() {
    _in.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
    opacity: _in,
    child: AnimatedBuilder(animation: _in, builder: (_, child) => Transform.translate(offset: Offset(0, 26 * (1 - _in.value)), child: child), child: widget.child),
  );
}

/// Gives way a little under the finger.
class Springy extends StatefulWidget {
  const Springy({super.key, required this.onTap, this.onLongPress, required this.child, this.label, this.selected, this.depth = 0.93});
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final Widget child;
  final String? label;
  final bool? selected;
  final double depth;

  @override
  State<Springy> createState() => _SpringyState();
}

class _SpringyState extends State<Springy> {
  bool _down = false;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true, button: true, enabled: widget.onTap != null, label: widget.label, selected: widget.selected,
    child: InkResponse(
      onTap: widget.onTap, onLongPress: widget.onLongPress,
      onHighlightChanged: (down) => setState(() => _down = down),
      splashFactory: NoSplash.splashFactory, highlightColor: Colors.transparent, hoverColor: Colors.transparent,
      child: AnimatedScale(
        scale: _down && !still(context) ? widget.depth : 1,
        duration: Duration(milliseconds: _down ? 80 : 420), curve: _down ? Curves.easeOut : Curves.elasticOut,
        child: widget.child,
      ),
    ),
  );
}

/// Shakes its child each time [times] goes up: what was asked for can't be done yet.
class Shake extends StatelessWidget {
  const Shake({super.key, required this.times, required this.child});
  final int times;
  final Widget child;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(end: times.toDouble()),
    duration: still(context) ? Duration.zero : const Duration(milliseconds: 420),
    builder: (_, value, child) {
      final part = value - value.floorToDouble();
      return Transform.translate(offset: Offset(sin(part * pi * 6) * 9 * (1 - part), 0), child: child);
    },
    child: child,
  );
}

/// A choice between a few words, with a thumb that slides to the chosen one.
class Toggle<T> extends StatelessWidget {
  const Toggle({super.key, required this.options, required this.value, required this.onChanged});
  final Map<T, String> options;
  final T value;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final at = options.keys.toList().indexOf(value);
    final n = options.length;
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: scheme.onSurface.withValues(alpha: 0.07), borderRadius: BorderRadius.circular(24)),
      child: Stack(children: [
        Positioned.fill(
          child: AnimatedAlign(
            alignment: Alignment(n == 1 ? 0 : at / (n - 1) * 2 - 1, 0),
            duration: still(context) ? Duration.zero : const Duration(milliseconds: 380), curve: settle,
            child: FractionallySizedBox(
              widthFactor: 1 / n, heightFactor: 1,
              child: DecoratedBox(decoration: BoxDecoration(color: scheme.onSurface, borderRadius: BorderRadius.circular(20))),
            ),
          ),
        ),
        Row(children: [
          for (final MapEntry(:key, value: label) in options.entries)
            Expanded(
              child: Semantics(
                button: true, selected: key == value,
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () {
                    unawaited(HapticFeedback.selectionClick());
                    onChanged(key);
                  },
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 40), alignment: Alignment.center, padding: const EdgeInsets.symmetric(horizontal: 8),
                    child: AnimatedDefaultTextStyle(
                      duration: still(context) ? Duration.zero : const Duration(milliseconds: 240),
                      style: Theme.of(context).textTheme.titleSmall!.copyWith(color: key == value ? scheme.surface : scheme.onSurface),
                      child: FittedBox(fit: BoxFit.scaleDown, child: Text(label)),
                    ),
                  ),
                ),
              ),
            ),
        ]),
      ]),
    );
  }
}

/// Opens a page out of the button that was pressed, and folds it back into it.
class OpenFrom<T> extends PageRouteBuilder<T> {
  OpenFrom(Rect from, WidgetBuilder page, {required Color color, required bool still})
    : super(
        fullscreenDialog: true,
        transitionDuration: Duration(milliseconds: still ? 0 : 480), reverseTransitionDuration: Duration(milliseconds: still ? 0 : 400),
        pageBuilder: (context, _, _) => page(context),
        transitionsBuilder: (context, animation, _, child) => LayoutBuilder(builder: (context, box) {
          final grow = CurvedAnimation(parent: animation, curve: const Cubic(0.3, 0, 0.1, 1), reverseCurve: const Cubic(0.5, 0, 0.7, 0.4));
          final open = RRect.fromRectAndRadius(Offset.zero & box.biggest, Radius.zero);
          final closed = RRect.fromRectAndRadius(from, Radius.circular(from.shortestSide / 2));
          return AnimatedBuilder(
            animation: animation,
            // The same widgets throughout, so that the page keeps what was typed.
            builder: (context, child) => ClipRRect(
              clipper: _Window(RRect.lerp(closed, open, grow.value)!), clipBehavior: grow.value == 1 ? Clip.none : Clip.antiAlias,
              child: ColoredBox(color: color, child: Opacity(opacity: const Interval(0.1, 0.6).transform(animation.value), child: child)),
            ),
            child: child,
          );
        }),
      );
}

class _Window extends CustomClipper<RRect> {
  _Window(this.window);
  final RRect window;
  @override
  RRect getClip(Size size) => window;
  @override
  bool shouldReclip(_Window old) => old.window != window;
}

/// Colour spreads from the bottom of the screen and a tick is drawn on it.
class SavedTick extends StatelessWidget {
  const SavedTick({super.key, required this.color});
  final Color color;
  static const time = Duration(milliseconds: 620);

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: 1), duration: time,
    builder: (_, value, _) => CustomPaint(size: Size.infinite, painter: _Tick(value, color)),
  );
}

class _Tick extends CustomPainter {
  _Tick(this.value, this.color);
  final double value;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final spread = Curves.easeOutCubic.transform((value / 0.6).clamp(0, 1));
    canvas.drawCircle(Offset(size.width / 2, size.height - 40), spread * size.bottomRight(Offset.zero).distance, Paint()..color = color);
    drawPart(canvas, Path()..moveTo(-34, 2)..lineTo(-10, 26)..lineTo(36, -24), const Interval(0.3, 0.85, curve: Curves.easeOutCubic).transform(value), size.center(Offset.zero), 11);
  }

  @override
  bool shouldRepaint(_Tick old) => old.value != value || old.color != color;
}

void drawPart(Canvas canvas, Path path, double part, Offset centre, double width) {
  if (part <= 0) return;
  final metric = path.computeMetrics().first;
  canvas
    ..save()
    ..translate(centre.dx, centre.dy)
    ..drawPath(metric.extractPath(0, metric.length * part), Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = width..strokeCap = StrokeCap.round..strokeJoin = StrokeJoin.round)
    ..restore();
}

/// The M of the app's icon, drawn in one stroke.
class Mark extends StatelessWidget {
  const Mark({super.key, this.size = 56});
  final double size;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: still(context) ? 1 : 0, end: 1), duration: const Duration(milliseconds: 1100), curve: Curves.easeInOutCubic,
    builder: (_, value, _) => CustomPaint(size: Size.square(size), painter: _MarkPainter(value)),
  );
}

class _MarkPainter extends CustomPainter {
  _MarkPainter(this.value);
  final double value;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 2 * 0.86;
    drawPart(canvas, Path()..moveTo(-s, s * 0.8)..lineTo(-s, -s * 0.8)..lineTo(0, s * 0.15)..lineTo(s, -s * 0.8)..lineTo(s, s * 0.8), value, size.center(Offset.zero), size.width * 0.17);
  }

  @override
  bool shouldRepaint(_MarkPainter old) => old.value != value;
}

/// Breathing blocks in place of what is loading.
class Loading extends StatefulWidget {
  const Loading({super.key});
  @override
  State<Loading> createState() => _LoadingState();
}

class _LoadingState extends State<Loading> with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(vsync: this, duration: const Duration(milliseconds: 900), lowerBound: 0.4, value: 0.7);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    still(context) ? _controller.stop() : unawaited(_controller.repeat(reverse: true));
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading',
    child: FadeTransition(
      opacity: _controller,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        child: Column(mainAxisSize: MainAxisSize.min, spacing: 10, children: [
          for (var i = 0; i < 4; i++) Container(height: 56, decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerHighest, borderRadius: BorderRadius.circular(18))),
        ]),
      ),
    ),
  );
}
