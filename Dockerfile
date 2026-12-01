FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PORT=8000 AEVOR_DB=/app/data/aevor.sqlite3
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home --uid 10001 aevor && mkdir -p /app/data && chown aevor:aevor /app/data
COPY --chown=aevor:aevor aevor ./aevor
COPY --chown=aevor:aevor static ./static
USER aevor
EXPOSE 8000
CMD ["sh","-c","exec uvicorn aevor.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
