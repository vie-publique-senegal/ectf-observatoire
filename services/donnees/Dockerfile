FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app
# Lisible par l'utilisateur non root, quelles que soient les permissions des fichiers sources
RUN chmod -R a+rX /app

RUN useradd --uid 10001 --create-home donnees \
 && mkdir -p /data/instantanes \
 && chown -R donnees:donnees /data
USER donnees

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2", "--proxy-headers"]
