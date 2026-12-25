"""Runs the app for the browser test with the clock fixed at a weekday morning, so it passes at any hour."""
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import uvicorn  # noqa: E402

import app.main as m  # noqa: E402

started = datetime.now()
m.now = lambda: datetime(2026, 12, 23, 10, 0) + (datetime.now() - started)
uvicorn.run(m.app, port=int(sys.argv[1]), log_level="warning", timeout_graceful_shutdown=2)
