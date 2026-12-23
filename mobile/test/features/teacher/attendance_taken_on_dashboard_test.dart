import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cse_jnu_eduportal/features/attendance/domain/entities/attendance_entities.dart';
import 'package:cse_jnu_eduportal/features/curriculum/domain/entities/curriculum_entities.dart';
import 'package:cse_jnu_eduportal/features/teacher/presentation/widgets/time_aware_classes_card.dart';

/// The teacher's "Today" list shows whether attendance was taken per class.
void main() {
  ScheduleSlot slot(String id, String course, String start) => ScheduleSlot(
        id: id, courseId: course, courseCode: course, courseTitle: course, teacherId: 't', teacherName: 'T',
        dayOfWeek: 'FRIDAY', startTime: start, endTime: '11:00 PM', room: '401', targetYear: 3, targetSemester: 1,
      );
  AttendanceSession session(String id, {String? slotId, String course = 'C1', bool open = false, int present = 0, String createdAt = '1'}) =>
      AttendanceSession(
        id: id, courseId: course, courseCode: course, courseTitle: course, teacherId: 't', teacherName: 'T', code: '',
        isActive: open, status: open ? 'ACTIVE' : 'COMPLETED', sessionDate: '2026-11-27', createdAt: createdAt,
        totalPresentCount: present, slotId: slotId,
        expiresAt: open ? DateTime.now().add(const Duration(minutes: 10)) : DateTime.now().subtract(const Duration(hours: 1)),
      );

  group('matching a session to a class', () {
    test('by routine slot; a double period keeps its two classes apart', () {
      final a = slot('A', 'C1', '9:00 AM'), b = slot('B', 'C1', '10:00 AM');
      final sessions = [session('s1', slotId: 'A', present: 30)];
      expect(ClassAttendance.of(a, sessions).present, 30);
      expect(ClassAttendance.of(b, sessions).session, isNull);
    });

    test('a session without a slot matches its course', () {
      expect(ClassAttendance.of(slot('A', 'C1', '9:00 AM'), [session('s1', present: 5)]).session?.id, 's1');
      expect(ClassAttendance.of(slot('A', 'C2', '9:00 AM'), [session('s1', present: 5)]).session, isNull);
    });

    test('an open session wins; present is the highest count', () {
      final st = ClassAttendance.of(slot('A', 'C1', '9:00 AM'), [
        session('old', slotId: 'A', present: 40, createdAt: '1'),
        session('live', slotId: 'A', open: true, present: 12, createdAt: '2'),
      ]);
      expect((st.session?.id, st.isOpen, st.present), ('live', true, 40));
    });

    test('an expired session left open is not "open"', () {
      final stale = AttendanceSession(
        id: 'x', courseId: 'C1', courseCode: 'C1', courseTitle: 'C1', teacherId: 't', teacherName: 'T', code: '',
        isActive: true, status: 'ACTIVE', sessionDate: '2026-11-27', createdAt: '1', slotId: 'A',
        expiresAt: DateTime.now().subtract(const Duration(minutes: 30)),
      );
      expect(ClassAttendance.of(slot('A', 'C1', '9:00 AM'), [stale]).isOpen, isFalse);
    });
  });

  testWidgets('Start / Resume / View & fix per class', (tester) async {
    tester.view.physicalSize = const Size(1000, 2600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final started = <String>[];
    final opened = <String>[];
    final classes = [slot('A', 'C1', '8:00 AM'), slot('B', 'C2', '9:00 AM'), slot('C', 'C3', '10:00 AM')];
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: TimeAwareClassesCard(
            classes: classes,
            todayClasses: classes,
            tomorrowClasses: const [],
            isTomorrow: false,
            dateLabel: 'Today',
            todaySessions: [session('s1', slotId: 'A', present: 34), session('s2', slotId: 'B', course: 'C2', open: true, present: 12)],
            onStartAttendance: (s) => started.add(s.id),
            onOpenSession: (s, sess) => opened.add(sess.id),
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Attendance taken · 34 present'), findsOneWidget);
    expect(find.text('Attendance open · 12 present'), findsOneWidget);
    expect(find.text('View / Fix'), findsOneWidget);
    expect(find.text('Resume'), findsOneWidget);
    expect(find.text('Start Attendance'), findsOneWidget); // only class C

    await tester.tap(find.text('View / Fix'));
    await tester.tap(find.text('Resume'));
    await tester.tap(find.text('Start Attendance'));
    expect(opened, ['s1', 's2']);
    expect(started, ['C']);
  });
}
