# JnU EduPortal

A mobile app for the **Department of Computer Science & Engineering, Jagannath University**. It brings attendance, the class routine, exams, semester requests, counseling and feedback into one place for students, class representatives, teachers, the Chairman and the department admin.

> **Status:** in development, not yet released. It runs on the Firebase free (Spark) plan.

---

## What each role can do

| Role | Main features |
|---|---|
| **Student** | Mark attendance with the code on the teacher's screen, see attendance per course (with past semesters), routine, exams, request the next semester, book counseling, give feedback (named or anonymous), delete their own account |
| **CR** (class representative) | Everything a student can, plus: move, cancel or add classes for their batch, mark a class "not taken", schedule mid-terms, quizzes and lab exams, hand the CR role to a classmate |
| **Teacher** | Run attendance (rotating code or by hand), fix marks, course attendance report with Excel / CSV export, schedule exams, counseling slots, reply to feedback, approve student signups and semester requests |
| **Chairman** | Everything a teacher can, plus: the weekly routine, teacher monitoring (classes held / missed), finals, course and teacher assignment, role changes, batch promotion, holidays |
| **Admin** | Full department administration: users, roles, courses, routine, notices, holidays, attendance logs, feedback |

## Highlights

- **Attendance that can't be faked:** a private 6-character code that rotates on the teacher's screen; only students of that semester (or retaking the course) can mark. A class counts as held even if the teacher's phone closes mid-session, and sessions left open are closed automatically with absences recorded.
- **Routine with one-day changes:** the weekly routine plus moved, cancelled, extra and "not taken" classes, holidays and clash checks. Double periods count as two classes.
- **Semesters:** students request the next semester and a teacher approves it, or the Chairman promotes a whole batch at once. Past semesters stay visible.
- **Same numbers everywhere:** the student screen, the CR dashboard, the course report and teacher monitoring all use one rule for "class held".
- **Bangladesh time:** "today" is computed in Asia/Dhaka and checked against the server clock, so a phone with a wrong date can't file attendance under the wrong day.
- **Security rules:** members-only data, roles read from the user record, deactivated accounts lose access, and every write is checked (151 automated rule tests).

## Tech stack

- **App:** Flutter (Android, iOS and web), GetIt, GoRouter
- **Backend:** Firebase Authentication, Cloud Firestore (security rules + indexes), App Check, Crashlytics, Cloud Messaging
- **Tests:** `flutter_test`, `mocktail`, `fake_cloud_firestore`; security rules tested on the Firestore and Storage emulators

## Repository layout

| Path | Contents |
|---|---|
| `mobile/` | The Flutter app (`lib/features/<feature>/{data,domain,presentation}`) and its tests |
| `firestore.rules`, `firestore.indexes.json`, `storage.rules` | Security rules and database indexes |
| `firestore-rules-tests/` | Emulator tests for the security rules |
| `functions/` | Cloud Functions (kept for a paid plan; **not deployed** on the free plan) |
| `scripts/` | Admin / demo account and seed scripts (run against a test project only) |
| `docs/` | Requirements, architecture, data model, testing notes and the production readiness plan |

## Getting started

**You need:** Flutter 3.47+ (Dart 3.13+), Node.js 20+, Java 17+ (for the Firebase emulators) and the Firebase CLI (`npm i -g firebase-tools`, or use `npx firebase-tools`).

```bash
git clone https://github.com/sooooojib/cse-jnu-eduportal.git
cd cse-jnu-eduportal/mobile
flutter pub get
```

Run the app:

```bash
flutter run              # a connected phone or emulator
flutter run -d chrome    # in the browser
```

The app points at the project's Firebase configuration (`mobile/lib/firebase_options.dart`). To use your own Firebase project, run `flutterfire configure` in `mobile/`, then deploy the rules and indexes (below).

## Tests

```bash
# App tests
cd mobile && flutter test

# Security rule tests (starts the Firestore and Storage emulators)
cd firestore-rules-tests && npm install && npm test
```

## Deploying rules and indexes

```bash
npx firebase-tools deploy --only firestore --project <your-project-id>
```

Storage rules (`storage.rules`) are ready but need Firebase Storage, which requires the paid Blaze plan.

## Running on the free plan

The app is built to stay within the Spark plan:

- **No Cloud Functions:** approvals, role changes, promotions and clean-ups are done by the app and checked by the security rules.
- **File uploads are off** until Storage is available (`mobile/lib/core/config/app_features.dart`); notices can attach a link instead.
- **Low reads:** dashboards read small summary records instead of every session (about 22 reads per load), and the weekly routine is cached on the phone for up to 6 hours.
- **Notifications** are in-app (the bell); push notifications need a paid plan.

## Documentation

- [Production readiness plan](docs/production_readiness_plan.md): what was fixed, how it was tested, and what remains before release
- [Requirements](docs/requirements/README.md)
- [Architecture](docs/architecture/README.md)
- [Database design](docs/database/README.md)
- [Features and role matrices](docs/features/README.md)
- [Testing](docs/testing/README.md)
- [Screens](docs/ui/README.md)
- [Configuration and secrets](docs/CONFIGURATION_AND_SECRETS.md)

## Before release

Stage 3 of the [plan](docs/production_readiness_plan.md) covers release signing, removing passwords from scripts, cleaning the live database, App Check in production mode, store listing and privacy policy, and final testing on real devices.

## License

No license has been chosen yet. All rights reserved by the repository owner.
