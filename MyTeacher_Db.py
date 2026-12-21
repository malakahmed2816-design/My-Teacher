import sqlite3, hashlib, secrets, threading
from pathlib import Path
from datetime import datetime, timedelta

# الملف جنب الكود دايمًا، مهما كان المكان اللي شغّلتي منه السيرفر
DB_PATH = Path(__file__).parent / "myteacher.db"
_lock = threading.RLock()                            # السيرفر بيشغّل الطلبات في threads، فبنمنع التداخل
conn = sqlite3.connect(DB_PATH, check_same_thread=False)
cr = conn.cursor()

# ================= الجداول (الترتيب مهم: اللي بيتشاور عليه ييجي الأول) =================
conn.executescript("""
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS teachers(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS groups(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id),
    name TEXT NOT NULL, grade TEXT);

-- week_day: 0=الإثنين 1=الثلاثاء 2=الأربعاء 3=الخميس 4=الجمعة 5=السبت 6=الأحد
CREATE TABLE IF NOT EXISTS group_schedule(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    week_day INTEGER NOT NULL, start_time TEXT NOT NULL, duration_min INTEGER DEFAULT 60);

CREATE TABLE IF NOT EXISTS students(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_code TEXT UNIQUE, name TEXT NOT NULL, student_phone TEXT,
    group_id INTEGER NOT NULL REFERENCES groups(id),
    created_at TEXT NOT NULL DEFAULT (date('now')));

CREATE TABLE IF NOT EXISTS lessons(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    title TEXT, lesson_date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
    cancelled INTEGER NOT NULL DEFAULT 0,
    UNIQUE (group_id, lesson_date, start_time));

-- status: present / late / absent / excused
CREATE TABLE IF NOT EXISTS attendance(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    status TEXT NOT NULL, arrival_time TEXT,
    UNIQUE (lesson_id, student_id));

-- بيانات الواجهة كاملة لكل مدرس (JSON واحد)
CREATE TABLE IF NOT EXISTS app_state(
    teacher_id INTEGER PRIMARY KEY REFERENCES teachers(id) ON DELETE CASCADE,
    data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
""")


# ================= دالة بتختصر كل الـ select =================
# أوامر التعديل (insert/update/delete) بنكتبها مباشرة: cr.execute(...) وبعدها conn.commit()
def get(sql, args=(), one=False):
    """تنفيذ select. one=True بترجّع صف واحد، وإلا كل الصفوف."""
    with _lock:
        cr.execute(sql, args)
        return cr.fetchone() if one else cr.fetchall()


# ================= المدرسين =================
def hash_password(password, salt):
    return hashlib.sha256((password + salt).encode()).hexdigest()


def add_teacher(name, password):
    salt = secrets.token_hex(16)
    try:
        with _lock:
            cr.execute("INSERT INTO teachers(name, salt, password_hash) VALUES(?,?,?)",
                       (name, salt, hash_password(password, salt)))
            conn.commit()
            return cr.lastrowid
    except sqlite3.IntegrityError:
        return None                                  # الاسم مستخدم من قبل


def check_login(name, password):
    """بترجّع رقم المدرس لو الاسم والباسورد صح، وإلا None."""
    row = get("SELECT id, salt, password_hash FROM teachers WHERE name=?", (name,), one=True)
    return row[0] if row and hash_password(password, row[1]) == row[2] else None


# ================= بيانات الواجهة =================
def get_state(teacher_id):
    row = get("SELECT data FROM app_state WHERE teacher_id=?", (teacher_id,), one=True)
    return row[0] if row else None


def save_state(teacher_id, data_json):
    with _lock:
        cr.execute("""INSERT INTO app_state(teacher_id, data) VALUES(?,?)
                      ON CONFLICT(teacher_id) DO UPDATE SET data=excluded.data, updated_at=datetime('now')""",
                   (teacher_id, data_json))
        conn.commit()


# ================= المجموعات =================
def add_group(teacher_id, name, grade, slots):
    """slots مثال: [(5, "16:00", 60), (1, "16:00", 60)]"""
    with _lock:
        cr.execute("INSERT INTO groups(teacher_id, name, grade) VALUES(?,?,?)", (teacher_id, name, grade))
        gid = cr.lastrowid
        cr.executemany("INSERT INTO group_schedule(group_id, week_day, start_time, duration_min) VALUES(?,?,?,?)",
                       [(gid, w, s, m) for w, s, m in slots])
        conn.commit()
        generate_lessons(gid)                        # يولّد حصص الأسابيع الجاية
        return gid


def show_groups(teacher_id):
    return get("SELECT * FROM groups WHERE teacher_id=?", (teacher_id,))


def show_group_schedule(group_id):
    return get("SELECT week_day, start_time, duration_min FROM group_schedule WHERE group_id=?", (group_id,))


def update_group(id, name, grade):
    with _lock:
        cr.execute("UPDATE groups SET name=?, grade=? WHERE id=?", (name, grade, id))
        conn.commit()


def delete_group(id):
    if get("SELECT 1 FROM students WHERE group_id=?", (id,), one=True):
        return False                                 # فيها طلاب، انقليهم أو احذفيهم الأول
    with _lock:
        cr.execute("DELETE FROM groups WHERE id=?", (id,))      # جدولها وحصصها بيتمسحوا معاها
        conn.commit()
    return True


# ================= الطلاب =================
def add_student(name, student_phone, group_id):
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")      # وقت انضمام الطالب للمجموعة (بتوقيت الجهاز)
    with _lock:
        # الكود = أعلى كود موجود + 1، فمفيش تضارب مع أكواد منقولة زي MT1018
        n = get("SELECT COALESCE(MAX(CAST(SUBSTR(student_code, 3) AS INTEGER)), 1000) + 1 FROM students", one=True)[0]
        code = f"MT{n}"
        cr.execute("INSERT INTO students(student_code, name, student_phone, group_id, created_at) VALUES(?,?,?,?,?)",
                   (code, name, student_phone, group_id, now))
        conn.commit()
    return code


def show_teacher_students(teacher_id, group_id=None):
    """طلاب مجموعات المدرس ده بس (ولو group_id اتحدد: طلاب المجموعة دي بس)."""
    sql, args = "SELECT s.* FROM students s JOIN groups g ON g.id = s.group_id WHERE g.teacher_id=?", [teacher_id]
    if group_id is not None:
        sql, args = sql + " AND s.group_id=?", args + [group_id]
    return get(sql + " ORDER BY s.id", tuple(args))


def find_student_by_code(code):
    return get("SELECT * FROM students WHERE student_code=?", (code.strip().upper(),), one=True)


def update_student(id, name, student_phone, group_id):
    # لو الطالب اتنقل لمجموعة تانية، تاريخ انضمامه بيبدأ من دلوقتي
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with _lock:
        cr.execute("""UPDATE students SET name=?, student_phone=?,
                      created_at = CASE WHEN group_id <> ? THEN ? ELSE created_at END,
                      group_id=? WHERE id=?""", (name, student_phone, group_id, now, group_id, id))
        conn.commit()


def delete_student(id):
    with _lock:
        cr.execute("DELETE FROM students WHERE id=?", (id,))    # حضوره بيتمسح معاه
        conn.commit()


# ================= توليد الحصص من الجدول الأسبوعي =================
def generate_lessons(group_id, weeks=8):
    """بتضيف حصص بتواريخها لـ 8 أسابيع قدام. تتنادى أكتر من مرة من غير تكرار."""
    with _lock:
        group = get("SELECT name FROM groups WHERE id=?", (group_id,), one=True)
        if not group:
            return 0
        now, added = datetime.now(), 0
        for week_day, start, minutes in show_group_schedule(group_id):
            for i in range(weeks * 7):
                start_dt = datetime.strptime(f"{(now + timedelta(days=i)).date()} {start}", "%Y-%m-%d %H:%M")
                if start_dt.weekday() != week_day or start_dt <= now:     # يوم تاني، أو حصة بدأت فعلًا
                    continue
                cr.execute("INSERT OR IGNORE INTO lessons(group_id, title, lesson_date, start_time, end_time) VALUES(?,?,?,?,?)",
                           (group_id, group[0], str(start_dt.date()), start,
                            (start_dt + timedelta(minutes=minutes)).strftime("%H:%M")))
                added += cr.rowcount
        conn.commit()
        return added


def update_group_schedule(group_id, slots):
    """تغيير أيام المجموعة: بتمسح الحصص القادمة اللي ما اتسجلش فيها حضور وتولّدها من جديد."""
    with _lock:
        cr.execute("DELETE FROM group_schedule WHERE group_id=?", (group_id,))
        cr.executemany("INSERT INTO group_schedule(group_id, week_day, start_time, duration_min) VALUES(?,?,?,?)",
                       [(group_id, w, s, m) for w, s, m in slots])
        cr.execute("""DELETE FROM lessons WHERE group_id=? AND lesson_date || ' ' || start_time > ?
                      AND id NOT IN (SELECT lesson_id FROM attendance)""",
                   (group_id, datetime.now().strftime("%Y-%m-%d %H:%M")))
        conn.commit()
        return generate_lessons(group_id)


# ================= الحضور =================
def mark_attendance(lesson_id, student_id, status, arrival_time=None):
    """تسجيل أو تصحيح. status: present / late / absent / excused (logic.py بيتأكد منها)"""
    with _lock:
        cr.execute("""INSERT INTO attendance(lesson_id, student_id, status, arrival_time) VALUES(?,?,?,?)
                      ON CONFLICT(lesson_id, student_id) DO UPDATE SET status=excluded.status, arrival_time=excluded.arrival_time""",
                   (lesson_id, student_id, status, arrival_time))
        conn.commit()


def check_in(student_code):
    """الـ QR: بتسجّل حضور الطالب في حصته الحالية (حاضر قبل البداية، متأخر بعدها)."""
    st = find_student_by_code(student_code)
    if not st:
        return {"ok": False, "msg": "لا يوجد طالب بهذا الرقم"}
    now = datetime.now()
    lessons = get("""SELECT id, start_time, end_time FROM lessons
                     WHERE group_id=? AND lesson_date=? AND cancelled=0
                       AND (end_time > ? OR end_time < start_time)    -- الحصة اللي بتعدّي منتصف الليل
                     ORDER BY start_time""", (st[4], str(now.date()), now.strftime("%H:%M")))
    if not lessons:
        return {"ok": False, "msg": f"لا توجد حصة للطالب {st[2]} الآن", "student": st[2], "code": st[1]}
    done = {r[0]: r[1:] for r in get("SELECT lesson_id, status, arrival_time FROM attendance WHERE student_id=?", (st[0],))}
    attended = lambda l: done.get(l[0], ("",))[0] in ("present", "late")
    lesson = next((l for l in lessons if not attended(l)), lessons[0])     # أول حصة لسه ما اتسجلش فيها
    res = {"ok": True, "student": st[2], "code": st[1], "lesson": {"start": lesson[1], "end": lesson[2]}}
    if attended(lesson):
        return {**res, "status": done[lesson[0]][0], "time": done[lesson[0]][1], "already": True}
    start = datetime.strptime(f"{now.date()} {lesson[1]}", "%Y-%m-%d %H:%M")
    status, time = ("present" if now <= start else "late"), now.strftime("%H:%M")
    mark_attendance(lesson[0], st[0], status, time)
    return {**res, "status": status, "time": time, "already": False}


def mark_absent(grace_min=30, teacher_id=None):
    """أي طالب ما سجّلش حضور بعد 30 دقيقة من بداية الحصة يتسجل غائب (للحصص اللي بعد انضمامه)."""
    sql = """INSERT OR IGNORE INTO attendance(lesson_id, student_id, status)
             SELECT l.id, s.id, 'absent' FROM lessons l JOIN students s ON s.group_id = l.group_id
             WHERE l.cancelled = 0
               AND l.lesson_date || ' ' || l.start_time >= substr(s.created_at || ' 00:00', 1, 16)
               AND datetime(l.lesson_date || ' ' || l.start_time, ?) <= ?"""
    args = [f"+{grace_min} minutes", datetime.now().strftime("%Y-%m-%d %H:%M:%S")]
    if teacher_id is not None:
        sql += " AND l.group_id IN (SELECT id FROM groups WHERE teacher_id=?)"
        args.append(teacher_id)
    with _lock:
        cr.execute(sql, args)
        conn.commit()
        return cr.rowcount


def get_lessons_range(teacher_id, start_date, end_date):
    """حصص المدرس بين تاريخين (بدون عدّ حضور)."""
    return get("""SELECT l.id, l.group_id, l.title, l.lesson_date, l.start_time, l.end_time, l.cancelled
                  FROM lessons l JOIN groups g ON g.id = l.group_id
                  WHERE g.teacher_id=? AND l.lesson_date BETWEEN ? AND ?
                  ORDER BY l.lesson_date, l.start_time""", (teacher_id, str(start_date), str(end_date)))


def get_attendance_range(teacher_id, start_date, end_date):
    """كل تسجيلات الحضور لحصص المدرس بين تاريخين."""
    return get("""SELECT a.lesson_id, a.student_id, s.student_code, a.status, a.arrival_time
                  FROM attendance a
                  JOIN lessons l ON l.id = a.lesson_id
                  JOIN groups g ON g.id = l.group_id
                  JOIN students s ON s.id = a.student_id
                  WHERE g.teacher_id=? AND l.lesson_date BETWEEN ? AND ?""",
               (teacher_id, str(start_date), str(end_date)))
