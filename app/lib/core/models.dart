import 'dart:convert';

class Question {
  final String id;
  final String module;
  final String subject;
  final String grade;
  final int difficulty;
  final String text;
  final List<String> options;
  final int correctIndex;
  final String explanation;
  final int points;

  const Question({
    required this.id,
    required this.module,
    required this.subject,
    required this.grade,
    required this.difficulty,
    required this.text,
    required this.options,
    required this.correctIndex,
    required this.explanation,
    required this.points,
  });

  factory Question.fromJson(Map<String, dynamic> j) => Question(
        id: j['id'] as String,
        module: j['module'] as String,
        subject: j['subject'] as String,
        grade: j['grade'] as String,
        difficulty: (j['difficulty'] as num).toInt(),
        text: j['text'] as String,
        options: (j['options'] as List).map((e) => e as String).toList(),
        correctIndex: (j['correctIndex'] as num).toInt(),
        explanation: j['explanation'] as String,
        points: (j['points'] as num).toInt(),
      );

  Map<String, Object?> toRow() => {
        'id': id,
        'module': module,
        'subject': subject,
        'grade': grade,
        'difficulty': difficulty,
        'text': text,
        'options': jsonEncode(options),
        'correct_index': correctIndex,
        'explanation': explanation,
        'points': points,
      };

  factory Question.fromRow(Map<String, Object?> r) => Question(
        id: r['id'] as String,
        module: r['module'] as String,
        subject: r['subject'] as String,
        grade: r['grade'] as String,
        difficulty: r['difficulty'] as int,
        text: r['text'] as String,
        options: (jsonDecode(r['options'] as String) as List).map((e) => e as String).toList(),
        correctIndex: r['correct_index'] as int,
        explanation: r['explanation'] as String,
        points: r['points'] as int,
      );
}

/// A question as shown on screen: options are shuffled, [order] maps the
/// displayed position back to the original option index the server grades.
class QuizItem {
  final Question q;
  final List<int> order;
  const QuizItem(this.q, this.order);
  String optionAt(int shown) => q.options[order[shown]];
  int get correctShown => order.indexOf(q.correctIndex);
}

class Answer {
  final String questionId;
  final int chosenIndex; // original index, or -1 when unanswered
  const Answer(this.questionId, this.chosenIndex);
  Map<String, Object?> toJson() => {'questionId': questionId, 'chosenIndex': chosenIndex};
}
