"""Run one independent read beside the request thread, preserving project context."""
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context

_pool = ThreadPoolExecutor(max_workers=6, thread_name_prefix="pp-dashboard")

def together(first, second):
    pending = _pool.submit(copy_context().run, second)
    try:
        result = first()
    except Exception:
        pending.cancel()
        raise
    return result, pending.result()
