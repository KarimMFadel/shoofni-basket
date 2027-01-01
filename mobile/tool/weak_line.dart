/// A slow line between the app and the video store. Stop it to cut the connection.
/// dart tool/weak_line.dart [listen port] [target port] [MB per second]
library;

import 'dart:io';

Future<void> main(List<String> args) async {
  final [listen, target, speed] = [for (final a in args) int.parse(a)];
  final server = await ServerSocket.bind('localhost', listen);
  var open = 0;
  await for (final phone in server) {
    final store = await Socket.connect('localhost', target);
    open++;
    phone.asyncMap((bytes) async {
      await Future<void>.delayed(Duration(microseconds: bytes.length * open ~/ speed));
      return bytes;
    }).cast<List<int>>().pipe(store).whenComplete(() => open--).ignore();
    store.cast<List<int>>().pipe(phone).ignore();
  }
}
