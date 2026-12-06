# Hospital Readmission Prediction System - common tasks (run `make help`)
SHELL := /bin/bash

.PHONY: help setup data train train-quick experiments test lint api web dev env build up down logs clean

help:            ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

setup:           ## Install backend (uv) and frontend (npm) dependencies
	cd backend && uv sync
	cd frontend && npm ci

data:            ## Download the UCI Diabetes 130-US Hospitals dataset into backend/data/raw
	cd backend && .venv/bin/python -c "from readmission_ml.ingest import download_if_missing; print(download_if_missing())"

train:           ## Train LR / RF / GB with grouped CV and write the model registry (~20-30 min)
	cd backend && PYTHONWARNINGS=ignore .venv/bin/python -m readmission_ml.train

train-quick:     ## Fast smoke-training on a sample into a throw-away registry
	cd backend && .venv/bin/python -m readmission_ml.train --quick --registry /tmp/readmit-registry-quick

experiments:     ## Imbalance + ablation experiments (SMOTE vs class weights, first encounter, no utilisation)
	cd backend && PYTHONWARNINGS=ignore .venv/bin/python -m readmission_ml.experiments

test:            ## Run backend and frontend tests
	cd backend && .venv/bin/python -m pytest
	cd frontend && npm test -- --run

lint:            ## Lint backend (ruff) and frontend (oxlint + tsc)
	cd backend && .venv/bin/ruff check .
	cd frontend && npm run lint && npm run typecheck

api:             ## Run the API locally with auto-reload on :8000
	cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000

web:             ## Run the frontend dev server on :5173 (proxies /api to :8000)
	cd frontend && npm run dev

dev:             ## Run API (:8000) and frontend (:5173) together; Ctrl+C stops both
	@trap 'kill 0' INT TERM EXIT; \
	(cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000) & \
	(cd frontend && npm run dev -- --port 5173 --strictPort) & \
	wait

env:             ## Create .env with freshly generated secrets
	@if [ -f .env ]; then echo ".env already exists"; else \
	  cp .env.example .env && \
	  sed -i.bak -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$$(openssl rand -hex 16)|" \
	             -e "s|^JWT_SECRET=.*|JWT_SECRET=$$(openssl rand -hex 32)|" \
	             -e "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=Adm1n-$$(openssl rand -hex 6)|" .env && \
	  rm -f .env.bak && echo "Created .env" && grep ADMIN_PASSWORD .env; fi

build:           ## Build Docker images
	docker compose build

up:              ## Start the full stack (Postgres + API + web) on http://localhost:8080
	docker compose up -d --build

down:            ## Stop the stack (data volumes are kept)
	docker compose down

logs:            ## Tail stack logs
	docker compose logs -f --tail=100

clean:           ## Remove caches, local SQLite DB and frontend build output
	rm -rf backend/.pytest_cache backend/.ruff_cache frontend/dist
	rm -f backend/data/app.db backend/data/app.db-wal backend/data/app.db-shm
