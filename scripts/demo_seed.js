#!/usr/bin/env node
/**
 * Safe presentation demo data for JnU EduPortal (live project).
 *
 *   node scripts/demo_seed.js          # dry run: reads the live data, prints the plan
 *   node scripts/demo_seed.js --go     # writes the demo data
 *   node scripts/demo_remove.js --go   # removes ALL of it again
 *
 * Safety:
 *  - Only ADDS documents (each write fails if the document already exists), so
 *    real courses, users and records are never changed.
 *  - Every document has `demo: true` and an id starting with `demo_`.
 *  - Uses the real courses, weekly routine and teachers; never invents teachers.
 *  - Clears two caches (courseStats, and studentStats of real students in the
 *    demo semesters) so the app recounts with the demo attendance. They rebuild
 *    by themselves; demo_remove.js clears them again.
 *  - Stays far under the free plan's 20,000 writes a day (hard cap below).
 *
 * Auth: your own Firebase CLI login (run `npx firebase-tools login` first).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECT = 'sajib-73b14';
const GO = process.argv.includes('--go');
const MAX_LEVELS = 4; // semesters that get attendance history
const STUDENTS_PER_LEVEL = 30;
const DAYS_BACK = 14; // attendance history length
const WRITE_CAP = 9000;

const token = JSON.parse(
  fs.readFileSync(path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json'), 'utf8'),
).tokens.access_token;
const DB = `projects/${PROJECT}/databases/(default)/documents`;
const API = `https://firestore.googleapis.com/v1/${DB}`;
const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

// ─── Firestore REST helpers ────────────────────────────────────────────────
const fromV = (v) => {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromV);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromV(x)]));
  return null;
};
class Ts { constructor(d) { this.iso = d.toISOString(); } }
const toV = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Ts) return { timestampValue: v.iso };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toV) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toV(x)])) } };
};

async function list(col) {
  const out = [];
  let page = '';
  do {
    const r = await fetch(`${API}/${col}?pageSize=300${page ? `&pageToken=${page}` : ''}`, { headers: H });
    const j = await r.json();
    if (j.error) throw new Error(`${col}: ${j.error.message}`);
    for (const d of j.documents || []) {
      out.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromV(v)])) });
    }
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

const writes = [];
const create = (col, id, data) =>
  writes.push({ update: { name: `${DB}/${col}/${id}`, fields: toV({ ...data, demo: true }).mapValue.fields }, currentDocument: { exists: false } });
const remove = (col, id) => writes.push({ delete: `${DB}/${col}/${id}` });

async function commitAll() {
  for (let i = 0; i < writes.length; i += 400) {
    const r = await fetch(`${API.replace('/documents', '/documents:commit')}`, {
      method: 'POST', headers: H, body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
    const j = await r.json();
    if (j.error) throw new Error(`commit ${i}: ${j.error.message}`);
    process.stdout.write(`\r  written ${Math.min(i + 400, writes.length)} / ${writes.length}`);
  }
  console.log();
}

// ─── Time helpers (Bangladesh, UTC+6) ──────────────────────────────────────
const dhakaNow = () => new Date(Date.now() + 6 * 3600e3); // read UTC fields as Dhaka wall clock
const key = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400e3);
const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const minutes = (t) => {
  const m = /^(\d{1,2})[:.](\d{2})\s*(AM|PM)?$/i.exec(String(t || '').trim());
  if (!m) return null;
  let h = +m[1];
  if (m[3]) { const pm = m[3].toUpperCase() === 'PM'; if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
  return h * 60 + +m[2];
};
/** Real moment for a Dhaka calendar date + minutes since midnight. */
const at = (dateKey, mins) => new Ts(new Date(Date.parse(`${dateKey}T00:00:00Z`) + (mins - 360) * 60e3));
const midday = (dateKey) => new Ts(new Date(Date.parse(`${dateKey}T06:00:00Z`)));

// Deterministic "random" so re-runs plan the same data.
let seed = 20261203;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const FIRST = ['Arif', 'Nusrat', 'Tanvir', 'Farhana', 'Rakib', 'Sadia', 'Imran', 'Jannatul', 'Mehedi', 'Sumaiya', 'Shakil', 'Tasnim', 'Rifat', 'Anika', 'Fahim', 'Mim', 'Sakib', 'Lamia', 'Nayeem', 'Ritu', 'Ashik', 'Sharmin', 'Rafi', 'Nadia', 'Tahmid', 'Afsana', 'Habib', 'Moumita', 'Jubayer', 'Sanjida'];
const LAST = ['Hossain', 'Rahman', 'Ahmed', 'Islam', 'Akter', 'Chowdhury', 'Hasan', 'Khan', 'Sarker', 'Uddin', 'Begum', 'Mahmud', 'Kabir', 'Sultana', 'Alam'];
const sessionFor = (year) => { const s = 2026 - year; return `${s}-${String(s + 1).slice(2)}`; };

(async () => {
  console.log(`JnU EduPortal demo seeder — ${GO ? 'WRITING' : 'DRY RUN (add --go to write)'}\n`);

  const [users, courses, schedules, existing] = await Promise.all([
    list('users'), list('courses'), list('schedules'), list('attendanceSessions'),
  ]);
  if (users.some((u) => u.id.startsWith('demo_'))) {
    console.log('Demo data is already there. Run `node scripts/demo_remove.js --go` first to start fresh.');
    return;
  }

  const staff = new Map(users.filter((u) => ['TEACHER', 'CHAIRMAN'].includes(String(u.role).toUpperCase()) && u.isActive !== false).map((u) => [u.id, u]));
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const weekly = schedules.filter((s) => !s.date && String(s.status || 'SCHEDULED').toUpperCase() !== 'CANCELLED' && courseById.has(s.courseId));
  const teacherOf = (slot) => {
    const c = courseById.get(slot.courseId);
    const id = (c && staff.has(c.teacherId) && c.teacherId) || (staff.has(slot.teacherId) && slot.teacherId) || null;
    return id ? staff.get(id) : null;
  };

  // Semesters with a routine; the ones with real student/CR accounts first.
  // Only semesters whose routine has at least one class with a real teacher.
  const levels = [...new Set(weekly.filter((s) => teacherOf(s)).map((s) => `${s.targetYear}-${s.targetSemester}`))]
    .map((k) => { const [y, s] = k.split('-').map(Number); return { y, s, real: users.filter((u) => ['STUDENT', 'CR'].includes(String(u.role).toUpperCase()) && u.year === y && u.semester === s && u.isActive !== false) }; })
    .sort((a, b) => b.real.length - a.real.length || a.y * 10 + a.s - (b.y * 10 + b.s))
    .slice(0, MAX_LEVELS);
  if (!levels.length) { console.log('No weekly routine found — nothing to attach demo attendance to.'); return; }

  const today = key(dhakaNow());
  const nowMins = dhakaNow().getUTCHours() * 60 + dhakaNow().getUTCMinutes();
  const touchedCourses = new Set();
  const realStudents = [];
  const demoStudents = [];
  const plan = [];
  let n = 0;

  for (const L of levels) {
    // 1. Demo students for this semester.
    const roster = [];
    for (let i = 1; i <= STUDENTS_PER_LEVEL; i++) {
      const id = `demo_stu_${L.y}${L.s}_${String(i).padStart(2, '0')}`;
      const name = `${FIRST[(i * 7 + L.y) % FIRST.length]} ${LAST[(i * 3 + L.s) % LAST.length]}`;
      const roll = `B${2026 - L.y - 2000}03050${String(i).padStart(2, '0')}`;
      create('users', id, {
        id, fullName: name, email: `demo.${L.y}${L.s}.${i}@demo.invalid`, role: 'STUDENT', studentId: roll,
        department: 'CSE', university: 'Jagannath University', year: L.y, semester: L.s, session: sessionFor(L.y),
        isActive: true, assignedCourseIds: [], fcmTokens: [], createdAt: new Ts(new Date()), updatedAt: new Ts(new Date()),
      });
      // Most students attend well; a few are below 75 %.
      const rate = [0.97, 0.92, 0.9, 0.86, 0.82, 0.78, 0.7, 0.6, 0.5][i % 9];
      roster.push({ id, name, roll, rate });
      demoStudents.push({ id, name, roll, y: L.y, s: L.s });
    }
    for (const u of L.real) {
      roster.push({ id: u.id, name: u.fullName || 'Student', roll: u.studentId || '', rate: 0.86, real: true });
      realStudents.push(u.id);
    }

    // 2. Attendance for each routine class in the last DAYS_BACK days (and
    //    today's classes that already started). Closed sessions only.
    const slots = weekly.filter((s) => s.targetYear === L.y && s.targetSemester === L.s);
    let sessions = 0, records = 0;
    for (let back = DAYS_BACK; back >= 0; back--) {
      const day = addDays(dhakaNow(), -back);
      const dk = key(day);
      const wd = WEEKDAYS[day.getUTCDay()];
      for (const slot of slots.filter((x) => String(x.dayOfWeek).toUpperCase() === wd)) {
        const start = minutes(slot.startTime);
        if (start == null || (back === 0 && start + 20 > nowMins)) continue;
        const teacher = teacherOf(slot);
        if (!teacher) continue;
        const c = courseById.get(slot.courseId);
        const sid = `demo_ses_${slot.id}_${dk}`.replace(/[^A-Za-z0-9_-]/g, '_');
        let present = 0;
        for (const st of roster) {
          const here = rnd() < st.rate;
          if (here) present++;
          create('attendance', `${sid}_${st.id}`, {
            id: `${sid}_${st.id}`, sessionId: sid, studentId: st.id, studentName: st.name, studentRoll: st.roll,
            courseId: slot.courseId, courseCode: c.code || slot.courseCode || slot.courseId, courseTitle: c.title || slot.courseTitle || '',
            status: here ? 'PRESENT' : 'ABSENT', markedBy: here ? 'SELF' : 'TEACHER', isManualOverride: !here,
            date: dk, slotId: slot.id, verifiedAt: here ? at(dk, start + 5) : null,
          });
          records++;
        }
        create('attendanceSessions', sid, {
          id: sid, courseId: slot.courseId, courseCode: c.code || slot.courseCode || slot.courseId, courseTitle: c.title || slot.courseTitle || '',
          teacherId: teacher.id, teacherName: teacher.fullName || '', mode: 'CODE', isActive: false, status: 'COMPLETED',
          sessionDate: dk, slotId: slot.id, targetYear: L.y, targetSemester: L.s, totalPresentCount: present,
          startTime: at(dk, start), expiresAt: at(dk, start + 15), lateAfter: at(dk, start + 10), closedAt: at(dk, start + 20),
          createdAt: at(dk, start).iso,
        });
        sessions++;
        touchedCourses.add(slot.courseId);
      }
    }

    // 3. Upcoming exams, class changes on this semester's courses.
    const taught = slots.filter((s) => teacherOf(s));
    const uniq = [...new Map(taught.map((s) => [s.courseId, s])).values()];
    const examPlan = [['CT', 'Class Test 2', 2, 600, 660], ['MID_TERM', 'Mid-Term Examination', 6, 600, 720], ['QUIZ', 'Quiz 3', 9, 690, 720]];
    examPlan.forEach(([type, title, inDays, s0, s1], i) => {
      const slot = uniq[i % Math.max(uniq.length, 1)];
      if (!slot) return;
      const c = courseById.get(slot.courseId);
      const t = teacherOf(slot);
      const fmt = (m) => `${String(((Math.floor(m / 60) + 11) % 12) + 1).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} ${m >= 720 ? 'PM' : 'AM'}`;
      create('exams', `demo_exam_${L.y}${L.s}_${i}`, {
        courseId: slot.courseId, courseCode: c.code || slot.courseId, courseTitle: c.title || '', title, type,
        examDate: key(addDays(dhakaNow(), inDays)), startTime: fmt(s0), endTime: fmt(s1), room: slot.room || 'Room 401',
        year: L.y, semester: L.s, status: 'SCHEDULED', createdBy: t.id, createdAt: new Ts(new Date()),
      });
    });
    const next = (offset) => { for (let k = offset; k < offset + 7; k++) { const d = addDays(dhakaNow(), k); const s = taught.find((x) => String(x.dayOfWeek).toUpperCase() === WEEKDAYS[d.getUTCDay()]); if (s) return [s, key(d)]; } return [null, null]; };
    const [cancelSlot, cancelDay] = next(1);
    if (cancelSlot) {
      const c = courseById.get(cancelSlot.courseId); const t = teacherOf(cancelSlot);
      create('classChanges', `demo_cc_cancel_${L.y}${L.s}`, {
        type: 'CANCEL', date: cancelDay, dateTs: midday(cancelDay), dayOfWeek: String(cancelSlot.dayOfWeek).toUpperCase(),
        courseId: cancelSlot.courseId, courseCode: c.code || cancelSlot.courseId, courseTitle: c.title || '', teacherId: t.id, teacherName: t.fullName || '',
        targetYear: L.y, targetSemester: L.s, startTime: cancelSlot.startTime, endTime: cancelSlot.endTime, room: cancelSlot.room || '',
        originalSlotId: cancelSlot.id, reason: 'Teacher attending a faculty meeting', createdBy: t.id, createdByName: t.fullName || '',
        createdByRole: 'TEACHER', createdAt: new Ts(new Date()),
      });
    }
    const [extraSlot] = next(2);
    if (extraSlot) {
      const c = courseById.get(extraSlot.courseId); const t = teacherOf(extraSlot); const d = key(addDays(dhakaNow(), 3));
      create('classChanges', `demo_cc_extra_${L.y}${L.s}`, {
        type: 'EXTRA', date: d, dateTs: midday(d), dayOfWeek: WEEKDAYS[addDays(dhakaNow(), 3).getUTCDay()],
        courseId: extraSlot.courseId, courseCode: c.code || extraSlot.courseId, courseTitle: c.title || '', teacherId: t.id, teacherName: t.fullName || '',
        targetYear: L.y, targetSemester: L.s, startTime: '03:00 PM', endTime: '04:00 PM', room: extraSlot.room || 'Room 401',
        reason: 'Make-up class before the mid-term', createdBy: t.id, createdByName: t.fullName || '', createdByRole: 'TEACHER', createdAt: new Ts(new Date()),
      });
    }
    plan.push(`  Year ${L.y} Sem ${L.s}: ${STUDENTS_PER_LEVEL} demo students + ${L.real.length} real, ${sessions} past classes, ${records} marks`);
    n++;
  }

  // 4. Feedback (some anonymous, some answered), counseling, requests, notices.
  const teachersUsed = [...new Set([...touchedCourses].map((cid) => courseById.get(cid)?.teacherId).filter((id) => staff.has(id)))].slice(0, 4);
  const comments = [
    ['The examples in class made recursion finally make sense. Thank you!', 5],
    ['Could you upload the slides before class? It is hard to follow without them.', 3],
    ['Lab instructions were clear and the TA was very helpful.', 4],
    ['The pace was too fast in the last two lectures.', 2],
    ['Really enjoyed the project-based assignment.', 5],
  ];
  let f = 0;
  for (const tid of teachersUsed) {
    const t = staff.get(tid);
    const course = courses.find((c) => c.teacherId === tid && touchedCourses.has(c.id));
    for (let k = 0; k < 3; k++) {
      const st = demoStudents[(f * 5 + k) % demoStudents.length];
      const [text, rating] = comments[(f + k) % comments.length];
      const anon = k === 1;
      const fid = `demo_fb_${f}_${k}`;
      create('feedback', fid, {
        studentId: anon ? 'ANONYMOUS' : st.id, studentName: anon ? 'Anonymous Student' : st.name, teacherId: tid, teacherName: t.fullName || '',
        courseId: course?.id || null, courseCode: course?.code || null, courseTitle: course?.title || null, rating, comments: text,
        isAnonymous: anon, attachments: [], status: k === 0 ? 'REPLIED' : 'PENDING',
        replies: k === 0 ? [{ id: `${fid}_r`, teacherId: tid, teacherName: t.fullName || '', replyText: 'Thanks for the note — I will keep the extra examples coming.', attachments: [], createdAt: new Date().toISOString() }] : [],
        createdAt: new Ts(addDays(new Date(), -k - 1)),
      });
      if (anon) create('feedbackIdentities', fid, { feedbackId: fid, studentId: st.id, studentName: st.name, teacherId: tid, isAnonymous: true, createdAt: new Ts(new Date()) });
    }
    // Counseling: 3 open slots next week, one with a pending booking.
    for (let k = 0; k < 3; k++) {
      const d = key(addDays(dhakaNow(), 2 + k * 2));
      const sid = `demo_slot_${f}_${k}`;
      create('counselingSlots', sid, {
        teacherId: tid, teacherName: t.fullName || '', teacherEmail: t.email || '', slotDate: d, startTime: '02:00 PM', endTime: '02:30 PM',
        isBooked: false, status: 'AVAILABLE', notes: 'Office hours — course and career advice', createdAt: new Ts(new Date()), updatedAt: new Ts(new Date()),
      });
      if (k === 0) {
        const st = demoStudents[(f * 3) % demoStudents.length];
        create('counselingBookings', `demo_book_${f}`, {
          slotId: sid, studentId: st.id, studentName: st.name, studentEmail: '', teacherId: tid, teacherName: t.fullName || '',
          slotDate: d, startTime: '02:00 PM', endTime: '02:30 PM', category: 'ACADEMIC', notes: 'Advice on choosing a thesis topic', status: 'PENDING', createdAt: new Ts(new Date()),
        });
      }
    }
    f++;
  }

  // Semester requests (pending) and new signups for the Requests tabs.
  demoStudents.filter((_, i) => i % 15 === 3).slice(0, 5).forEach((st, i) => {
    const [ny, ns] = st.s === 1 ? [st.y, 2] : [st.y + 1, 1];
    if (ny > 4) return;
    create('semesterUpgradeRequests', `demo_semreq_${i}`, {
      studentId: st.id, studentName: st.name, studentRoll: st.roll, currentYear: st.y, currentSemester: st.s,
      requestedYear: ny, requestedSemester: ns, status: 'PENDING', rejectionReason: null, isDismissed: false,
      createdAt: new Ts(addDays(new Date(), -i)), updatedAt: new Ts(addDays(new Date(), -i)),
    });
  });
  ['Mahfuz Alam', 'Ishrat Jahan', 'Rezaul Karim', 'Tania Sultana', 'Shafiq Rahman', 'Nabila Hossain'].forEach((name, i) => {
    const id = `demo_signup_${i}`;
    const y = 1 + (i % 2);
    create('signupRequests', id, {
      userId: id, fullName: name, email: `demo.signup${i}@demo.invalid`, role: 'STUDENT',
      studentId: `B${2026 - y - 2000}0305${String(70 + i)}`, session: sessionFor(y), status: 'PENDING', createdAt: new Ts(addDays(new Date(), -i)),
    });
  });

  // Department notices.
  [
    ['Mid-Term Examination Schedule Published', 'The mid-term routine for all batches is now in the app under Schedule → Exams. Check your dates and rooms.', 'SEMESTER_EXAM', 'HIGH'],
    ['Updated Central Routine', 'The weekly routine has been updated for the current semester. Please check your classes for the coming week.', 'CENTRAL_ROUTINE', 'NORMAL'],
    ['Department Seminar on AI in Healthcare', 'All students and teachers are invited to the seminar on Thursday at 11:00 AM in the Seminar Room.', 'GENERAL_NOTICE', 'NORMAL'],
    ['Thesis Proposal Deadline', 'Final-year students must submit their thesis proposals to their supervisors by the end of next week.', 'GENERAL_NOTICE', 'URGENT'],
  ].forEach(([title, message, noticeType, priority], i) => create('notices', `demo_notice_${i}`, {
    title, message, noticeType, priority, targetAudience: 'ALL', attachmentUrl: null, attachmentType: null,
    syncedToPublicRoutines: false, sentBy: 'Department Administration', createdAt: new Ts(addDays(new Date(), -i)),
  }));

  // 5. Caches: recount with the demo attendance (they rebuild by themselves).
  const touchedList = [...touchedCourses];
  touchedList.forEach((cid) => remove('courseStats', cid));
  [...new Set(realStudents)].forEach((uid) => remove('studentStats', uid));
  create('demoManifest', 'demo_run', { touchedCourses: touchedList, realStudents: [...new Set(realStudents)], createdAt: new Ts(new Date()) });

  console.log(`Today in Dhaka: ${today}. Semesters with attendance history (last ${DAYS_BACK} days):`);
  plan.forEach((l) => console.log(l));
  console.log(`  Teachers with demo feedback + counseling: ${teachersUsed.map((id) => staff.get(id).fullName).join(', ') || '(none)'}`);
  console.log(`  Plus: upcoming exams and class changes per semester, 4 notices, 5 semester requests, 6 signup requests.`);
  console.log(`\nTotal writes: ${writes.length} (free plan limit 20,000 a day).`);
  if (writes.length > WRITE_CAP) { console.log(`Over the safety cap of ${WRITE_CAP}. Lower STUDENTS_PER_LEVEL or DAYS_BACK at the top of the file.`); return; }
  if (!GO) { console.log('\nDry run only. Run again with --go to write it.'); return; }
  await commitAll();
  console.log('Done. Pull down to refresh in the app. Remove later with: node scripts/demo_remove.js --go');
})().catch((e) => { console.error('\nFailed:', e.message); process.exit(1); });
