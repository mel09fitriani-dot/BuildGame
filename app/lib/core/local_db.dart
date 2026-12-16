import 'dart:convert';

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import 'models.dart';

/// Local SQLite store. Everything the student needs offline lives here:
/// the downloaded question bank, the outbox of finished quizzes waiting for
/// server validation, and the tiny bits of state used for adaptive difficulty.
class LocalDb {
  LocalDb._();
  static final LocalDb instance = LocalDb._();
  Database? _db;

  Future<Database> get db async => _db ??= await _open();

  Future<Database> _open() async {
    final path = p.join(await getDatabasesPath(), 'smartquest.db');
    return openDatabase(path, version: 1, onCreate: (d, v) async {
      await d.execute('''CREATE TABLE questions(
        id TEXT PRIMARY KEY, module TEXT NOT NULL, subject TEXT NOT NULL, grade TEXT NOT NULL,
        difficulty INTEGER NOT NULL, text TEXT NOT NULL, options TEXT NOT NULL,
        correct_index INTEGER NOT NULL, explanation TEXT NOT NULL, points INTEGER NOT NULL)''');
      await d.execute('CREATE INDEX idx_q_grade ON questions(grade, module)');
      await d.execute('''CREATE TABLE outbox(
        client_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, payload TEXT NOT NULL,
        status TEXT NOT NULL, error TEXT, result TEXT,
        module TEXT NOT NULL, kind TEXT NOT NULL, chapter_id TEXT,
        total INTEGER NOT NULL, correct INTEGER NOT NULL,
        est_xp INTEGER NOT NULL, est_sp INTEGER NOT NULL,
        duration_sec INTEGER NOT NULL, finished_at INTEGER NOT NULL)''');
      await d.execute('CREATE INDEX idx_outbox_user ON outbox(user_id, status, finished_at)');
      await d.execute('''CREATE TABLE seen(
        user_id TEXT NOT NULL, question_id TEXT NOT NULL, last_seen INTEGER NOT NULL, times INTEGER NOT NULL,
        PRIMARY KEY(user_id, question_id))''');
      await d.execute('CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    });
  }

  // ---- key/value (profile cache, reward info cache, avatar, difficulty) ----
  Future<String?> kvGet(String key) async {
    final d = await db;
    final r = await d.query('kv', where: 'key = ?', whereArgs: [key], limit: 1);
    return r.isEmpty ? null : r.first['value'] as String;
  }

  Future<void> kvSet(String key, String value) async {
    final d = await db;
    await d.insert('kv', {'key': key, 'value': value}, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<dynamic> kvJson(String key) async {
    final v = await kvGet(key);
    if (v == null) return null;
    try {
      return jsonDecode(v);
    } on FormatException {
      return null;
    }
  }

  Future<void> kvSetJson(String key, Object value) => kvSet(key, jsonEncode(value));

  // ---- question bank ----
  Future<void> replaceQuestions(String grade, List<Question> list) async {
    final d = await db;
    await d.transaction((t) async {
      await t.delete('questions', where: 'grade = ?', whereArgs: [grade]);
      final b = t.batch();
      for (final q in list) {
        b.insert('questions', q.toRow(), conflictAlgorithm: ConflictAlgorithm.replace);
      }
      await b.commit(noResult: true);
    });
  }

  Future<List<Question>> questionsFor(String grade, {String? module}) async {
    final d = await db;
    final rows = module == null
        ? await d.query('questions', where: 'grade = ?', whereArgs: [grade])
        : await d.query('questions', where: 'grade = ? AND module = ?', whereArgs: [grade, module]);
    return rows.map(Question.fromRow).toList();
  }

  Future<int> questionCount(String grade) async {
    final d = await db;
    final r = await d.rawQuery('SELECT COUNT(*) AS n FROM questions WHERE grade = ?', [grade]);
    return (r.first['n'] as int?) ?? 0;
  }

  // ---- seen questions (avoid repeats) ----
  Future<Map<String, int>> lastSeen(String userId) async {
    final d = await db;
    final rows = await d.query('seen', where: 'user_id = ?', whereArgs: [userId]);
    return {for (final r in rows) r['question_id'] as String: r['last_seen'] as int};
  }

  Future<void> markSeen(String userId, List<String> ids, int nowMs) async {
    final d = await db;
    final b = d.batch();
    for (final id in ids) {
      b.rawInsert(
        'INSERT INTO seen(user_id, question_id, last_seen, times) VALUES (?,?,?,1) '
        'ON CONFLICT(user_id, question_id) DO UPDATE SET last_seen = excluded.last_seen, times = times + 1',
        [userId, id, nowMs],
      );
    }
    await b.commit(noResult: true);
  }

  // ---- outbox / history ----
  Future<void> insertOutbox(Map<String, Object?> row) async {
    final d = await db;
    await d.insert('outbox', row, conflictAlgorithm: ConflictAlgorithm.ignore);
  }

  Future<List<Map<String, Object?>>> pendingOutbox(String userId) async {
    final d = await db;
    return d.query('outbox', where: "user_id = ? AND status = 'pending'", whereArgs: [userId], orderBy: 'finished_at ASC');
  }

  Future<List<Map<String, Object?>>> history(String userId) async {
    final d = await db;
    return d.query('outbox', where: 'user_id = ?', whereArgs: [userId], orderBy: 'finished_at DESC', limit: 500);
  }

  Future<void> markSynced(String clientId, String resultJson) async {
    final d = await db;
    await d.update('outbox', {'status': 'synced', 'result': resultJson, 'error': null}, where: 'client_id = ?', whereArgs: [clientId]);
  }

  Future<void> markRejected(String clientId, String error) async {
    final d = await db;
    await d.update('outbox', {'status': 'rejected', 'error': error}, where: 'client_id = ?', whereArgs: [clientId]);
  }
}
