FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DEPIN_DATA_DIR=/data
RUN apt-get update && apt-get install -y --no-install-recommends fonts-arphic-gbsn00lp ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/depin
COPY backend-source/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd -r -u 10001 depin && mkdir -p /data && chown -R depin:depin /data
COPY --chown=depin:depin backend-source/app.py backend-source/questions.py backend-source/reports.py backend-source/agent.py ./
COPY --chown=depin:depin backend-source/static ./static
# app.py resolves the maintained student questionnaire at ../student-source/index.html.
COPY --chown=depin:depin student-source/index.html /opt/student-source/index.html
USER depin
EXPOSE 8765
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8765","--proxy-headers","--forwarded-allow-ips","*"]
