import 'dart:convert';

import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/config.dart';
import '../core/models.dart';
import 'widgets.dart';

/// Builds a quiz from the local question bank and runs it. Works fully offline.
Future<void> launchQuiz(
  BuildContext context,
  AppState app, {
  required String? module, // null = mixed
  required String kind,
  required int count,
  String? chapterId,
  int? difficulty,
}) async {
  final messenger = ScaffoldMessenger.of(context);
  final nav = Navigator.of(context);
  final items = await app.engine.build(userId: app.userId, grade: app.grade, module: module, count: count, difficultyOverride: difficulty);
  final needed = kind == 'weekly' ? 15 : (kind == 'practice' ? 1 : 4);
  if (items.length < needed) {
    messenger.showSnackBar(SnackBar(
      content: Text(items.isEmpty
          ? 'No questions downloaded yet. Connect to the internet once to download them.'
          : 'Not enough questions available for this challenge yet (${items.length}/$needed).'),
    ));
    return;
  }
  await nav.push(MaterialPageRoute<void>(
    builder: (_) => QuizScreen(app: app, items: items, module: module ?? 'mixed', kind: kind, chapterId: chapterId),
  ));
}

class QuizScreen extends StatefulWidget {
  final AppState app;
  final List<QuizItem> items;
  final String module;
  final String kind;
  final String? chapterId;
  const QuizScreen({super.key, required this.app, required this.items, required this.module, required this.kind, this.chapterId});
  @override
  State<QuizScreen> createState() => _QuizScreenState();
}

class _QuizScreenState extends State<QuizScreen> {
  late final int _startedAt = DateTime.now().millisecondsSinceEpoch;
  final List<Answer> _answers = [];
  int _index = 0;
  int? _picked; // displayed position
  bool _saving = false;

  QuizItem get _item => widget.items[_index];

  void _pick(int shown) {
    if (_picked != null) return;
    setState(() => _picked = shown);
    _answers.add(Answer(_item.q.id, _item.order[shown]));
  }

  Future<void> _next() async {
    if (_index + 1 < widget.items.length) {
      setState(() {
        _index++;
        _picked = null;
      });
      return;
    }
    setState(() => _saving = true);
    final nav = Navigator.of(context);
    final row = await widget.app.saveFinishedQuiz(
      module: widget.module,
      kind: widget.kind,
      chapterId: widget.chapterId,
      items: widget.items,
      answers: _answers,
      startedAt: _startedAt,
      finishedAt: DateTime.now().millisecondsSinceEpoch,
    );
    widget.app.syncNow(); // fire and forget; result screen watches app state
    if (!mounted) return;
    nav.pushReplacement(MaterialPageRoute<void>(builder: (_) => ResultScreen(app: widget.app, row: row, items: widget.items, answers: _answers)));
  }

  Future<bool> _confirmExit() async {
    final r = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Leave this quiz?'),
        content: const Text('Your answers for this quiz will be lost and no points are earned.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Keep playing')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Leave')),
        ],
      ),
    );
    return r ?? false;
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final q = _item.q;
    final mod = moduleById(q.module);
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final nav = Navigator.of(context);
        if (await _confirmExit()) nav.pop();
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text('${mod.emoji} ${q.subject}'),
          actions: [Padding(padding: const EdgeInsets.only(right: 16), child: Center(child: Text('${_index + 1}/${widget.items.length}')))],
        ),
        body: SafeArea(
          child: Column(children: [
            LinearProgressIndicator(value: (_index + (_picked == null ? 0 : 1)) / widget.items.length),
            Expanded(
              child: ListView(padding: const EdgeInsets.all(16), children: [
                Text(q.text, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 16),
                for (var i = 0; i < _item.order.length; i++) _option(context, i, cs),
                if (_picked != null) ...[
                  const SizedBox(height: 8),
                  Card(
                    color: cs.secondaryContainer,
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(_picked == _item.correctShown ? '✅ Correct!' : '❌ Not quite', style: const TextStyle(fontWeight: FontWeight.w800)),
                        const SizedBox(height: 4),
                        Text(q.explanation),
                      ]),
                    ),
                  ),
                ],
              ]),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _picked == null || _saving ? null : _next,
                  child: Text(_index + 1 == widget.items.length ? 'Finish' : 'Next'),
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _option(BuildContext context, int shown, ColorScheme cs) {
    Color? bg;
    IconData? icon;
    if (_picked != null) {
      if (shown == _item.correctShown) {
        bg = const Color(0xFFCFF3DC);
        icon = Icons.check_circle;
      } else if (shown == _picked) {
        bg = const Color(0xFFFFD5D2);
        icon = Icons.cancel;
      }
    }
    return Card(
      color: bg,
      child: ListTile(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        leading: CircleAvatar(child: Text(String.fromCharCode(65 + shown))),
        title: Text(_item.optionAt(shown), style: TextStyle(color: bg == null ? null : const Color(0xFF1B1D2B))),
        trailing: icon == null ? null : Icon(icon, color: const Color(0xFF1B1D2B)),
        onTap: () => _pick(shown),
      ),
    );
  }
}

class ResultScreen extends StatelessWidget {
  final AppState app;
  final Map<String, Object?> row;
  final List<QuizItem> items;
  final List<Answer> answers;
  const ResultScreen({super.key, required this.app, required this.row, required this.items, required this.answers});

  @override
  Widget build(BuildContext context) {
    final total = row['total'] as int;
    final correct = row['correct'] as int;
    final id = row['client_id'] as String;
    return Scaffold(
      appBar: AppBar(title: const Text('Result'), automaticallyImplyLeading: false),
      body: SafeArea(
        child: ListenableBuilder(
          listenable: app,
          builder: (context, _) {
            final h = app.history.where((e) => e['client_id'] == id).toList();
            final status = h.isEmpty ? 'pending' : h.first['status'] as String;
            return ListView(padding: const EdgeInsets.all(20), children: [
              Center(child: Text('$correct / $total correct', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w900))),
              const SizedBox(height: 12),
              if (status == 'synced') ...[
                Builder(builder: (_) {
                  final res = _decode(h.first['result'] as String?);
                  final sp = (res?['spAwarded'] as num?)?.toInt() ?? 0;
                  final xp = (res?['xpAwarded'] as num?)?.toInt() ?? 0;
                  final flagged = res?['flagged'] == true;
                  return Column(children: [
                    CoinBurst(text: '+$sp SP  •  +$xp XP'),
                    const SizedBox(height: 8),
                    Text(flagged ? 'This quiz was answered too fast to count for points.' : 'Verified by the server ✔', textAlign: TextAlign.center),
                    if (!flagged && sp == 0 && xp == 0) const Text('No new points: these questions were played recently.', textAlign: TextAlign.center),
                    for (final a in ((res?['awards'] as List?) ?? const []).where((a) => (a as Map)['reason'] != 'correct_answers'))
                      Text('🎉 ${(a as Map)['reason']}: +${a['amount']} ${a['kind']}', textAlign: TextAlign.center),
                  ]);
                }),
              ] else if (status == 'rejected') ...[
                Text('The server could not accept this quiz: ${h.first['error'] ?? 'unknown reason'}', textAlign: TextAlign.center),
              ] else ...[
                CoinBurst(text: '≈ +${row['est_sp']} SP  •  +${row['est_xp']} XP'),
                const SizedBox(height: 8),
                Text(
                  app.syncing ? 'Verifying with the server…' : 'Saved on this phone. Points are pending until you are online and the server verifies them; pending points cannot be redeemed.',
                  textAlign: TextAlign.center,
                ),
              ],
              const SizedBox(height: 16),
              const Section('Review'),
              for (var i = 0; i < items.length; i++)
                Card(
                  child: ListTile(
                    leading: Text(answers[i].chosenIndex == items[i].q.correctIndex ? '✅' : '❌', style: const TextStyle(fontSize: 20)),
                    title: Text(items[i].q.text),
                    subtitle: Text('Answer: ${items[i].q.options[items[i].q.correctIndex]}\n${items[i].q.explanation}'),
                  ),
                ),
              const SizedBox(height: 12),
              FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Done')),
            ]);
          },
        ),
      ),
    );
  }

  static Map<String, dynamic>? _decode(String? s) {
    if (s == null) return null;
    try {
      final v = jsonDecode(s);
      return v is Map<String, dynamic> ? v : null;
    } on FormatException {
      return null;
    }
  }
}
