import sqlite3

conn = sqlite3.connect("myteacher.db")
cr = conn.cursor()
cr.execute("PRAGMA foreign_keys = ON")

cr.execute("CREATE TABLE IF NOT EXISTS groups("
            "id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT, grade TEXT
            )")
conn.commit()
# weekday: 0=الإثنين 1=الثلاثاء 2=الأربعاء 3=الخميس 4=الجمعة 5=السبت 6=الأحد
cr.execute(""" CREATE TABLE IF NOT EXISTS group_schedule(

    id integer primary key,
    group_id not null references groups(id),
    week_day integer not null,
    start_time text not null,
    duration_min integer default 60

    )""")
conn.commit()
def add_group(teacher_id, name, grade, slots):
    # الخطوة ١: تضيف المجموعة في جدول groups
    cr.execute("insert into groups (teacher_id, name, grade) values (?, ?, ?)", (teacher_id, name, grade))
    gid = cr.lastrowid          # رقم المجموعة اللي لسه اتعملت

    # الخطوة ٢: تضيف كل يوم في جدول group_schedule
    for weekday, start, minutes in slots:
        cr.execute("insert into group_schedule (group_id, weekday, start_time, duration_min) values (?, ?, ?, ?)",
                   (gid, weekday, start, minutes))
    db.commit()
    return gid


def show_groups():
    cr.execute("SELECT * FROM groups")
    return cr.fetchall()


def update_group(id, name, grade):
    cr.execute("UPDATE groups SET name=?, grade=? WHERE id=?",
                (name, grade, id))
    conn.commit()


def delete_group(id):
    cr.execute("DELETE FROM groups WHERE id=?", (id,))
    conn.commit()


cr.execute("CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT,
student_code TEXT UNIQUE NOT NULL ,
name TEXT , 
student_phone TEXT ,
group_id INTEGER,FOREIGN KEY(group_id) REFERENCES groups(id))")

conn.commit()


def add_student(student_code, name, student_phone, group_id):
    cr.execute("INSERT INTO students(student_code, name, student_phone, group_id) VALUES(?,?,?,?)",
                (student_code, name, student_phone, group_id))
    conn.commit()


def show_students():
    cr.execute("SELECT * FROM students")
    return cr.fetchall()


def update_student(id, name, student_phone, group_id):
    cr.execute("UPDATE students SET name=?, student_phone=?, group_id=? WHERE id=?",
                (name, student_phone, group_id, id))
    conn.commit()


def delete_student(id):
    cr.execute("DELETE FROM students WHERE id=?", (id,))
    conn.commit()
    # status: present / late / absent / excused
cr.execute(""" CREATE TABLE IF NOT EXISTS attendance (
    id           integer primary key autoincrement,
    lesson_id    integer not null references lessons(id),
    student_id   integer not null references students(id),
    status       text not null,
    arrival_time text,
    unique (lesson_id, student_id)
)""")
 conn.commit()
 cr.execute("CREATE TABLE IF NOT EXISTS teachers(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
             name TEXT UNIQUE NOT NULL,
              salt TEXT NOT NULL,
            password_hash TEXT NOT NULL)")

cr.execute("CREATE TABLE IF NOT EXISTS lessons
(id INTEGER PRIMARY KEY AUTOINCREMENT, 
 group_id INTEGER NOT NULL, 
 title TEXT
 ,lesson_date TEXT NOT NULL, 
 start_time TEXT NOT NULL, 
 end_time TEXT NOT NULL, 
 price REAL NOT NULL DEFAULT 0, 
 cancelled INTEGER NOT NULL DEFAULT 0)")

conn.commit()


# ================= المدرسين =================
def hash_password(password, salt):
    return hashlib.sha256((password + salt).encode()).hexdigest()


def add_teacher(name, password):
    salt = secrets.token_hex(16)
    cr.execute("INSERT INTO teachers(name, salt, password_hash) VALUES(?,?,?)",
                (name, salt, hash_password(password, salt)))
    conn.commit()
    return cr.lastrowid


def show_teachers():
    cr.execute("SELECT id, name FROM teachers")
    return cr.fetchall()


def update_teacher(id, name, password):
    salt = secrets.token_hex(16)
    cr.execute("UPDATE teachers SET name=?, salt=?, password_hash=? WHERE id=?",
                (name, salt, hash_password(password, salt), id))
    conn.commit()


def delete_teacher(id):
    cr.execute("DELETE FROM teachers WHERE id=?", (id,))
    conn.commit()


def check_login(name, id, password):
    cr.execute("SELECT salt, password_hash FROM teachers WHERE name=? AND id=?",
                (name, id))
    row = cr.fetchone()
    return row is not None and hash_password(password, row[0]) == row[1]


# ================= الحصص =================
def add_lesson(group_id, title, lesson_date, start_time, end_time, price):
    cr.execute("INSERT INTO lessons(group_id, title, lesson_date, start_time, end_time, price) VALUES(?,?,?,?,?,?)",
                (group_id, title, lesson_date, start_time, end_time, price))
    conn.commit()
    return cr.lastrowid


def show_lessons():
    cur.execute("SELECT * FROM lessons")
    return cr.fetchall()


def update_lesson(id, title, lesson_date, start_time, end_time, price):
    cr.execute("UPDATE lessons SET title=?, lesson_date=?, start_time=?, end_time=?, price=? WHERE id=?",
                (title, lesson_date, start_time, end_time, price, id))
    conn.commit()


def cancel_lesson(id):
    cr.execute("UPDATE lessons SET cancelled=1 WHERE id=?", (id,))
    conn.commit()


def delete_lesson(id):
    cr.execute("DELETE FROM lessons WHERE id=?", (id,))
    conn.commit()


conn.close()
