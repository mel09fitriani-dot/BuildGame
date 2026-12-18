import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'config.dart';

class ApiException implements Exception {
  final int status; // 0 = could not reach the server
  final String code;
  final String message;
  const ApiException(this.status, this.code, this.message);
  bool get isNetwork => status == 0;
  @override
  String toString() => message;
}

class Api {
  /// Server address. Defaults to the build-time value, overridable from the login screen.
  static String baseUrl = Cfg.apiUrl;
  String? token;
  static const Duration _timeout = Duration(seconds: 15);

  Future<dynamic> get(String path) => _send('GET', path);
  Future<dynamic> post(String path, [Object? body]) => _send('POST', path, body: body ?? <String, Object?>{});

  Future<dynamic> _send(String method, String path, {Object? body}) async {
    final uri = Uri.parse('$baseUrl$path');
    final headers = <String, String>{
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    try {
      final http.Response r = method == 'GET'
          ? await http.get(uri, headers: headers).timeout(_timeout)
          : await http.post(uri, headers: headers, body: jsonEncode(body)).timeout(_timeout);
      final text = utf8.decode(r.bodyBytes);
      dynamic data;
      if (text.isNotEmpty) {
        try {
          data = jsonDecode(text);
        } on FormatException {
          data = null;
        }
      }
      if (r.statusCode >= 200 && r.statusCode < 300) return data;
      final m = data is Map ? data : const {};
      throw ApiException(r.statusCode, (m['error'] ?? 'error').toString(), (m['message'] ?? 'Server error ${r.statusCode}').toString());
    } on ApiException {
      rethrow;
    } on TimeoutException {
      throw const ApiException(0, 'network', 'No connection');
    } on SocketException {
      throw const ApiException(0, 'network', 'No connection');
    } on http.ClientException {
      throw const ApiException(0, 'network', 'No connection');
    }
  }
}
