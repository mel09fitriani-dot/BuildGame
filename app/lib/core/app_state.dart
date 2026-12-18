import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api.dart';
import 'config.dart';
import 'engine.dart';
import 'local_db.dart';
import 'models.dart';

/// Single source of truth for the UI. Offline-first: every screen reads local
/// data (SQLite + cached server snapshots) and sync happens in the background.
class AppState extends ChangeNotifier {
  final Api api = Api();
  final LocalDb ldb = LocalDb.instance;
  late final QuizEngine engine = QuizEngine(ldb);
  final FlutterSecureStorage _secure = const FlutterSecureStorage();

  bool booted = false;
  bool syncing = false;
  String? syncMessage;
  Map<String, dynamic>? user;
  Map<String, dynamic>? me; // last server snapshot of /me (verified balances)
  Map<String, dynamic>? rewardInfo; // last server snapshot of /rewards/info
  List<dynamic> myRedemptions = [];
  List<dynamic> transactions = [];
  List<Map<String, Object?>> history = [];
  String avatar = kAvatars.first;
  int questionCount = 0;

  String get userId => (user?['id'] ?? '') as String;
  String get grade => (user?['grade'] ?? 'SMP9') as String;
  String get displayName => (user?['displayName'] ?? '') as String;

  int get verifiedXp => (me?['xp'] as num?)?.toInt() ?? 0;
  int get verifiedSp => (me?['sp'] as num?)?.toInt() ?? 0;
  int get pendingCount => history.where((h) => h['status'] == 'pending').length;
  int get pendingXp => history.where((h) => h['status'] == 'pending').fold<int>(0, (a, h) => a + (h['est_xp'] as int));
  int get pendingSp => history.where((h) => h['status'] == 'pending').fold<int>(0, (a, h) => a + (h['est_sp'] as int));
  int get rejectedCount => history.where((h) => h['status'] == 'rejected').length;
  List<String> get badgeIds => ((me?['badges'] as List?) ?? const []).map((b) => (b as Map)['id'] as String).toList();

  /// Validates and stores the server address typed on the login screen.
  Future<void> setServerUrl(String raw) async {
    var u = raw.trim();
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    final uri = Uri.tryParse(u);
    if (uri == null || uri.scheme != 'https' || uri.host.isEmpty || !uri.host.contains('.')) {
      throw const ApiException(400, 'bad_server', 'Enter the server address starting with https://');
    }
    Api.baseUrl = u;
    await ldb.kvSet('server_url', u);
  }

  Future<void> boot() async {
    try {
      final saved = await ldb.kvGet('server_url');
      if (saved != null && saved.isNotEmpty) Api.baseUrl = saved;
      final token = await _secure.read(key: 'token');
      final u = await ldb.kvJson('user');
      if (token != null && u is Map<String, dynamic>) {
        api.token = token;
        user = u;
        final m = await ldb.kvJson('u:$userId:me');
        if (m is Map<String, dynamic>) me = m;
        final r = await ldb.kvJson('u:$userId:rewards');
        if (r is Map<String, dynamic>) rewardInfo = r;
        myRedemptions = (await ldb.kvJson('u:$userId:redemptions') as List?) ?? [];
        transactions = (await ldb.kvJson('u:$userId:tx') as List?) ?? [];
        avatar = (await ldb.kvGet('u:$userId:avatar')) ?? kAvatars.first;
        await reloadLocal();
      }
    } catch (_) {
      // A broken keystore must never brick the app; the user just signs in again.
      user = null;
    }
    booted = true;
    notifyListeners();
    if (user != null) unawaited(syncNow());
  }

  Future<void> reloadLocal() async {
    if (user == null) return;
    history = await ldb.history(userId);
    questionCount = await ldb.questionCount(grade);
  }

  Future<void> login(String username, String password) async {
    final r = await api.post('/auth/login', {'username': username.trim(), 'password': password}) as Map<String, dynamic>;
    final u = r['user'] as Map<String, dynamic>;
    if (u['role'] != 'student') {
      throw const ApiException(403, 'not_student', 'This app is for students. Administrators use the web dashboard.');
    }
    final token = r['token'] as String;
    await _secure.write(key: 'token', value: token);
    await ldb.kvSetJson('user', u);
    api.token = token;
    user = u;
    me = null;
    rewardInfo = null;
    avatar = (await ldb.kvGet('u:${u['id']}:avatar')) ?? kAvatars.first;
    await reloadLocal();
    notifyListeners();
    unawaited(syncNow());
  }

  Future<void> logout() async {
    await _secure.delete(key: 'token');
    api.token = null;
    user = null;
    me = null;
    rewardInfo = null;
    history = [];
    notifyListeners();
  }

  Future<void> setAvatar(String a) async {
    avatar = a;
    await ldb.kvSet('u:$userId:avatar', a);
    notifyListeners();
  }

  /// Push finished quizzes, refresh questions if the bank changed, refresh balances.
  Future<void> syncNow() async {
    if (user == null || syncing) return;
    syncing = true;
    syncMessage = null;
    notifyListeners();
    try {
      await _pushOutbox();
      await _pullQuestions();
      await _pullProfile();
    } on ApiException catch (e) {
      if (e.status == 401) {
        await logout();
        syncMessage = 'Please sign in again';
      } else {
        syncMessage = e.isNetwork ? 'Offline — progress is saved and will sync later' : e.message;
      }
    } finally {
      syncing = false;
      await reloadLocal();
      notifyListeners();
    }
  }

  Future<void> _pushOutbox() async {
    final rows = await ldb.pendingOutbox(userId);
    for (final row in rows) {
      final id = row['client_id'] as String;
      try {
        final res = await api.post('/sync/session', jsonDecode(row['payload'] as String));
        await ldb.markSynced(id, jsonEncode(res));
      } on ApiException catch (e) {
        // Network trouble, expired login, rate limit or server error: keep it and retry later.
        if (e.isNetwork || e.status == 401 || e.status == 429 || e.status >= 500) rethrow;
        // The server judged this session invalid (too old, wrong grade, ...): it will never be accepted.
        await ldb.markRejected(id, e.message);
      }
    }
  }

  Future<void> _pullQuestions() async {
    final local = await ldb.questionCount(grade);
    final haveVersion = int.tryParse(await ldb.kvGet('u:$userId:qver') ?? '') ?? 0;
    final v = await api.get('/questions/version') as Map<String, dynamic>;
    final serverVersion = (v['version'] as num).toInt();
    if (local > 0 && serverVersion == haveVersion) return;
    final bundle = await api.get('/questions') as Map<String, dynamic>;
    final list = (bundle['questions'] as List).map((e) => Question.fromJson(e as Map<String, dynamic>)).toList();
    await ldb.replaceQuestions(grade, list);
    await ldb.kvSet('u:$userId:qver', (bundle['version'] as num).toInt().toString());
  }

  Future<void> _pullProfile() async {
    final m = await api.get('/me') as Map<String, dynamic>;
    me = m;
    await ldb.kvSetJson('u:$userId:me', m);
    // Keep the account's grade/consent fresh if an administrator changed it.
    user = {...?user, 'grade': m['grade'], 'guardianConsent': m['guardianConsent'], 'displayName': m['displayName']};
    await ldb.kvSetJson('user', user!);
    await refreshRewards();
    final tx = await api.get('/me/transactions?limit=50');
    transactions = tx as List;
    await ldb.kvSetJson('u:$userId:tx', transactions);
  }

  Future<void> refreshRewards() async {
    final r = await api.get('/rewards/info') as Map<String, dynamic>;
    rewardInfo = r;
    await ldb.kvSetJson('u:$userId:rewards', r);
    myRedemptions = await api.get('/rewards/mine') as List;
    await ldb.kvSetJson('u:$userId:redemptions', myRedemptions);
    notifyListeners();
  }

  Future<void> requestRedemption(int tierSp) async {
    await api.post('/rewards/redeem', {'tierSp': tierSp});
    await refreshRewards();
  }

  // ---- finishing a quiz: saved locally first, then synced ----
  Future<Map<String, Object?>> saveFinishedQuiz({
    required String module,
    required String kind,
    String? chapterId,
    required List<QuizItem> items,
    required List<Answer> answers,
    required int startedAt,
    required int finishedAt,
  }) async {
    var correct = 0;
    var xp = 0;
    for (var i = 0; i < items.length; i++) {
      if (answers[i].chosenIndex == items[i].q.correctIndex) {
        correct++;
        xp += items[i].q.points;
      }
    }
    final clientId = newUuid();
    final payload = {
      'clientSessionId': clientId,
      'module': module,
      'kind': kind,
      'grade': grade,
      if (chapterId != null) 'chapterId': chapterId,
      'startedAt': startedAt,
      'finishedAt': finishedAt,
      'answers': answers.map((a) => a.toJson()).toList(),
    };
    final row = <String, Object?>{
      'client_id': clientId,
      'user_id': userId,
      'payload': jsonEncode(payload),
      'status': 'pending',
      'module': module,
      'kind': kind,
      'chapter_id': chapterId,
      'total': items.length,
      'correct': correct,
      'est_xp': xp,
      'est_sp': QuizEngine.estimateSp(correct),
      'duration_sec': ((finishedAt - startedAt) / 1000).round(),
      'finished_at': finishedAt,
    };
    await ldb.insertOutbox(row);
    await ldb.markSeen(userId, items.map((e) => e.q.id).toList(), finishedAt);
    await engine.adapt(userId, module == 'mixed' ? items.first.q.module : module, correct, items.length);
    await reloadLocal();
    notifyListeners();
    return row;
  }

  // ---- progress helpers used by the home / adventure screens ----
  bool _doneSince(String kind, int sinceMs) => history.any((h) => h['kind'] == kind && h['status'] != 'rejected' && (h['finished_at'] as int) >= sinceMs);

  bool get dailyDone => _doneSince('daily', _todayStart());
  bool get missionDone => _doneSince('mission', _todayStart());
  bool get weeklyDone => _doneSince('weekly', weekStartMs(DateTime.now().millisecondsSinceEpoch));

  int _todayStart() {
    final now = DateTime.now().millisecondsSinceEpoch;
    final d = DateTime.fromMillisecondsSinceEpoch(now + kJakartaOffsetMs, isUtc: true);
    return DateTime.utc(d.year, d.month, d.day).millisecondsSinceEpoch - kJakartaOffsetMs;
  }

  /// Which of the last 7 days (oldest first) had at least one finished quiz.
  List<bool> get last7Days {
    final start = _todayStart();
    return List<bool>.generate(7, (i) {
      final from = start - (6 - i) * 86400000;
      final to = from + 86400000;
      return history.any((h) => h['status'] != 'rejected' && (h['finished_at'] as int) >= from && (h['finished_at'] as int) < to);
    });
  }

  int get sessionsThisWeek {
    final ws = weekStartMs(DateTime.now().millisecondsSinceEpoch);
    return history.where((h) => h['status'] != 'rejected' && (h['finished_at'] as int) >= ws).length;
  }

  bool chapterDone(String chapterId) =>
      history.any((h) => h['chapter_id'] == chapterId && h['status'] != 'rejected' && (h['total'] as int) >= 4 && (h['correct'] as int) / (h['total'] as int) >= 0.6);

  ModuleDef get missionModule {
    final day = (DateTime.now().millisecondsSinceEpoch + kJakartaOffsetMs) ~/ 86400000;
    return kModules[day % kModules.length];
  }
}
