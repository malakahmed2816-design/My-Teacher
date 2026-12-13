import sqlite3

conn = sqlite3.connect("myteacher.db")
cur = conn.cursor()
cur.execute("PRAGMA foreign_keys = ON")

cur.execute("CREATE TABLE IF NOT EXISTS groups("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, grade TEXT )")

conn.commit()


def add_group(name, grade):
    cur.execute("INSERT INTO groups(name, grade) VALUES(?,?)",
                (name, grade))
    conn.commit()


def show_groups():
    cur.execute("SELECT * FROM groups")
    return cur.fetchall()


def update_group(id, name, grade):
    cur.execute("UPDATE groups SET name=?, grade=? WHERE id=?",
                (name, grade, id))
    conn.commit()


def delete_group(id):
    cur.execute("DELETE FROM groups WHERE id=?", (id,))
    conn.commit()


cur.execute("CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT, student_code TEXT UNIQUE NOT NULL , name TEXT , student_phone TEXT , group_id INTEGER, FOREIGN KEY(group_id) REFERENCES groups(id))")

conn.commit()


def add_student(student_code, name, student_phone, group_id):
    cur.execute("INSERT INTO students(student_code, name, student_phone, group_id) VALUES(?,?,?,?)",
                (student_code, name, student_phone, group_id))
    conn.commit()


def show_students():
    cur.execute("SELECT * FROM students")
    return cur.fetchall()


def update_student(id, name, student_phone, group_id):
    cur.execute("UPDATE students SET name=?, student_phone=?, group_id=? WHERE id=?",
                (name, student_phone, group_id, id))
    conn.commit()


def delete_student(id):
    cur.execute("DELETE FROM students WHERE id=?", (id,))
    conn.commit()


