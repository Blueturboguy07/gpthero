# GPTHero engine on Google Cloud Run: the same code and 8-bit ONNX model as the Vercel build.
# Cloud Run runs ONE request per instance (--concurrency 1), so a heavy request never slows another.
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 LITMUS_HOSTED=1 LITMUS_BACKEND=onnx LITMUS_ONNX_THREADS=4
WORKDIR /app
RUN pip install "onnxruntime==1.32.0" "tokenizers==0.23.3" "numpy==2.5.5" "fastapi==0.168.0" "starlette==1.10.0" \
    "pydantic==2.14.4" "python-multipart==0.0.34" "pypdf==7.3.1" "python-docx==1.2.0" "httpx==0.29.0" "websockets>=15" \
    "ddgs==9.16.1" "trafilatura==2.4.0" "rapidfuzz==3.14.7" "textstat==0.7.13" "uvicorn==0.56.0"
COPY . .
# Load the model at build time once as a smoke check (fails the build if the model or code is broken).
RUN python -c "import main" 
CMD ["python", "serve_cloudrun.py"]
