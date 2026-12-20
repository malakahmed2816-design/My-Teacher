import secrets
from pathlib import Path
from typing import List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

import logic

app = FastAPI(title="My Teacher API")
BASE_DIR = Path(__file__).parent


# ====================== معالجة الأخطاء ======================
@app.exception_handler(logic.ValidationError)
async def validation_handler(request: Request, exc: logic.ValidationError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(logic.NotFoundError)
async def not_found_handler(request: Request, exc: logic.NotFoundError):
    return JSONResponse(status_code=404, content={"detail": str(exc)})


@app.exception_handler(logic.PermissionDenied)
async def permission_handler(request: Request, exc: logic.PermissionDenied):
    return JSONResponse(status_code=403, content={"detail": str(exc)})


# ====================== المصادقة (توكن بسيط في الذاكرة) ======================
# ملحوظة: التوكنات بتتمسح لما السيرفر يعيد التشغيل. للإنتاج استخدم JWT.
SESSIONS: dict[str, int] = {}


def current_teacher_id(authorization: Optional[str] = Header(None)) -> int:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "لازم تسجل دخول")
    token = authorization.removeprefix("Bearer ").strip()
    tid = SESSIONS.get(token)
    if tid is None:
        raise HTTPException(401, "الجلسة منتهية، سجل دخول تاني")
    return tid


# ====================== Pydantic models ======================
class Credentials(BaseModel):
    name: str
    password: str


class SlotIn(BaseModel):
    week_day: int
    start_time: str
    duration_min: int = 60

    def as_tuple(self):
        return (self.week_day, self.start_time, self.duration_min)


class GroupIn(BaseModel):
    name: str
    grade: str | int | None = None
    schedule: List[SlotIn]


class GroupUpdate(BaseModel):
    name: str
    grade: str | int | None = None
    schedule: Optional[List[SlotIn]] = None


class StudentIn(BaseModel):
    name: str
    phone: Optional[str] = None
    group_id: int


class ScanIn(BaseModel):
    student_code: str


class AttendanceIn(BaseModel):
    student_id: int
    status: str
    arrival_time: Optional[str] = None


class StateIn(BaseModel):
    data: dict


def _slots(schedule):
    return [s.as_tuple() for s in schedule]


# ====================== Auth ======================
@app.post("/api/auth/register", status_code=201)
def register(body: Credentials):
    return logic.register_teacher(body.name, body.password)


@app.post("/api/auth/login")
def login(body: Credentials):
    try:
        teacher = logic.login(body.name, body.password)
    except logic.PermissionDenied as e:
        raise HTTPException(401, str(e))
    token = secrets.token_urlsafe(32)
    SESSIONS[token] = teacher["id"]
    return {"token": token, "teacher": teacher}


@app.post("/api/auth/logout")
def logout(authorization: Optional[str] = Header(None)):
    if authorization and authorization.startswith("Bearer "):
        SESSIONS.pop(authorization.removeprefix("Bearer ").strip(), None)
    return {"ok": True}


# ====================== بيانات الواجهة ======================
@app.get("/api/state")
def get_state(tid: int = Depends(current_teacher_id)):
    return logic.load_state(tid)


@app.put("/api/state")
def put_state(body: StateIn, tid: int = Depends(current_teacher_id)):
    logic.store_state(tid, body.data)
    return {"ok": True}


# ====================== المجموعات ======================
@app.get("/api/groups")
def groups(tid: int = Depends(current_teacher_id)):
    return logic.list_groups(tid)


@app.post("/api/groups", status_code=201)
def create_group(body: GroupIn, tid: int = Depends(current_teacher_id)):
    return logic.create_group(tid, body.name, body.grade, _slots(body.schedule))


@app.put("/api/groups/{group_id}")
def edit_group(group_id: int, body: GroupUpdate, tid: int = Depends(current_teacher_id)):
    slots = _slots(body.schedule) if body.schedule is not None else None
    return logic.edit_group(tid, group_id, body.name, body.grade, slots)


@app.delete("/api/groups/{group_id}")
def delete_group(group_id: int, tid: int = Depends(current_teacher_id)):
    logic.remove_group(tid, group_id)
    return {"ok": True}


@app.get("/api/groups/{group_id}/report")
def group_report(group_id: int, warning_below: int = 60, tid: int = Depends(current_teacher_id)):
    return logic.group_report(tid, group_id, warning_below)


# ====================== الطلاب ======================
@app.get("/api/students")
def students(group_id: Optional[int] = None, tid: int = Depends(current_teacher_id)):
    return logic.list_students(group_id)


@app.post("/api/students", status_code=201)
def create_student(body: StudentIn, tid: int = Depends(current_teacher_id)):
    return logic.register_student(body.name, body.phone, body.group_id)


@app.get("/api/students/{student_id}")
def student(student_id: int, tid: int = Depends(current_teacher_id)):
    return logic.get_student(student_id)


@app.put("/api/students/{student_id}")
def edit_student(student_id: int, body: StudentIn, tid: int = Depends(current_teacher_id)):
    return logic.edit_student(student_id, body.name, body.phone, body.group_id)


@app.delete("/api/students/{student_id}")
def delete_student(student_id: int, tid: int = Depends(current_teacher_id)):
    logic.remove_student(student_id)
    return {"ok": True}


@app.get("/api/students/{student_id}/report")
def student_report(student_id: int, tid: int = Depends(current_teacher_id)):
    return logic.student_report(student_id)


# ====================== الحضور والحصص ======================
@app.post("/api/attendance/scan")
def scan(body: ScanIn, tid: int = Depends(current_teacher_id)):
    return logic.scan_qr(body.student_code)


@app.put("/api/lessons/{lesson_id}/attendance")
def set_attendance(lesson_id: int, body: AttendanceIn, tid: int = Depends(current_teacher_id)):
    logic.set_attendance(tid, lesson_id, body.student_id, body.status, body.arrival_time)
    return {"ok": True}


@app.get("/api/lessons/{lesson_id}/sheet")
def lesson_sheet(lesson_id: int, tid: int = Depends(current_teacher_id)):
    return logic.lesson_sheet(tid, lesson_id)


@app.post("/api/lessons/{lesson_id}/cancel")
def cancel_lesson(lesson_id: int, tid: int = Depends(current_teacher_id)):
    logic.cancel_lesson(tid, lesson_id)
    return {"ok": True}


# ====================== الجدول ======================
@app.get("/api/timetable")
def timetable(start: str, end: str, tid: int = Depends(current_teacher_id)):
    return logic.timetable(tid, start, end)


@app.get("/api/today")
def today(tid: int = Depends(current_teacher_id)):
    return logic.today_lessons(tid)


# ====================== الواجهة ======================
# بنقدم 3 ملفات بس بالاسم، عشان منكشفش ملفات .py أو قاعدة البيانات.
@app.get("/")
def index():
    return FileResponse(BASE_DIR / "index.html")


@app.get("/app.js")
def app_js():
    return FileResponse(BASE_DIR / "app.js")



@app.get("/style.css")
def style_css():
    return FileResponse(BASE_DIR / "style.css")




# run>>
#pip install -r requirements.txt
#uvicorn main:app --reload


