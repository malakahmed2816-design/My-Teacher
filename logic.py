import json
import re
from datetime import datetime, timedelta

import MyTeacher_Db as db  


# ====================== الأخطاء ======================
class ValidationError(ValueError):
    pass


class NotFoundError(LookupError):
    pass


class PermissionDenied(Exception):
    pass


STATUSES = ("present", "late", "absent", "excused")


# ====================== الـ Validation ======================
def clean_name(name, field="الاسم"):
    name = (name or "").strip()
    if len(name) < 2:
        raise ValidationError(f"{field} قصير جدًا")
    return name


def clean_phone(phone):
    """رقم مصري: 11 رقم بيبدأ بـ 010/011/012/015. فاضي مسموح."""
    if phone is None or str(phone).strip() == "":
        return None
    phone = re.sub(r"[\s-]", "", str(phone))
    if not re.fullmatch(r"01[0125]\d{8}", phone):
        raise ValidationError("رقم التليفون غير صحيح")
    return phone


def clean_time(t):
    try:
        return datetime.strptime(t, "%H:%M").strftime("%H:%M")
    except (ValueError, TypeError):
        raise ValidationError("الوقت لازم يكون بصيغة HH:MM")


def clean_date(d):
    try:
        return datetime.strptime(str(d), "%Y-%m-%d").strftime("%Y-%m-%d")
    except ValueError:
        raise ValidationError("التاريخ لازم يكون بصيغة YYYY-MM-DD")


def _to_minutes(t):
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def _overlap(start_a, dur_a, start_b, dur_b):
    a, b = _to_minutes(start_a), _to_minutes(start_b)
    return a < b + dur_b and b < a + dur_a


def clean_slots(slots):
    """slots: [(week_day, "16:00", 60), ...] وبترجّع نفس الشكل بعد التنضيف."""
    if not slots:
        raise ValidationError("لازم ميعاد واحد على الأقل")
    out = []
    for slot in slots:
        week_day, start, *rest = slot
        minutes = rest[0] if rest else 60
        if not isinstance(week_day, int) or not 0 <= week_day <= 6:
            raise ValidationError("اليوم لازم يكون رقم من 0 إلى 6")
        if not isinstance(minutes, int) or not 15 <= minutes <= 240:
            raise ValidationError("مدة الحصة لازم تكون بين 15 و240 دقيقة")
        out.append((week_day, clean_time(start), minutes))
    # تعارض بين مواعيد نفس المجموعة
    for i, a in enumerate(out):
        for b in out[i + 1:]:
            if a[0] == b[0] and _overlap(a[1], a[2], b[1], b[2]):
                raise ValidationError("مواعيد المجموعة متداخلة")
    return out


# ====================== الكلاسات (OOP) ======================
class Teacher:
    def __init__(self, id, name):
        self.id = id
        self.name = name

    @classmethod
    def from_row(cls, row):               # row = (id, name)
        return cls(row[0], row[1])

    def to_dict(self):
        return {"id": self.id, "name": self.name}


class Group:
    def __init__(self, id, teacher_id, name, grade, schedule=None, students_count=0):
        self.id = id
        self.teacher_id = teacher_id
        self.name = name
        self.grade = grade
        self.schedule = schedule or []    # [(week_day, start, minutes)]
        self.students_count = students_count

    @classmethod
    def from_row(cls, row):               # row = (id, teacher_id, name, grade)
        schedule = db.show_group_schedule(row[0])
        count = db.get("SELECT COUNT(*) FROM students WHERE group_id=?", (row[0],), one=True)[0]
        return cls(row[0], row[1], row[2], row[3], schedule, count)

    def to_dict(self):
        return {"id": self.id, "teacher_id": self.teacher_id, "name": self.name,
                "grade": self.grade, "students_count": self.students_count,
                "schedule": [{"week_day": w, "start_time": s, "duration_min": m}
                             for w, s, m in self.schedule]}


class Student:
    def __init__(self, id, code, name, phone, group_id, created_at):
        self.id = id
        self.code = code
        self.name = name
        self.phone = phone
        self.group_id = group_id
        self.created_at = created_at

    @classmethod
    def from_row(cls, row):               # row = SELECT * FROM students
        return cls(*row)

    def to_dict(self):
        return {"id": self.id, "student_code": self.code, "name": self.name,
                "phone": self.phone, "group_id": self.group_id, "created_at": self.created_at}


class Lesson:
    def __init__(self, id, group_id, title, date, start, end, cancelled, group_name="",
                 students=0, attended=0):
        self.id, self.group_id, self.title = id, group_id, title
        self.date, self.start, self.end = date, start, end
        self.cancelled = bool(cancelled)
        self.group_name, self.students, self.attended = group_name, students, attended

    @classmethod
    def from_timetable_row(cls, r):       # row = نتيجة db.get_timetable
        return cls(r[0], None, r[5], r[1], r[2], r[3], r[4], r[5], r[6], r[7])

    def to_dict(self):
        return {"id": self.id, "group_name": self.group_name, "date": self.date,
                "start_time": self.start, "end_time": self.end, "cancelled": self.cancelled,
                "students_count": self.students, "attended_count": self.attended}


# ====================== دوال مساعدة داخلية ======================
def _get_group(group_id):
    row = db.get("SELECT * FROM groups WHERE id=?", (group_id,), one=True)
    if not row:
        raise NotFoundError("المجموعة غير موجودة")
    return row


def _owned_group(teacher_id, group_id):
    """بترجّع المجموعة لو بتاعت المدرس ده، وإلا PermissionDenied."""
    row = _get_group(group_id)
    if row[1] != teacher_id:
        raise PermissionDenied("المجموعة دي مش بتاعتك")
    return row


def _get_student_row(student_id):
    row = db.get("SELECT * FROM students WHERE id=?", (student_id,), one=True)
    if not row:
        raise NotFoundError("الطالب غير موجود")
    return row


def _owned_lesson(teacher_id, lesson_id):
    row = db.get("SELECT * FROM lessons WHERE id=?", (lesson_id,), one=True)
    if not row:
        raise NotFoundError("الحصة غير موجودة")
    _owned_group(teacher_id, row[1])
    return row


def _check_teacher_conflict(teacher_id, slots, ignore_group_id=None):
    """المدرس مينفعش يكون عنده مجموعتين في نفس الوقت."""
    existing = db.get("""SELECT g.id, g.name, gs.week_day, gs.start_time, gs.duration_min
                         FROM group_schedule gs JOIN groups g ON g.id = gs.group_id
                         WHERE g.teacher_id=?""", (teacher_id,))
    for gid, gname, week_day, start, minutes in existing:
        if gid == ignore_group_id:
            continue
        for w, s, m in slots:
            if w == week_day and _overlap(s, m, start, minutes):
                raise ValidationError(f"الميعاد بيتعارض مع مجموعة «{gname}»")


# ====================== المدرسين ======================
def register_teacher(name, password):
    name = clean_name(name)
    if len(password or "") < 6:
        raise ValidationError("الباسورد لازم يكون 6 حروف على الأقل")
    tid = db.add_teacher(name, password)
    if tid is None:
        raise ValidationError("الاسم مستخدم من قبل")
    return Teacher(tid, name).to_dict()


def login(name, password):
    tid = db.check_login((name or "").strip(), password or "")
    if tid is None:
        raise PermissionDenied("الاسم أو الباسورد غلط")
    row = db.get("SELECT id, name FROM teachers WHERE id=?", (tid,), one=True)
    return Teacher.from_row(row).to_dict()


# ====================== المجموعات ======================
def create_group(teacher_id, name, grade, slots):
    name = clean_name(name, "اسم المجموعة")
    slots = clean_slots(slots)
    if not db.get("SELECT 1 FROM teachers WHERE id=?", (teacher_id,), one=True):
        raise NotFoundError("المدرس غير موجود")
    _check_teacher_conflict(teacher_id, slots)
    gid = db.add_group(teacher_id, name, grade, slots)
    return Group.from_row(_get_group(gid)).to_dict()


def list_groups(teacher_id):
    return [Group.from_row(r).to_dict() for r in db.show_groups(teacher_id)]


def edit_group(teacher_id, group_id, name, grade, slots=None):
    _owned_group(teacher_id, group_id)
    name = clean_name(name, "اسم المجموعة")
    if slots is not None:
        slots = clean_slots(slots)
        _check_teacher_conflict(teacher_id, slots, ignore_group_id=group_id)
    db.update_group(group_id, name, grade)
    if slots is not None:
        db.update_group_schedule(group_id, slots)
    return Group.from_row(_get_group(group_id)).to_dict()


def remove_group(teacher_id, group_id):
    _owned_group(teacher_id, group_id)
    if not db.delete_group(group_id):
        raise ValidationError("المجموعة فيها طلاب، انقليهم أو احذفيهم الأول")


# ====================== الطلاب ======================
def register_student(name, phone, group_id):
    name = clean_name(name)
    phone = clean_phone(phone)
    _get_group(group_id)
    code = db.add_student(name, phone, group_id)
    return Student.from_row(db.find_student_by_code(code)).to_dict()


def get_student(student_id):
    return Student.from_row(_get_student_row(student_id)).to_dict()


def list_students(group_id=None):
    if group_id is None:
        rows = db.show_students()
    else:
        _get_group(group_id)
        rows = db.get("SELECT * FROM students WHERE group_id=?", (group_id,))
    return [Student.from_row(r).to_dict() for r in rows]


def edit_student(student_id, name, phone, group_id):
    _get_student_row(student_id)
    _get_group(group_id)
    db.update_student(student_id, clean_name(name), clean_phone(phone), group_id)
    return get_student(student_id)


def remove_student(student_id):
    _get_student_row(student_id)
    db.delete_student(student_id)


# ====================== الحضور ======================
def scan_qr(student_code):
    """تسجيل حضور بالـ QR. بترجّع نفس dict بتاع db.check_in."""
    if not (student_code or "").strip():
        raise ValidationError("كود الطالب فاضي")
    return db.check_in(student_code)


def set_attendance(teacher_id, lesson_id, student_id, status, arrival_time=None):
    """تسجيل أو تصحيح يدوي من المدرس."""
    lesson = _owned_lesson(teacher_id, lesson_id)
    student = _get_student_row(student_id)
    if student[4] != lesson[1]:
        raise ValidationError("الطالب ده مش في مجموعة الحصة دي")
    if status not in STATUSES:
        raise ValidationError("حالة الحضور غير صالحة")
    if arrival_time is not None:
        arrival_time = clean_time(arrival_time)
    db.mark_attendance(lesson_id, student_id, status, arrival_time)


def lesson_sheet(teacher_id, lesson_id):
    """كشف حضور حصة: كل الطلاب وحالتهم + ملخص."""
    _owned_lesson(teacher_id, lesson_id)
    students = [{"student_id": r[0], "student_code": r[1], "name": r[2],
                 "status": r[3], "arrival_time": r[4]}
                for r in db.show_lesson_attendance(lesson_id)]
    summary = {s: sum(1 for x in students if x["status"] == s) for s in STATUSES}
    summary["not_recorded"] = sum(1 for x in students if x["status"] is None)
    return {"lesson_id": lesson_id, "students": students, "summary": summary}


def cancel_lesson(teacher_id, lesson_id):
    _owned_lesson(teacher_id, lesson_id)
    db.run("UPDATE lessons SET cancelled=1 WHERE id=?", (lesson_id,))


# ====================== التقارير ======================
def student_report(student_id, grace_min=30):
    """
    نسبة حضور الطالب. الحصص الفايتة اللي ملهاش تسجيل بتتحسب غياب.
    النسبة = (حاضر + متأخر) / (كل الحصص - المعذور)
    """
    st = _get_student_row(student_id)
    cutoff = (datetime.now() - timedelta(minutes=grace_min)).strftime("%Y-%m-%d %H:%M")
    rows = db.get("""SELECT COALESCE(a.status, 'absent'), COUNT(*)
                     FROM lessons l
                     LEFT JOIN attendance a ON a.lesson_id = l.id AND a.student_id = ?
                     WHERE l.group_id = ? AND l.cancelled = 0
                       AND l.lesson_date >= ?
                       AND l.lesson_date || ' ' || l.start_time <= ?
                     GROUP BY COALESCE(a.status, 'absent')""",
                  (student_id, st[4], st[5], cutoff))
    counts = {s: 0 for s in STATUSES}
    counts.update(dict(rows))
    total = sum(counts.values())
    countable = total - counts["excused"]
    rate = round((counts["present"] + counts["late"]) / countable * 100, 1) if countable else None
    return {"student": Student.from_row(st).to_dict(), "total_lessons": total,
            **counts, "attendance_rate": rate}


def group_report(teacher_id, group_id, warning_below=60):
    """تقرير المجموعة: كل طالب ونسبته، والمتعثرين (تحت warning_below)."""
    _owned_group(teacher_id, group_id)
    reports = [student_report(s[0]) for s in
               db.get("SELECT id FROM students WHERE group_id=?", (group_id,))]
    rows = [{"student_id": r["student"]["id"], "name": r["student"]["name"],
             "attendance_rate": r["attendance_rate"], "absent": r["absent"]} for r in reports]
    rows.sort(key=lambda r: (r["attendance_rate"] is None, r["attendance_rate"]))
    at_risk = [r for r in rows if r["attendance_rate"] is not None and r["attendance_rate"] < warning_below]
    rated = [r["attendance_rate"] for r in rows if r["attendance_rate"] is not None]
    avg = round(sum(rated) / len(rated), 1) if rated else None
    return {"group_id": group_id, "average_rate": avg, "students": rows, "at_risk": at_risk}


# ====================== الجدول ======================
def timetable(teacher_id, start_date, end_date):
    start_date, end_date = clean_date(start_date), clean_date(end_date)
    if start_date > end_date:
        raise ValidationError("تاريخ البداية بعد تاريخ النهاية")
    rows = db.get_timetable(teacher_id, start_date, end_date)
    return [Lesson.from_timetable_row(r).to_dict() for r in rows]


def today_lessons(teacher_id):
    today = datetime.now().strftime("%Y-%m-%d")
    return timetable(teacher_id, today, today)


# ====================== بيانات الواجهة ======================
MAX_STATE_BYTES = 30 * 1024 * 1024


def load_state(teacher_id):
    raw = db.get_state(teacher_id)
    return {"data": json.loads(raw) if raw else None}


def store_state(teacher_id, data):
    if not isinstance(data, dict):
        raise ValidationError("البيانات غير صالحة")
    text = json.dumps(data, ensure_ascii=False)
    if len(text.encode("utf-8")) > MAX_STATE_BYTES:
        raise ValidationError("حجم البيانات كبير جدًا (غالبًا بسبب الصور)")
    db.save_state(teacher_id, text)
 today, today)
