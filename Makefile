.PHONY: install dev test lint type security semgrep bandit quality run docker-up docker-down

install:
	python -m pip install -r requirements.txt
	python -m pip install pytest pytest-asyncio ruff mypy bandit semgrep

dev:
	uvicorn app.main:app --reload --port 8000

test:
	python -m pytest -q

lint:
	ruff check app tests && ruff format --check app tests

type:
	python -m mypy app

bandit:
	bandit -r app

semgrep:
	semgrep --config .semgrep.yml --config auto app tests

security: bandit semgrep

quality: lint type bandit semgrep test

run:
	uvicorn app.main:app --port 8000

docker-up:
	docker compose up -d --build

docker-down:
	docker compose down
