import '../../../../core/utils/class_time.dart';
import '../../../curriculum/data/repositories/class_change_repository.dart';
import '../../../curriculum/domain/entities/class_change.dart';
import '../../../curriculum/domain/services/effective_schedule.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:intl/intl.dart';
import '../../../../core/error/exceptions.dart';
import '../../../../core/logging/app_logger.dart';
import '../../../auth/domain/entities/user.dart';
import '../../../curriculum/data/models/curriculum_models.dart';
import '../../../curriculum/domain/entities/curriculum_entities.dart';
import '../../domain/entities/teacher_dashboard_data.dart';
import 'package:cse_jnu_eduportal/core/error/friendly_error.dart';
import '../../../attendance/data/models/attendance_models.dart';
import '../../../attendance/domain/entities/attendance_entities.dart';

abstract class TeacherRemoteDataSource {
  Future<TeacherDashboardData> getTeacherDashboardData({
    required User teacher,
    DateTime? currentTime,
  });
}

class TeacherRemoteDataSourceImpl implements TeacherRemoteDataSource {
  final FirebaseFirestore _firestore;

  TeacherRemoteDataSourceImpl({FirebaseFirestore? firestore})
      : _firestore = firestore ?? FirebaseFirestore.instance;

  @override
  Future<TeacherDashboardData> getTeacherDashboardData({
    required User teacher,
    DateTime? currentTime,
  }) async {
    try {
      final now = currentTime ?? ClassTime.now();

      // 1. Time-aware window calculation
      final bool isTomorrow = now.hour >= 17 || now.hour < 5;
      final String todayDayOfWeek = _dayOfWeekFromWeekday(now.weekday);
      final DateTime tomorrow = now.add(const Duration(days: 1));
      final String tomorrowDayOfWeek = _dayOfWeekFromWeekday(tomorrow.weekday);

      final String todayDateLabel = DateFormat('EEEE · MMM d, yyyy').format(now);
      final String tomorrowDateLabel = DateFormat('EEEE · MMM d, yyyy').format(tomorrow);
      final DateTime targetDate = isTomorrow ? tomorrow : now;
      final String targetDayOfWeek = isTomorrow ? tomorrowDayOfWeek : todayDayOfWeek;
      final String formattedDate = DateFormat('MMM d, yyyy').format(targetDate);
      final String targetDateLabel = isTomorrow
          ? 'Tomorrow · $formattedDate'
          : 'Today · $formattedDate';

      AppLogger.i(
        'Loading Teacher Dashboard for ${teacher.fullName} (Target: $targetDayOfWeek, isTomorrow: $isTomorrow)',
      );

      // 2. Fetch Assigned Courses
      final List<Course> assignedCourses = await _fetchAssignedCourses(teacher);
      final Set<String> assignedCodes = assignedCourses.map((c) => c.code.toUpperCase()).toSet();
      final Set<String> assignedIds = assignedCourses.map((c) => c.id).toSet();

      // 3. Fetch Classes & Exams for Both Today and Tomorrow
      // Weekly routine + one-day changes (extra / cancelled / moved) per date.
      final List<ScheduleSlot> todayClasses = await _applyChanges(
          teacher, now, await _fetchTimeAwareClasses(teacher, todayDayOfWeek, assignedCodes, assignedIds), assignedIds);
      final List<ScheduleSlot> tomorrowClasses = await _applyChanges(
          teacher, tomorrow, await _fetchTimeAwareClasses(teacher, tomorrowDayOfWeek, assignedCodes, assignedIds), assignedIds);

      final List<Exam> todayExams =
          await _fetchTimeAwareExams(teacher, now, assignedCodes, assignedIds);
      final List<Exam> tomorrowExams =
          await _fetchTimeAwareExams(teacher, tomorrow, assignedCodes, assignedIds);

      final List<ScheduleSlot> timeAwareClasses = isTomorrow ? tomorrowClasses : todayClasses;
      final List<Exam> timeAwareExams = isTomorrow ? tomorrowExams : todayExams;

      // 3b. This teacher's attendance sessions from today (one small query)
      //     so each of today's classes can show "Attendance taken / open".
      final List<AttendanceSession> todaySessions = await _fetchTodaySessions(teacher);

      // 4. Fetch Key Metrics
      final int pendingCounseling = await _fetchPendingCounselingCount(teacher);
      final int feedbackCount = await _fetchFeedbackCount(teacher, assignedCodes);
      final int classesTaught = await _fetchClassesTaughtCount(teacher, assignedCodes);

      return TeacherDashboardData(
        teacherId: teacher.id,
        teacherName: teacher.fullName,
        email: teacher.email,
        phone: teacher.phone,
        avatarUrl: teacher.avatarUrl,
        role: teacher.role,
        pendingCounselingCount: pendingCounseling,
        feedbackCount: feedbackCount,
        classesTaughtCount: classesTaught > 0 ? classesTaught : assignedCourses.length,
        assignedCourses: assignedCourses,
        timeAwareClasses: timeAwareClasses,
        timeAwareExams: timeAwareExams,
        todayClasses: todayClasses,
        tomorrowClasses: tomorrowClasses,
        todayExams: todayExams,
        tomorrowExams: tomorrowExams,
        isTomorrow: isTomorrow,
        targetDateLabel: targetDateLabel,
        todayDateLabel: todayDateLabel,
        tomorrowDateLabel: tomorrowDateLabel,
        dayOfWeek: targetDayOfWeek,
        todaySessions: todaySessions,
      );
    } catch (e, stack) {
      AppLogger.e('Error fetching teacher dashboard data', e, stack);
      if (e is ServerException) rethrow;
      throw ServerException(message: 'Could not load the dashboard. ${friendlyError(e)}');
    }
  }

  Future<List<Course>> _fetchAssignedCourses(User teacher) async {
    final Map<String, Course> courseMap = {};

    // A. Query courses where teacherId matches
    final snapByTeacherId = await _firestore
        .collection('courses')
        .where('teacherId', isEqualTo: teacher.id)
        .get();

    for (final doc in snapByTeacherId.docs) {
      final model = CourseModel.fromFirestore(doc);
      courseMap[model.code] = model;
    }

    // B. Query courseAssignments for this teacher
    final snapAssignments = await _firestore
        .collection('courseAssignments')
        .where('teacherId', isEqualTo: teacher.id)
        .get();

    final Set<String> assignmentCourseCodes = {};
    for (final doc in snapAssignments.docs) {
      final data = doc.data();
      final code = data['courseCode'] as String? ?? data['courseId'] as String?;
      if (code != null && code.isNotEmpty) {
        assignmentCourseCodes.add(code);
      }
    }

    // C. Include courses from user's assignedCourseIds
    final Set<String> allCodesToFind = {
      ...assignmentCourseCodes,
      ...teacher.assignedCourseIds,
    };

    if (allCodesToFind.isNotEmpty) {
      // Fetch missing courses by code / ID in batches of 10
      final missingCodes = allCodesToFind.where((c) => !courseMap.containsKey(c)).toList();
      for (int i = 0; i < missingCodes.length; i += 10) {
        final chunk = missingCodes.sublist(
          i,
          i + 10 > missingCodes.length ? missingCodes.length : i + 10,
        );
        final snapChunk = await _firestore
            .collection('courses')
            .where(FieldPath.documentId, whereIn: chunk)
            .get();
        for (final doc in snapChunk.docs) {
          final model = CourseModel.fromFirestore(doc);
          courseMap[model.code] = model;
        }

        // Also check by 'code' field if doc IDs were UUIDs
        final snapByCodeField = await _firestore
            .collection('courses')
            .where('code', whereIn: chunk)
            .get();
        for (final doc in snapByCodeField.docs) {
          final model = CourseModel.fromFirestore(doc);
          courseMap[model.code] = model;
        }
      }
    }

    // D. If still empty, check by teacherName in courses collection
    if (courseMap.isEmpty && teacher.fullName.isNotEmpty) {
      final snapByName = await _firestore
          .collection('courses')
          .where('teacherName', isEqualTo: teacher.fullName)
          .get();
      for (final doc in snapByName.docs) {
        final model = CourseModel.fromFirestore(doc);
        courseMap[model.code] = model;
      }
    }

    final courses = courseMap.values.toList();
    courses.sort((a, b) => a.code.compareTo(b.code));
    return courses;
  }

  /// Applies the one-day changes and holidays on [date] that concern this teacher.
  Future<List<ScheduleSlot>> _applyChanges(
    User teacher,
    DateTime date,
    List<ScheduleSlot> routine,
    Set<String> assignedIds,
  ) async {
    final dateKey = ClassTime.dateKey(date);
    Map<String, String> holidays = const {};
    try {
      final hDoc = await _firestore.collection('holidays').doc(dateKey).get();
      if (hDoc.exists) {
        holidays = {dateKey: (hDoc.data()?['title'] as String? ?? 'University Holiday')};
      }
    } catch (_) {}
    // On a holiday EffectiveSchedule drops the routine but keeps extra classes.

    List<ClassChange> changes = const [];
    try {
      final snap = await _firestore
          .collection('classChanges')
          .where('date', isEqualTo: dateKey)
          .get();
      changes = snap.docs
          .map(ClassChangeRepositoryImpl.fromDoc)
          .where((c) => c.teacherId == teacher.id || assignedIds.contains(c.courseId))
          .toList();
    } catch (e) {
      AppLogger.w('Failed to load class changes for teacher: $e');
    }
    return EffectiveSchedule.forDate(routine: routine, changes: changes, date: date, holidays: holidays);
  }

  Future<List<ScheduleSlot>> _fetchTimeAwareClasses(
    User teacher,
    String targetDayOfWeek,
    Set<String> assignedCodes,
    Set<String> assignedIds,
  ) async {
    final Map<String, ScheduleSlot> slotMap = {};
    final normDay = targetDayOfWeek.toUpperCase();

    void processDoc(DocumentSnapshot<Map<String, dynamic>> doc) {
      final model = ScheduleSlotModel.fromFirestore(doc);
      if (_isInternalAttendanceMarker(model)) {
        return;
      }

      // A class is mine if it is one of my courses, or the slot names me by
      // ID. Never by name: two teachers can share a name.
      final bool matchesTeacherId =
          model.teacherId.isNotEmpty && model.teacherId == teacher.id;
      final bool matchesCourse = assignedIds.contains(model.courseId) ||
          (model.courseId.isEmpty && assignedCodes.contains(model.courseCode.toUpperCase()));

      if (matchesTeacherId || matchesCourse) {
        final key = model.id.isNotEmpty ? model.id : doc.id;
        slotMap[key] = model;
      }
    }

    try {
      final snapshot = await _firestore
          .collection('schedules')
          .where('dayOfWeek', isEqualTo: normDay)
          .get();
      for (final doc in snapshot.docs) {
        processDoc(doc);
      }
    } catch (e) {
      AppLogger.w('Failed to query schedules for teacher: $e');
    }

    final slots = slotMap.values.toList();
    // Sort chronologically by start time
    slots.sort((a, b) => a.startTime.compareTo(b.startTime));
    return slots;
  }

  Future<List<Exam>> _fetchTimeAwareExams(
    User teacher,
    DateTime targetDate,
    Set<String> assignedCodes,
    Set<String> assignedIds,
  ) async {
    try {
      // Only that day's exams (dates are stored as yyyy-MM-dd), and only for
      // my own courses.
      final targetDateStr = DateFormat('yyyy-MM-dd').format(targetDate);
      final snapshot = await _firestore
          .collection('exams')
          .where('examDate', isEqualTo: targetDateStr)
          .get();
      final List<Exam> exams = [];

      for (final doc in snapshot.docs) {
        final exam = ExamModel.fromFirestore(doc);
        final matchesCourse = assignedIds.contains(exam.courseId) ||
            (exam.courseId.isEmpty && assignedCodes.contains(exam.courseCode.toUpperCase()));
        if (matchesCourse) {
          exams.add(exam);
        }
      }
      exams.sort((a, b) => a.startTime.compareTo(b.startTime));
      return exams;
    } catch (_) {
      return [];
    }
  }

  Future<List<AttendanceSession>> _fetchTodaySessions(User teacher) async {
    try {
      final snap = await _firestore
          .collection('attendanceSessions')
          .where('teacherId', isEqualTo: teacher.id)
          .where('sessionDate', isEqualTo: ClassTime.todayKey())
          .get();
      return snap.docs.map(AttendanceSessionModel.fromFirestore).toList();
    } catch (e) {
      AppLogger.w('Failed to load today\'s attendance sessions: $e');
      return const [];
    }
  }

  bool _isInternalAttendanceMarker(ScheduleSlot slot) {
    final code = slot.courseCode.toUpperCase();
    final title = slot.courseTitle.toLowerCase();
    return code.startsWith('ATT_') ||
        code.startsWith('INTERNAL_') ||
        code.contains('MARKER') ||
        title.contains('attendance marker') ||
        title.contains('internal marker') ||
        title.contains('test marker');
  }

  Future<int> _fetchPendingCounselingCount(User teacher) async {
    try {
      final snapById = await _firestore
          .collection('counselingBookings')
          .where('teacherId', isEqualTo: teacher.id)
          .where('status', isEqualTo: 'PENDING')
          .get();

      // Bookings are matched by teacher id only (never by name).
      return snapById.docs.length;
    } catch (_) {
      return 0;
    }
  }

  Future<int> _fetchFeedbackCount(User teacher, Set<String> assignedCodes) async {
    try {
      final snapById = await _firestore
          .collection('feedback')
          .where('teacherId', isEqualTo: teacher.id)
          .get();

      if (snapById.docs.isNotEmpty) {
        return snapById.docs.length;
      }

      if (teacher.fullName.isNotEmpty) {
        final snapByName = await _firestore
            .collection('feedback')
            .where('teacherName', isEqualTo: teacher.fullName)
            .get();
        if (snapByName.docs.isNotEmpty) {
          return snapByName.docs.length;
        }
      }

      if (assignedCodes.isNotEmpty) {
        final snapByCourse = await _firestore
            .collection('feedback')
            .where('courseCode', whereIn: assignedCodes.take(10).toList())
            .get();
        return snapByCourse.docs.length;
      }

      return 0;
    } catch (_) {
      return 0;
    }
  }

  Future<int> _fetchClassesTaughtCount(User teacher, Set<String> assignedCodes) async {
    try {
      final snapById = await _firestore
          .collection('attendanceSessions')
          .where('teacherId', isEqualTo: teacher.id)
          .get();

      if (snapById.docs.isNotEmpty) {
        return snapById.docs.length;
      }

      if (assignedCodes.isNotEmpty) {
        final snapByCourse = await _firestore
            .collection('attendanceSessions')
            .where('courseCode', whereIn: assignedCodes.take(10).toList())
            .get();
        return snapByCourse.docs.length;
      }

      return 0;
    } catch (_) {
      return 0;
    }
  }

  String _dayOfWeekFromWeekday(int weekday) {
    switch (weekday) {
      case DateTime.monday:
        return 'MONDAY';
      case DateTime.tuesday:
        return 'TUESDAY';
      case DateTime.wednesday:
        return 'WEDNESDAY';
      case DateTime.thursday:
        return 'THURSDAY';
      case DateTime.friday:
        return 'FRIDAY';
      case DateTime.saturday:
        return 'SATURDAY';
      case DateTime.sunday:
      default:
        return 'SUNDAY';
    }
  }
}
