import sqlite3
import hashlib
import secrets

conn = sqlite3.connect("myteacher.db")
cur = conn.cursor()
cur.execute("PRAGMA foreign_keys = ON")

cur.execute("CREATE TABLE IF NOT EXISTS teachers(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
             name TEXT UNIQUE NOT NULL,
              salt TEXT NOT NULL,
            password_hash TEXT NOT NULL)")

cur.execute("CREATE TABLE IF NOT EXISTS lessons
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
    cur.execute("INSERT INTO teachers(name, salt, password_hash) VALUES(?,?,?)",
                (name, salt, hash_password(password, salt)))
    conn.commit()
    return cur.lastrowid


def show_teachers():
    cur.execute("SELECT id, name FROM teachers")
    return cur.fetchall()


def update_teacher(id, name, password):
    salt = secrets.token_hex(16)
    cur.execute("UPDATE teachers SET name=?, salt=?, password_hash=? WHERE id=?",
                (name, salt, hash_password(password, salt), id))
    conn.commit()


def delete_teacher(id):
    cur.execute("DELETE FROM teachers WHERE id=?", (id,))
    conn.commit()


def check_login(name, id, password):
    cur.execute("SELECT salt, password_hash FROM teachers WHERE name=? AND id=?",
                (name, id))
    row = cur.fetchone()
    return row is not None and hash_password(password, row[0]) == row[1]


# ================= الحصص =================
def add_lesson(group_id, title, lesson_date, start_time, end_time, price):
    cur.execute("INSERT INTO lessons(group_id, title, lesson_date, start_time, end_time, price) VALUES(?,?,?,?,?,?)",
                (group_id, title, lesson_date, start_time, end_time, price))
    conn.commit()
    return cur.lastrowid


def show_lessons():
    cur.execute("SELECT * FROM lessons")
    return cur.fetchall()


def update_lesson(id, title, lesson_date, start_time, end_time, price):
    cur.execute("UPDATE lessons SET title=?, lesson_date=?, start_time=?, end_time=?, price=? WHERE id=?",
                (title, lesson_date, start_time, end_time, price, id))
    conn.commit()


def cancel_lesson(id):
    cur.execute("UPDATE lessons SET cancelled=1 WHERE id=?", (id,))
    conn.commit()


def delete_lesson(id):
    cur.execute("DELETE FROM lessons WHERE id=?", (id,))
    conn.commit()


conn.close()
