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
 
