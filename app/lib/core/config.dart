/// Build-time server address:
///   flutter build apk --release --dart-define=API_URL=https://your-server.example.com
/// 10.0.2.2 is the host machine as seen from the Android emulator.
class Cfg {
  static const String apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:8080');
}

class LevelDef {
  final String name;
  final int minXp;
  const LevelDef(this.name, this.minXp);
}

/// Display-only mirror of the server rules. The server is authoritative for all points.
const List<LevelDef> kLevels = [
  LevelDef('Beginner', 0),
  LevelDef('Explorer', 500),
  LevelDef('Smart Learner', 1500),
  LevelDef('Genius', 3000),
  LevelDef('Mastermind', 6000),
  LevelDef('Legend', 10000),
];

LevelDef levelFor(int xp) {
  var cur = kLevels.first;
  for (final l in kLevels) {
    if (xp >= l.minXp) cur = l;
  }
  return cur;
}

LevelDef? nextLevel(int xp) {
  for (final l in kLevels) {
    if (xp < l.minXp) return l;
  }
  return null;
}

class ModuleDef {
  final String id;
  final String title;
  final String subtitle;
  final String emoji;
  final int colorValue;
  const ModuleDef(this.id, this.title, this.subtitle, this.emoji, this.colorValue);
}

const List<ModuleDef> kModules = [
  ModuleDef('brain', 'Brain Challenge', 'Math • logic • patterns', '🧠', 0xFF6C4DF6),
  ModuleDef('english', 'English Master', 'Vocabulary • grammar • reading', '📚', 0xFF1E88E5),
  ModuleDef('science', 'Science Explorer', 'Biology • physics • chemistry', '🔬', 0xFF00A884),
  ModuleDef('history', 'History & Geography', 'Indonesia • world • maps', '🌏', 0xFFEF6C00),
  ModuleDef('money', 'Money Smart', 'Saving • budgeting • investing', '💰', 0xFF2E7D32),
  ModuleDef('mystery', 'Mystery Detective', 'Logic • clues • critical thinking', '🕵️', 0xFFC2185B),
];

ModuleDef moduleById(String id) => kModules.firstWhere((m) => m.id == id, orElse: () => kModules.first);

const Map<String, String> kBadgeInfo = {
  'math_genius': 'Math Genius',
  'english_champion': 'English Champion',
  'science_master': 'Science Master',
  'reading_hero': 'Reading Hero',
  'mystery_solver': 'Mystery Solver',
  'financial_expert': 'Financial Expert',
  'consistent_learner': 'Consistent Learner',
};

const List<String> kAvatars = ['🦊', '🐼', '🦁', '🐯', '🐙', '🦉', '🐬', '🚀'];

String gradeTitle(String grade) => grade == 'SMA11' ? 'Senior Quest • Kelas 11 SMA' : 'Junior Quest • Kelas 9 SMP';

String rupiah(num n) {
  final s = n.round().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
    b.write(s[i]);
  }
  return 'Rp$b';
}

const int kJakartaOffsetMs = 7 * 3600 * 1000;

String dayKeyOf(int ms) => DateTime.fromMillisecondsSinceEpoch(ms + kJakartaOffsetMs, isUtc: true).toIso8601String().substring(0, 10);

/// Monday 00:00 (Asia/Jakarta) of the week containing [ms], as epoch ms.
int weekStartMs(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms + kJakartaOffsetMs, isUtc: true);
  final midnight = DateTime.utc(d.year, d.month, d.day);
  final monday = midnight.subtract(Duration(days: d.weekday - 1));
  return monday.millisecondsSinceEpoch - kJakartaOffsetMs;
}
