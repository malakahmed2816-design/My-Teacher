import sqlite3, hashlib, secrets
from datetime import datetime, timedelta

conn = sqlite3.connect("myteacher.db", check_same_thread=False)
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
""")


# ================= دالتين بيختصروا كل الباقي =================
def run(sql, args=()):
    """تنفيذ أمر تعديل (insert/update/delete) وحفظه. بترجّع رقم آخر صف."""
    cr.execute(sql, args)
    conn.commit()
    return cr.lastrowid


def get(sql, args=(), one=False):
    """تنفيذ select. one=True بترجّع صف واحد، وإلا كل الصفوف."""
    cr.execute(sql, args)
    return cr.fetchone() if one else cr.fetchall()


# ================= المدرسين =================
def hash_password(password, salt):
    return hashlib.sha256((password + salt).encode()).hexdigest()


def add_teacher(name, password):
    salt = secrets.token_hex(16)
    try:
        return run("INSERT INTO teachers(name, salt, password_hash) VALUES(?,?,?)",
                   (name, salt, hash_password(password, salt)))
    except sqlite3.IntegrityError:
        return None                                  # الاسم مستخدم من قبل


def check_login(name, password):
    """بترجّع رقم المدرس لو الاسم والباسورد صح، وإلا None."""
    row = get("SELECT id, salt, password_hash FROM teachers WHERE name=?", (name,), one=True)
    return row[0] if row and hash_password(password, row[1]) == row[2] else None


# ================= المجموعات =================
def add_group(teacher_id, name, grade, slots):
    """slots مثال: [(5, "16:00", 60), (1, "16:00", 60)]"""
    gid = run("INSERT INTO groups(teacher_id, name, grade) VALUES(?,?,?)", (teacher_id, name, grade))
    cr.executemany("INSERT INTO group_schedule(group_id, week_day, start_time, duration_min) VALUES(?,?,?,?)",
                   [(gid, w, s, m) for w, s, m in slots])
    conn.commit()
    generate_lessons(gid)                            # يولّد حصص الأسابيع الجاية
    return gid


def show_groups(teacher_id):
    return get("SELECT * FROM groups WHERE teacher_id=?", (teacher_id,))


def show_group_schedule(group_id):
    return get("SELECT week_day, start_time, duration_min FROM group_schedule WHERE group_id=?", (group_id,))


def update_group(id, name, grade):
    run("UPDATE groups SET name=?, grade=? WHERE id=?", (name, grade, id))


def delete_group(id):
    if get("SELECT 1 FROM students WHERE group_id=?", (id,), one=True):
        return False                                 # فيها طلاب، انقليهم أو احذفيهم الأول
    run("DELETE FROM groups WHERE id=?", (id,))      # جدولها وحصصها بيتمسحوا معاها
    return True


# ================= الطلاب =================
def add_student(name, student_phone, group_id):
    sid = run("INSERT INTO students(name, student_phone, group_id) VALUES(?,?,?)", (name, student_phone, group_id))
    code = f"MT{1000 + sid}"                         # MT1001, MT1002, ...
    run("UPDATE students SET student_code=? WHERE id=?", (code, sid))
    return code


def show_students():
    return get("SELECT * FROM students")


def find_student_by_code(code):
    return get("SELECT * FROM students WHERE student_code=?", (code.strip().upper(),), one=True)


def update_student(id, name, student_phone, group_id):
    run("UPDATE students SET name=?, student_phone=?, group_id=? WHERE id=?", (name, student_phone, group_id, id))


def delete_student(id):
    run("DELETE FROM students WHERE id=?", (id,))    # حضوره بيتمسح معاه


# ================= الحصص (بتتولّد تلقائي من الجدول الأسبوعي) =================
def show_lessons():
    return get("SELECT * FROM lessons")


# ================= توليد الحصص من الجدول الأسبوعي =================
def generate_lessons(group_id, weeks=8):
    """بتضيف حصص بتواريخها لـ 8 أسابيع قدام. تتنادى أكتر من مرة من غير تكرار."""
    group = get("SELECT name FROM groups WHERE id=?", (group_id,), one=True)
    if not group:
        return 0
    slots, now, added = show_group_schedule(group_id), datetime.now(), 0
    for i in range(weeks * 7):
        day = (now + timedelta(days=i)).date()
        for week_day, start, minutes in slots:
            start_dt = datetime.strptime(f"{day} {start}", "%Y-%m-%d %H:%M")
            if day.weekday() != week_day or start_dt <= now:     # يوم تاني، أو حصة بدأت فعلًا
                continue
            end = (start_dt + timedelta(minutes=minutes)).strftime("%H:%M")
            cr.execute("INSERT OR IGNORE INTO lessons(group_id, title, lesson_date, start_time, end_time) VALUES(?,?,?,?,?)",
                       (group_id, group[0], str(day), start_dt.strftime("%H:%M"), end))
            added += cr.rowcount
    conn.commit()
    return added


def generate_all_lessons(weeks=8):
    return sum(generate_lessons(g[0], weeks) for g in get("SELECT id FROM groups"))


def update_group_schedule(group_id, slots):
    """تغيير أيام المجموعة: بتمسح الحصص القادمة اللي ما اتسجلش فيها حضور وتولّدها من جديد."""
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
    """تسجيل أو تصحيح. status: present / late / absent / excused"""
    if status not in ("present", "late", "absent", "excused"):
        raise ValueError("حالة غير صالحة")
    run("""INSERT INTO attendance(lesson_id, student_id, status, arrival_time) VALUES(?,?,?,?)
           ON CONFLICT(lesson_id, student_id) DO UPDATE SET status=excluded.status, arrival_time=excluded.arrival_time""",
        (lesson_id, student_id, status, arrival_time))


def check_in(student_code):
    """الـ QR: بتسجّل حضور الطالب في حصته الحالية (حاضر قبل البداية، متأخر بعدها)."""
    st = find_student_by_code(student_code)
    if not st:
        return {"ok": False, "msg": "لا يوجد طالب بهذا الرقم"}
    now = datetime.now()
    lesson = get("""SELECT id, start_time FROM lessons
                    WHERE group_id=? AND lesson_date=? AND cancelled=0
                      AND (end_time > ? OR end_time < start_time)    -- الحصة اللي بتعدّي منتصف الليل
                    ORDER BY start_time LIMIT 1""",
                 (st[4], str(now.date()), now.strftime("%H:%M")), one=True)
    if not lesson:
        return {"ok": False, "msg": f"لا توجد حصة للطالب {st[2]} الآن"}
    old = get("SELECT status, arrival_time FROM attendance WHERE lesson_id=? AND student_id=?", (lesson[0], st[0]), one=True)
    if old and old[0] in ("present", "late"):
        return {"ok": True, "student": st[2], "status": old[0], "time": old[1], "already": True}
    start = datetime.strptime(f"{now.date()} {lesson[1]}", "%Y-%m-%d %H:%M")
    status, time = ("present" if now <= start else "late"), now.strftime("%H:%M")
    mark_attendance(lesson[0], st[0], status, time)
    return {"ok": True, "student": st[2], "status": status, "time": time, "already": False}


def mark_absent(grace_min=30):
    """أي طالب ما سجّلش حضور بعد 30 دقيقة من بداية الحصة يتسجل غائب. شغّليها كل دقيقة."""
    cr.execute("""INSERT OR IGNORE INTO attendance(lesson_id, student_id, status)
                  SELECT l.id, s.id, 'absent' FROM lessons l JOIN students s ON s.group_id = l.group_id
                  WHERE l.cancelled = 0 AND l.lesson_date >= s.created_at
                    AND datetime(l.lesson_date || ' ' || l.start_time, ?) <= ?""",
               (f"+{grace_min} minutes", datetime.now().strftime("%Y-%m-%d %H:%M:%S")))
    conn.commit()
    return cr.rowcount


def show_lesson_attendance(lesson_id):
    """كل طلاب الحصة وحالة كل واحد (None لو لسه ما اتسجلش)."""
    return get("""SELECT s.id, s.student_code, s.name, a.status, a.arrival_time
                  FROM lessons l JOIN students s ON s.group_id = l.group_id
                  LEFT JOIN attendance a ON a.lesson_id = l.id AND a.student_id = s.id
                  WHERE l.id=? ORDER BY s.name""", (lesson_id,))


def get_timetable(teacher_id, start_date, end_date):
    """جدولي: حصص المدرس بين تاريخين، مع عدد الطلاب وعدد الحاضرين."""
    return get("""SELECT l.id, l.lesson_date, l.start_time, l.end_time, l.cancelled, g.name,
                         (SELECT COUNT(*) FROM students s WHERE s.group_id = l.group_id),
                         (SELECT COUNT(*) FROM attendance a WHERE a.lesson_id = l.id AND a.status IN ('present','late'))
                  FROM lessons l JOIN groups g ON g.id = l.group_id
                  WHERE g.teacher_id=? AND l.lesson_date BETWEEN ? AND ?
                  ORDER BY l.lesson_date, l.start_time""", (teacher_id, str(start_date), str(end_date)))
