"""Test double for Turso's HTTP endpoint (POST /v2/pipeline). Used only by tests.

Set LIBSQL_TEST_URL to run the same tests against a real libSQL server instead.
"""
import base64
import json
import sqlite3

import httpx


def _in(a):
    return {"null": lambda: None, "integer": lambda: int(a["value"]), "float": lambda: a["value"], "text": lambda: a["value"], "blob": lambda: base64.b64decode(a["base64"])}[a["type"]]()


def _out(v):
    if v is None:
        return {"type": "null"}
    if isinstance(v, int):
        return {"type": "integer", "value": str(v)}
    if isinstance(v, float):
        return {"type": "float", "value": v}
    if isinstance(v, bytes):
        return {"type": "blob", "base64": base64.b64encode(v).decode().rstrip("=")}
    return {"type": "text", "value": v}


class FakeTurso(httpx.AsyncBaseTransport):
    def __init__(self):
        self.db = sqlite3.connect(":memory:", isolation_level=None, check_same_thread=False)
        self.db.execute("PRAGMA foreign_keys=ON")  # libSQL enforces these
        self.fail_with = None

    def _run(self, stmt):
        cur = self.db.execute(stmt["sql"], [_in(a) for a in stmt.get("args", [])])
        rows = cur.fetchall()
        return {"cols": [{"name": d[0]} for d in cur.description or []], "rows": [[_out(v) for v in r] for r in rows], "affected_row_count": max(cur.rowcount, 0), "last_insert_rowid": str(cur.lastrowid) if cur.lastrowid else None}

    def _ok(self, cond, results, errors):
        if cond is None:
            return True
        if cond["type"] == "ok":
            return results[cond["step"]] is not None and errors[cond["step"]] is None
        if cond["type"] == "not":
            return not self._ok(cond["cond"], results, errors)
        return all(self._ok(c, results, errors) for c in cond["conds"])

    async def handle_async_request(self, request):
        if self.fail_with:
            return httpx.Response(self.fail_with)
        out = []
        for r in json.loads(await request.aread())["requests"]:
            try:
                if r["type"] == "execute":
                    resp = {"type": "execute", "result": self._run(r["stmt"])}
                elif r["type"] == "sequence":
                    self.db.executescript(r["sql"])
                    resp = {"type": "sequence"}
                elif r["type"] == "batch":
                    results, errors = [], []
                    for step in r["batch"]["steps"]:
                        res = err = None
                        if self._ok(step.get("condition"), results, errors):
                            try:
                                res = self._run(step["stmt"])
                            except sqlite3.Error as exc:
                                err = {"message": str(exc)}
                        results.append(res)
                        errors.append(err)
                    resp = {"type": "batch", "result": {"step_results": results, "step_errors": errors}}
                else:
                    resp = {"type": "close"}
                out.append({"type": "ok", "response": resp})
            except sqlite3.Error as exc:
                out.append({"type": "error", "error": {"message": str(exc)}})
        if self.db.in_transaction:
            self.db.rollback()  # a closed stream drops its open transaction
        return httpx.Response(200, json={"results": out})
