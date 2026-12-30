"""Entry point for Vercel, which looks for a WSGI `app` here. All the code is in backend/."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from config.wsgi import application as app  # noqa: E402, F401
