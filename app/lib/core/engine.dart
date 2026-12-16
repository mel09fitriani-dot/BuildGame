import 'dart:math';

import 'config.dart';
import 'local_db.dart';
import 'models.dart';

/// Quiz sizes that match the server's minimums for bonuses.
class QuizSize {
  static const int practice = 8;
  static const int daily = 5;
  static const int mission = 5;
  static const int chapter = 5;
  static const int weekly = 15;
}

class QuizEngine {
  QuizEngine(this._db, {Random? random}) : _rng = random ?? Random();
  final LocalDb _db;
  final Random _rng;

  static const int _repeatPenaltyMs = 7 * 24 * 3600 * 1000;

  /// Current target difficulty (1..3) for a module, adapted after every quiz.
  Future<int> targetDifficulty(String userId, String module) async {
    final v = await _db.kvGet('u:$userId:diff:$module');
    return (int.tryParse(v ?? '') ?? 1).clamp(1, 3);
  }

  /// Raise difficulty after a strong result, lower it after a weak one.
  Future<void> adapt(String userId, String module, int correct, int total) async {
    if (total == 0) return;
    final acc = correct / total;
    var d = await targetDifficulty(userId, module);
    if (acc >= 0.8) d += 1;
    if (acc < 0.5) d -= 1;
    await _db.kvSet('u:$userId:diff:$module', d.clamp(1, 3).toString());
  }

  /// Builds a quiz. [module] == null means a mixed quiz spread over all modules.
  /// Questions seen in the last 7 days are strongly deprioritised so players
  /// meet fresh material first; options are shuffled on screen.
  Future<List<QuizItem>> build({
    required String userId,
    required String grade,
    required String? module,
    required int count,
    int? difficultyOverride,
    int nowMs = 0,
  }) async {
    final now = nowMs == 0 ? DateTime.now().millisecondsSinceEpoch : nowMs;
    final seen = await _db.lastSeen(userId);
    final picked = <Question>[];

    if (module != null) {
      final pool = await _db.questionsFor(grade, module: module);
      final target = difficultyOverride ?? await targetDifficulty(userId, module);
      picked.addAll(_rank(pool, target, seen, now).take(count));
    } else {
      final perModule = <String, List<Question>>{};
      for (final m in kModules) {
        final pool = await _db.questionsFor(grade, module: m.id);
        final target = difficultyOverride ?? await targetDifficulty(userId, m.id);
        perModule[m.id] = _rank(pool, target, seen, now);
      }
      var i = 0;
      var progressed = true;
      while (picked.length < count && progressed) {
        progressed = false;
        for (final m in kModules) {
          final list = perModule[m.id]!;
          if (i < list.length && picked.length < count) {
            picked.add(list[i]);
            progressed = true;
          }
        }
        i++;
      }
      picked.shuffle(_rng);
    }
    return picked.map((q) {
      final order = List<int>.generate(q.options.length, (k) => k)..shuffle(_rng);
      return QuizItem(q, order);
    }).toList();
  }

  List<Question> _rank(List<Question> pool, int target, Map<String, int> seen, int now) {
    final scored = <MapEntry<double, Question>>[];
    for (final q in pool) {
      var s = (q.difficulty - target).abs() * 10.0;
      final last = seen[q.id];
      if (last != null) {
        // The more recently it was seen, the bigger the penalty.
        s += 100.0 + (now - last < _repeatPenaltyMs ? 100.0 : 0.0);
      }
      s += _rng.nextDouble();
      scored.add(MapEntry(s, q));
    }
    scored.sort((a, b) => a.key.compareTo(b.key));
    return scored.map((e) => e.value).toList();
  }

  /// Estimated (unverified) rewards shown in the app while waiting for the server.
  static int estimateSp(int correct) => correct * 2;
}

String newUuid() {
  final r = Random.secure();
  final b = List<int>.generate(16, (_) => r.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  String h(int x) => x.toRadixString(16).padLeft(2, '0');
  final s = b.map(h).join();
  return '${s.substring(0, 8)}-${s.substring(8, 12)}-${s.substring(12, 16)}-${s.substring(16, 20)}-${s.substring(20)}';
}
