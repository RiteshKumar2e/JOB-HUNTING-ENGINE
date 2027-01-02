"""Background work with progress, results and a real STOP."""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any, Awaitable, Callable

from ..db import audit, dumps, get_db, now_iso
from ..errors import AppError
from ..tenant import account_id

log = logging.getLogger("jobhunt.tasks")
DAILY_WORK = {"RUN", "PREPARE", "FILL"}  # what the daily run does, so none of these may run beside it


class Progress:
    def __init__(self, task_id: int):
        self.task_id, self.lines, self._dirty = task_id, [], False

    async def __call__(self, message: str, level: str = "info") -> None:
        self.lines.append({"at": now_iso(), "level": level, "message": message})
        await get_db().execute("UPDATE tasks SET log=? WHERE id=?", (dumps(self.lines[-300:]), self.task_id))


class TaskManager:
    def __init__(self) -> None:
        self.running: dict[tuple[int, int], tuple[str, asyncio.Task]] = {}  # (account, task)
        self.on_stop: list[Callable[[], Awaitable[Any]]] = []

    def mine(self) -> list[tuple[str, asyncio.Task]]:
        return [v for (owner, _), v in self.running.items() if owner == account_id()]

    async def start(self, command: str, work: Callable[[Progress], Awaitable[Any]]) -> int:
        kind = command.split()[0]
        for name, _ in self.mine():
            other = name.split()[0]
            if other == kind or (kind in DAILY_WORK and other == "DAILY") or (kind == "DAILY" and other in DAILY_WORK):
                raise AppError(f"{other} is already running. Wait for it, or type STOP.", "ALREADY_RUNNING", 409)
        res = await get_db().execute("INSERT INTO tasks(command,status,started_at) VALUES (?,?,?)", (command, "RUNNING", now_iso()))
        task_id = res.last_id
        self.running[account_id(), task_id] = (command, asyncio.create_task(self._run(task_id, command, work)))
        return task_id

    async def _run(self, task_id: int, command: str, work) -> None:
        progress = Progress(task_id)
        status, result, error = "DONE", None, None
        try:
            result = await work(progress)
        except asyncio.CancelledError:
            status, error = "STOPPED", "Stopped by you"
        except AppError as exc:
            status, error = "FAILED", exc.message
        except Exception as exc:
            log.exception("task %s failed", command)
            status, error = "FAILED", f"Unexpected error ({type(exc).__name__}). See the backend log."
        finally:
            self.running.pop((account_id(), task_id), None)
        try:
            await get_db().execute("UPDATE tasks SET status=?, result=?, error=?, finished_at=? WHERE id=?",
                                   (status, dumps(result) if result is not None else None, error, now_iso(), task_id))
            await audit("task." + status.lower(), "task", task_id, {"command": command, "error": error})
        except AppError:
            log.exception("could not save the outcome of task %s", command)

    async def stop_all(self) -> list[str]:
        """Stops this account's work, never anyone else's."""
        active = self.mine()
        for _, task in active:
            task.cancel()
        for hook in self.on_stop:
            await hook()
        if active:
            await asyncio.wait([t for _, t in active], timeout=10)
        return [name for name, _ in active]

    async def recover(self) -> None:
        """Anything still marked RUNNING belonged to a process that has ended."""
        await get_db().execute("UPDATE tasks SET status='FAILED', error='The backend restarted', finished_at=? WHERE status='RUNNING'", (now_iso(),))


tasks = TaskManager()


def task_out(row: dict) -> dict:
    return {**row, "log": json.loads(row["log"]), "result": json.loads(row["result"]) if row["result"] else None}
