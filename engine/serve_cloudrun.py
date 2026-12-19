"""Cloud Run entry: load the model BEFORE the server listens, so a new instance gets traffic only when it is ready."""
import os

import uvicorn

from litmus_engine import model
import main

model.ensure_loaded()
uvicorn.run(main.app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), workers=1, timeout_keep_alive=650)
