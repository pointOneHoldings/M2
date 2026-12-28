# Ubuntu 24.04 comes with Python 3.12, the version this service is tested on.
FROM ubuntu:24.04

# OpenCascade links to libGL and libexpat even though nothing is drawn on a screen.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libexpat1 libgl1 python3 python3-pip \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir --break-system-packages uv

WORKDIR /app
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --locked --no-dev --no-cache --no-python-downloads
COPY cad_reader cad_reader

# Customer files are untrusted, so nothing here runs as root.
RUN useradd --no-create-home reader
USER reader
ENV PATH="/app/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn cad_reader.app:app --host 0.0.0.0 --port ${PORT:-8000}"]
